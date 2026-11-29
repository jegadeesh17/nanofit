import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  TransportError,
  type HybridMode,
  type HybridTransportRequest,
  type ModelTransport,
  type Side,
  type TransportErrorKind,
  type TransportRequest,
} from './types';

/** The native failure an adapter has to translate into a TransportError. */
export type SimulatedFailure = 'quota' | 'network' | 'device_not_ready' | 'safety_block' | 'auth' | 'unknown';

/** What the adapter under test is told to do on its next call. Each adapter produces this from its own native form. */
export type Simulation =
  /** hybridSource is where a hybrid call reports it ran (null: the adapter reports none); it defaults to 'in_cloud'. */
  | { behavior: 'succeed'; text: string; hybridSource?: 'on_device' | 'in_cloud' | null }
  /** A call that does not finish on its own, so only an abort can end it. */
  | { behavior: 'pending' }
  | { behavior: 'fail'; failure: SimulatedFailure }
  /** A call that ignores abort and settles by itself after lingerMs. */
  | { behavior: 'hang'; lingerMs: number };

export interface TransportContractOptions {
  /** Set when the adapter can simulate a call that ignores abort (the fake does; a live adapter cannot). */
  hang?: { lingerMs: number };
  /** How long after an abort a pending call may take to settle. Defaults to 0: the next microtask turn. */
  settleAfterAbortMs?: number;
}

/** The error kind each simulated failure must be mapped to (see the error mapping table). */
export const EXPECTED_KIND: Record<SimulatedFailure, TransportErrorKind> = {
  quota: 'quota',
  network: 'offline',
  device_not_ready: 'unavailable',
  safety_block: 'blocked',
  auth: 'config',
  unknown: 'other',
};

type Outcome = { state: 'pending' } | { state: 'resolved'; value: unknown } | { state: 'rejected'; error: unknown };

/** Tracks a promise without leaving an unhandled rejection behind. */
function track(promise: Promise<unknown>): { outcome: () => Outcome } {
  let current: Outcome = { state: 'pending' };
  promise.then(
    (value) => {
      current = { state: 'resolved', value };
    },
    (error: unknown) => {
      current = { state: 'rejected', error };
    },
  );
  return { outcome: () => current };
}

const request = (side: Side): TransportRequest => ({ side, text: 'Classify: my card was charged twice' });
const hybridRequest = (mode: HybridMode): HybridTransportRequest => ({ mode, text: 'Classify: my card was charged twice' });

/**
 * Registers the behaviour every ModelTransport adapter must show (seam contract clauses 1 to 3 and 5).
 * `makeTransport` builds an adapter that will act out the given simulation on its next call.
 * Clause 4 (request options sent to the Firebase SDK) is specific to that adapter and is tested beside it.
 */
