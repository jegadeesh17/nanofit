import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createFakeBackend, FAKE_TIMING } from '../fake/scenarios';
import { createModelClient } from '../models/client';
import { createFakeTransport } from '../models/fakeTransport';
import type { CaseOutput, HybridTransportRequest, ModelClient } from '../models/types';
import type { VerdictKind } from '../report/types';
import { loadSample } from '../samples';
import { composePrompt, validateSuite } from '../suite/validate';
import {
  hybridModeFor,
  hybridReducer,
  initialHybridState,
  runHybrid,
  type HybridAction,
  type HybridEvent,
  type HybridState,
} from './hybrid';

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

const validated = validateSuite(loadSample('support-triage').suite);
if (!validated.ok) throw new Error('fixture suite is not valid');
const suite = validated.suite;
const N = suite.cases.length;

const TIMEOUT_MS = 3000;
const SETTLE_CAP_MS = 20_000;

type RunOpts = Parameters<typeof runHybrid>[2];

/** The real client over the scripted transport of one scenario, with every hybrid transport call logged. */
function setup(scenario: string) {
  const backend = createFakeBackend(scenario, { device: 'ready', online: true });
  const log: { text: string; at: number; mode: string }[] = [];
  let inFlight = 0;
  let maxInFlight = 0;
  const inner = createFakeTransport(backend.script, backend.hybrid);
  const transport = {
    ...inner,
    async callHybrid(req: HybridTransportRequest, signal: AbortSignal) {
      log.push({ text: req.text, at: Date.now(), mode: req.mode });
      inFlight++;
      maxInFlight = Math.max(maxInFlight, inFlight);
      try {
        return await inner.callHybrid(req, signal);
      } finally {
        inFlight--;
      }
    },
  };
  const client = createModelClient(transport, {
    nanoTimeoutMs: 20_000,
    cloudTimeoutMs: 30_000,
    cloudPerMinute: 1000,
    isOnline: () => true,
    now: () => Date.now(),
  });
  return { client, log, maxInFlight: () => maxInFlight };
}

function opts(events: HybridEvent[], over: Partial<RunOpts> = {}): RunOpts {
  return {
    mode: 'prefer_on_device',
    timeoutMs: TIMEOUT_MS,
    abandonedCallPolicy: 'wait-for-settle',
    settleCapMs: SETTLE_CAP_MS,
    onEvent: (e) => events.push(e),
    ...over,
  };
}

async function runToEnd(client: ModelClient, events: HybridEvent[], over?: Partial<RunOpts>) {
  const p = runHybrid(suite, { client, nanoReady: true }, opts(events, over));
  await vi.runAllTimersAsync();
  return p;
}

describe('hybridModeFor', () => {
  it('AC-68: PREFER_ON_DEVICE maps to prefer_on_device and every other verdict to prefer_in_cloud', () => {
    const verdicts: [VerdictKind, string][] = [
      ['PREFER_ON_DEVICE', 'prefer_on_device'],
      ['BORDERLINE', 'prefer_in_cloud'],
      ['PREFER_IN_CLOUD', 'prefer_in_cloud'],
      ['CANT_MEASURE', 'prefer_in_cloud'],
    ];
    for (const [verdict, mode] of verdicts) expect(hybridModeFor(verdict)).toBe(mode);
  });
});

describe('runHybrid', () => {
  it('AC-69: makes one call per case, one at a time in case order, with the composed prompt, and no plain calls', async () => {
    const { client, log, maxInFlight } = setup('mixed');
    const events: HybridEvent[] = [];
    const out = await runToEnd(client, events);

    expect(out).toHaveLength(N);
    expect(client.hybridCalls()).toBe(N);
    expect(client.counts()).toEqual({ nano: 0, cloud: 0 });
    expect(maxInFlight()).toBe(1);
    expect(log.map((c) => c.text)).toEqual(suite.cases.map((c) => composePrompt(suite.prompt, c.input)));
    expect(log.every((c) => c.mode === 'prefer_on_device')).toBe(true);
    expect(events.filter((e) => e.type === 'call-start').map((e) => (e as { caseIndex: number }).caseIndex)).toEqual(
      Array.from({ length: N }, (_, i) => i),
    );
  });

  it('AC-69: passes the suite schema to the call', async () => {
    const schemaSuite = validateSuite(loadSample('receipt-extract').suite);
    if (!schemaSuite.ok) throw new Error('fixture suite is not valid');
    const seen: unknown[] = [];
    const client: ModelClient = {
      async generate() {
        throw new Error('not used');
      },
      async generateHybrid(req) {
        seen.push(req.schema);
        return { status: 'ok', text: '{}', parsed: {}, latencyMs: 1, source: 'on_device' };
      },
      async idle() {},
      counts: () => ({ nano: 0, cloud: 0 }),
      hybridCalls: () => 0,
    };
    await runHybrid(schemaSuite.suite, { client, nanoReady: true }, opts([]));
    expect(schemaSuite.suite.schema).toBeDefined();
    expect(seen).toHaveLength(schemaSuite.suite.cases.length);
    expect(seen.every((s) => s === schemaSuite.suite.schema)).toBe(true);
  });

  it('AC-79: a 429 on case 3 stops the calls, gives later cases a quota output, and sends one quota-hit', async () => {
    const { client } = setup('hybrid-quota');
    const events: HybridEvent[] = [];
    const out = await runToEnd(client, events);

    expect(client.hybridCalls()).toBe(3);
    expect(out.map((o) => o.status)).toEqual([
      ...Array<string>(2).fill('ok'),
      ...Array<string>(N - 2).fill('quota'),
    ]);
    expect(events.filter((e) => e.type === 'quota-hit')).toHaveLength(1);
    const ends = events.filter((e): e is Extract<HybridEvent, { type: 'call-end' }> => e.type === 'call-end');
    expect(ends).toHaveLength(N);
    expect(ends[N - 1]?.output.message).toBe('Limit reached');
  });

  it('AC-82: a case that times out is not called again, and the next case waits for the abandoned call to settle', async () => {
    const { client, log } = setup('hybrid-timeout');
    const out = await runToEnd(client, []);

    expect(out[1]?.status).toBe('timeout');
    expect(out[1]?.source).toBeNull();
    expect(client.hybridCalls()).toBe(N);
    expect(log.filter((c) => c.text === log[1]?.text)).toHaveLength(1);
    // The next case starts only once the stuck call has finished (within the settle cap), not at the timeout.
    expect((log[2]?.at ?? 0) - (log[1]?.at ?? 0)).toBe(FAKE_TIMING.hangLingerMs);
  });

  it('AC-82: with the continue policy the next case starts at the timeout and idle is never called', async () => {
    const { client, log } = setup('hybrid-timeout');
    const idle = vi.spyOn(client, 'idle');
    await runToEnd(client, [], { abandonedCallPolicy: 'continue' });
    expect(idle).not.toHaveBeenCalled();
    expect((log[2]?.at ?? 0) - (log[1]?.at ?? 0)).toBe(TIMEOUT_MS);
  });

  it('AC-82: with wait-for-settle, idle is awaited with the settle cap before every call', async () => {
    const { client } = setup('mixed');
    const idle = vi.spyOn(client, 'idle');
    await runToEnd(client, []);
    expect(idle).toHaveBeenCalledTimes(N);
    expect(idle).toHaveBeenCalledWith(SETTLE_CAP_MS);
  });

  it('AC-72: an answer with no reported source is carried through with a null source', async () => {
    const { client } = setup('hybrid-unknown');
    const out = await runToEnd(client, []);
    expect(out[1]?.status).toBe('ok');
    expect(out[1]?.source).toBeNull();
  });

  it('stops on abort and leaves the cases not reached queued', async () => {
    const { client } = setup('mixed');
    const controller = new AbortController();
    const events: HybridEvent[] = [];
    const p = runHybrid(
      suite,
      { client, nanoReady: true },
      opts(events, {
        signal: controller.signal,
        onEvent: (e) => {
          events.push(e);
          if (e.type === 'call-end' && e.caseIndex === 0) controller.abort();
        },
      }),
    );
    await vi.runAllTimersAsync();
    const out = await p;
    expect(out).toHaveLength(1);
    expect(client.hybridCalls()).toBe(1);
    expect(events.filter((e) => e.type === 'call-start')).toHaveLength(1);
  });

  it('makes no call when already aborted', async () => {
    const { client } = setup('mixed');
    const controller = new AbortController();
    controller.abort();
    const out = await runHybrid(suite, { client, nanoReady: true }, opts([], { signal: controller.signal }));
    expect(out).toEqual([]);
    expect(client.hybridCalls()).toBe(0);
  });
});

describe('hybridReducer', () => {
  const output: CaseOutput = { status: 'ok', text: 'a', parsed: undefined, latencyMs: 5, source: 'on_device' };
  const start: HybridAction = { type: 'start', mode: 'prefer_on_device', suiteKey: 'k', caseCount: 2 };

  it('start queues one cell per case and records the mode and suite key', () => {
    expect(hybridReducer(initialHybridState, start)).toEqual({
      status: 'running',
      mode: 'prefer_on_device',
      suiteKey: 'k',
      cells: [
        { status: 'queued', output: null },
        { status: 'queued', output: null },
      ],
      quotaHit: false,
    });
  });

  it('call-start and call-end move one cell, and the state is done when every cell is final', () => {
    let s = hybridReducer(initialHybridState, start);
    s = hybridReducer(s, { type: 'call-start', caseIndex: 0 });
    expect(s.cells[0]).toEqual({ status: 'running', output: null });
    expect(s.cells[1]?.status).toBe('queued');
    s = hybridReducer(s, { type: 'call-end', caseIndex: 0, output });
    expect(s.cells[0]).toEqual({ status: 'final', output });
    expect(s.status).toBe('running');
    s = hybridReducer(s, { type: 'call-end', caseIndex: 1, output });
    expect(s.status).toBe('done');
  });

  it('quota-hit sets the flag and keeps the cells', () => {
    const s = hybridReducer(hybridReducer(initialHybridState, start), { type: 'quota-hit' });
    expect(s.quotaHit).toBe(true);
    expect(s.cells).toHaveLength(2);
  });

  it('clear returns to idle, and later events from the cleared test change nothing', () => {
    const running = hybridReducer(initialHybridState, start);
    const cleared = hybridReducer(running, { type: 'clear' });
    expect(cleared).toEqual(initialHybridState);
    expect(hybridReducer(cleared, { type: 'call-end', caseIndex: 0, output })).toBe(cleared);
    expect(hybridReducer(cleared, { type: 'quota-hit' })).toBe(cleared);
  });

  it('is pure: it does not change the state it is given', () => {
    const before: HybridState = hybridReducer(initialHybridState, start);
    const snapshot = JSON.parse(JSON.stringify(before)) as HybridState;
    hybridReducer(before, { type: 'call-end', caseIndex: 0, output });
    hybridReducer(before, { type: 'quota-hit' });
    expect(before).toEqual(snapshot);
  });
});