export function runTransportContract(
  name: string,
  makeTransport: (simulation: Simulation) => ModelTransport,
  opts: TransportContractOptions = {},
): void {
  describe(`ModelTransport contract: ${name}`, () => {
    beforeEach(() => vi.useFakeTimers());
    afterEach(() => vi.useRealTimers());

    describe('clause 1: resolves { text, source }', () => {
      it.each([
        ['nano', 'on_device'],
        ['cloud', 'in_cloud'],
      ] as const)('a %s request resolves with source %s', async (side, source) => {
        const transport = makeTransport({ behavior: 'succeed', text: 'billing' });
        const pending = transport.call(request(side), new AbortController().signal);
        await vi.runAllTimersAsync();
        await expect(pending).resolves.toEqual({ text: 'billing', source });
      });
    });

    describe('clause 2: rejects only with a TransportError of the mapped kind', () => {
      it.each(Object.entries(EXPECTED_KIND) as [SimulatedFailure, TransportErrorKind][])(
        'a %s failure rejects with kind %s',
        async (failure, kind) => {
          const transport = makeTransport({ behavior: 'fail', failure });
          const tracked = track(transport.call(request('cloud'), new AbortController().signal));
          await vi.runAllTimersAsync();
          const outcome = tracked.outcome();
          expect(outcome.state).toBe('rejected');
          if (outcome.state !== 'rejected') return;
          expect(outcome.error).toBeInstanceOf(TransportError);
          expect((outcome.error as TransportError).kind).toBe(kind);
        },
      );
    });

    describe('clause 3: settles after abort', () => {
      it('a pending call settles once its signal aborts', async () => {
        const transport = makeTransport({ behavior: 'pending' });
        const controller = new AbortController();
        const tracked = track(transport.call(request('nano'), controller.signal));
        await vi.advanceTimersByTimeAsync(10);
        expect(tracked.outcome().state).toBe('pending');

        controller.abort();
        await vi.advanceTimersByTimeAsync(opts.settleAfterAbortMs ?? 0);
        const outcome = tracked.outcome();
        expect(outcome.state).not.toBe('pending');
        if (outcome.state === 'rejected') expect(outcome.error).toBeInstanceOf(TransportError);
      });

      it('a call started with an already aborted signal settles', async () => {
        const transport = makeTransport({ behavior: 'pending' });
        const controller = new AbortController();
        controller.abort();
        const tracked = track(transport.call(request('cloud'), controller.signal));
        await vi.advanceTimersByTimeAsync(opts.settleAfterAbortMs ?? 0);
        const outcome = tracked.outcome();
        expect(outcome.state).not.toBe('pending');
        if (outcome.state === 'rejected') expect(outcome.error).toBeInstanceOf(TransportError);
      });

      const hang = opts.hang;
      if (hang) {
        it('a call that ignores abort settles only after its linger time, and only with a TransportError', async () => {
          const transport = makeTransport({ behavior: 'hang', lingerMs: hang.lingerMs });
          const controller = new AbortController();
          const tracked = track(transport.call(request('nano'), controller.signal));
          controller.abort();

          await vi.advanceTimersByTimeAsync(hang.lingerMs - 1);
          expect(tracked.outcome().state).toBe('pending');

          await vi.advanceTimersByTimeAsync(1);
          const outcome = tracked.outcome();
          expect(outcome.state).toBe('rejected');
          if (outcome.state === 'rejected') expect(outcome.error).toBeInstanceOf(TransportError);
        });
      }
    });

    describe('clause 5: callHybrid', () => {
      it.each([
        ['prefer_on_device', 'on_device'],
        ['prefer_on_device', 'in_cloud'],
        ['prefer_in_cloud', 'in_cloud'],
        ['prefer_in_cloud', 'on_device'],
        ['prefer_on_device', null],
        ['prefer_in_cloud', null],
      ] as const)('a %s call resolves with the reported source %s', async (mode, source) => {
        const transport = makeTransport({ behavior: 'succeed', text: 'billing', hybridSource: source });
        const pending = transport.callHybrid(hybridRequest(mode), new AbortController().signal);
        await vi.runAllTimersAsync();
        await expect(pending).resolves.toEqual({ text: 'billing', source });
      });

      it.each(Object.entries(EXPECTED_KIND) as [SimulatedFailure, TransportErrorKind][])(
        'a %s failure rejects with kind %s',
        async (failure, kind) => {
          const transport = makeTransport({ behavior: 'fail', failure });
          const tracked = track(transport.callHybrid(hybridRequest('prefer_in_cloud'), new AbortController().signal));
          await vi.runAllTimersAsync();
          const outcome = tracked.outcome();
          expect(outcome.state).toBe('rejected');
          if (outcome.state !== 'rejected') return;
          expect(outcome.error).toBeInstanceOf(TransportError);
          expect((outcome.error as TransportError).kind).toBe(kind);
        },
      );

      it('a pending call settles once its signal aborts', async () => {
        const transport = makeTransport({ behavior: 'pending' });
        const controller = new AbortController();
        const tracked = track(transport.callHybrid(hybridRequest('prefer_on_device'), controller.signal));
        await vi.advanceTimersByTimeAsync(10);
        expect(tracked.outcome().state).toBe('pending');

        controller.abort();
        await vi.advanceTimersByTimeAsync(opts.settleAfterAbortMs ?? 0);
        const outcome = tracked.outcome();
        expect(outcome.state).not.toBe('pending');
        if (outcome.state === 'rejected') expect(outcome.error).toBeInstanceOf(TransportError);
      });

      it('a call started with an already aborted signal settles', async () => {
        const transport = makeTransport({ behavior: 'pending' });
        const controller = new AbortController();
        controller.abort();
        const tracked = track(transport.callHybrid(hybridRequest('prefer_in_cloud'), controller.signal));
        await vi.advanceTimersByTimeAsync(opts.settleAfterAbortMs ?? 0);
        const outcome = tracked.outcome();
        expect(outcome.state).not.toBe('pending');
        if (outcome.state === 'rejected') expect(outcome.error).toBeInstanceOf(TransportError);
      });

      const hang = opts.hang;
      if (hang) {
        it('a call that ignores abort settles only after its linger time, and only with a TransportError', async () => {
          const transport = makeTransport({ behavior: 'hang', lingerMs: hang.lingerMs });
          const controller = new AbortController();
          const tracked = track(transport.callHybrid(hybridRequest('prefer_on_device'), controller.signal));
          controller.abort();

          await vi.advanceTimersByTimeAsync(hang.lingerMs - 1);
          expect(tracked.outcome().state).toBe('pending');

          await vi.advanceTimersByTimeAsync(1);
          const outcome = tracked.outcome();
          expect(outcome.state).toBe('rejected');
          if (outcome.state === 'rejected') expect(outcome.error).toBeInstanceOf(TransportError);
        });
      }
    });
  });
}
