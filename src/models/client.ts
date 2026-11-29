import type { JsonSchema } from '../suite/types';
import { matchesSchema } from '../suite/validate';
import { createRateLimiter } from './rateLimiter';
import {
  TransportError,
  type CaseOutput,
  type GenerateRequest,
  type HybridRequest,
  type ModelClient,
  type ModelConfig,
  type ModelTransport,
  type Side,
} from './types';

export const QUOTA_MESSAGE = 'Cloud limit reached, try again in a minute';
/** The cell message for a rejected or unconfigured cloud call; the cause goes in `detail`. */
export const CONFIG_MESSAGE = 'App Check or API setup problem';

function failure(status: CaseOutput['status'], message: string): CaseOutput {
  return { status, text: null, parsed: undefined, latencyMs: null, source: null, message };
}

function errorOutput(e: unknown): CaseOutput {
  if (!(e instanceof TransportError)) {
    return failure('error', e instanceof Error ? e.message.slice(0, 200) : 'Unknown error');
  }
  switch (e.kind) {
    case 'quota':
      return failure('quota', QUOTA_MESSAGE);
    case 'offline':
      return failure('offline', 'No connection');
    case 'unavailable':
      return failure('unavailable', 'The on-device model is not available');
    case 'blocked':
      return failure('error', 'Blocked by safety filters');
    case 'config':
      return { ...failure('error', CONFIG_MESSAGE), detail: e.message.slice(0, 200) };
    case 'other':
      return failure('error', e.message.slice(0, 200));
  }
}

/**
 * Deadlines, latency, abandoned-call tracking, JSON parse and schema check,
 * cloud pacing and call counters, once, for every transport.
 */
export function createModelClient(transport: ModelTransport, cfg: ModelConfig): ModelClient {
  const counts: Record<Side, number> = { nano: 0, cloud: 0 };
  /**
   * Calls that timed out or were cancelled and have not settled yet. Each is waited for at most once
   * (AC-63): `cap` is created by the first idle() that waits for it and resolves when that cap elapses,
   * after which the call no longer blocks later idle() calls.
   */
  interface Abandoned {
    call: Promise<unknown>;
    cap?: Promise<void>;
    capTimer?: ReturnType<typeof setTimeout>;
    capElapsed: boolean;
  }
  const abandoned = new Set<Abandoned>();
  const limiter = createRateLimiter(cfg.cloudPerMinute, cfg.now);
  let hybridCalls = 0;

  /** One timed transport call: abort handling, abandoned-call tracking, error mapping, JSON parse and schema check. */
  interface Attempt {
    send: (signal: AbortSignal) => Promise<{ text: string; source: 'on_device' | 'in_cloud' | null }>;
    onStart: () => void;
    schema?: JsonSchema;
    timeoutMs: number;
    signal?: AbortSignal;
    /** True for a call that must run on the device: a result from the cloud is an error, never a score. */
    requireDevice: boolean;
  }

  async function attempt(req: Attempt): Promise<CaseOutput> {
    const controller = new AbortController();
    const onRunAbort = () => controller.abort();
    req.signal?.addEventListener('abort', onRunAbort);

    req.onStart();
    const started = cfg.now();
    const call = req.send(controller.signal).then(
      (result) => ({ kind: 'result' as const, result }),
      (error: unknown) => ({ kind: 'error' as const, error }),
    );

    let timer: ReturnType<typeof setTimeout> | undefined;
    const deadline = new Promise<{ kind: 'timeout' }>((resolve) => {
      timer = setTimeout(() => resolve({ kind: 'timeout' }), req.timeoutMs);
    });
    const cancelled = new Promise<{ kind: 'cancelled' }>((resolve) => {
      req.signal?.addEventListener('abort', () => resolve({ kind: 'cancelled' }), { once: true });
    });

    try {
      const outcome = await Promise.race([call, deadline, cancelled]);
      if (outcome.kind === 'timeout' || outcome.kind === 'cancelled') {
        controller.abort();
        const entry: Abandoned = { call, capElapsed: false };
        abandoned.add(entry);
        void call.finally(() => {
          clearTimeout(entry.capTimer);
          abandoned.delete(entry);
        });
        return outcome.kind === 'timeout'
          ? failure('timeout', `No answer within ${Math.round(req.timeoutMs / 1000)} s`)
          : failure('error', 'Cancelled');
      }
      if (outcome.kind === 'error') return errorOutput(outcome.error);

      const latencyMs = Math.round(cfg.now() - started);
      const { text, source } = outcome.result;

      if (req.requireDevice && source !== 'on_device') {
        return failure('error', 'Ran in the cloud unexpectedly');
      }
      if (!req.schema) return { status: 'ok', text, parsed: undefined, latencyMs, source };

      let parsed: unknown;
      try {
        parsed = JSON.parse(text);
      } catch {
        return { status: 'invalid', text, parsed: undefined, latencyMs, source, message: 'Not valid JSON' };
      }
      if (!matchesSchema(req.schema, parsed)) {
        return { status: 'invalid', text, parsed, latencyMs, source, message: 'Does not match the schema' };
      }
      return { status: 'ok', text, parsed, latencyMs, source };
    } finally {
      clearTimeout(timer);
      req.signal?.removeEventListener('abort', onRunAbort);
    }
  }

  async function generate(req: GenerateRequest): Promise<CaseOutput> {
    if (req.signal?.aborted) return failure('error', 'Cancelled');
    if (req.side === 'cloud' && !cfg.isOnline()) return failure('offline', 'No connection');
    if (req.side === 'cloud') await limiter.acquire();
    if (req.signal?.aborted) return failure('error', 'Cancelled');

    return attempt({
      send: (signal) => transport.call({ side: req.side, text: req.text, schema: req.schema }, signal),
      onStart: () => {
        counts[req.side] += 1;
      },
      schema: req.schema,
      timeoutMs: req.timeoutMs,
      signal: req.signal,
      requireDevice: req.side === 'nano',
    });
  }

  async function generateHybrid(req: HybridRequest): Promise<CaseOutput> {
    if (req.signal?.aborted) return failure('error', 'Cancelled');
    const online = cfg.isOnline();
    if (!online && req.mode === 'prefer_in_cloud' && !req.nanoReady) return failure('offline', 'No connection');

    // A call expected on the device starts without waiting only while the window has a free cloud slot.
    // It takes none, and is recorded afterwards if the SDK answered it in the cloud. Every other call waits for a slot.
    const expectedOnDevice = req.nanoReady && (req.mode === 'prefer_on_device' || !online);
    const unpaced = expectedOnDevice && limiter.hasFreeSlot();
    if (!unpaced) await limiter.acquire();
    if (req.signal?.aborted) return failure('error', 'Cancelled');

    const out = await attempt({
      send: (signal) => transport.callHybrid({ mode: req.mode, text: req.text, schema: req.schema }, signal),
      onStart: () => {
        hybridCalls += 1;
      },
      schema: req.schema,
      timeoutMs: req.timeoutMs,
      signal: req.signal,
      requireDevice: false,
    });
    // A timed-out or cancelled call has no reported source but may still have gone to the cloud, so it is recorded too.
    if (unpaced && (out.source === 'in_cloud' || out.source === null)) limiter.note();
    return out;
  }

  /** Waits for each abandoned call to settle or for its own single cap (started by its first wait) to elapse. */
  async function idle(capMs: number): Promise<void> {
    const blocking = [...abandoned].filter((entry) => !entry.capElapsed);
    if (blocking.length === 0) return;
    await Promise.all(
      blocking.map((entry) => {
        entry.cap ??= new Promise<void>((resolve) => {
          entry.capTimer = setTimeout(() => {
            entry.capElapsed = true;
            resolve();
          }, capMs);
        });
        return Promise.race([entry.call, entry.cap]);
      }),
    );
  }

  return { generate, generateHybrid, idle, counts: () => ({ ...counts }), hybridCalls: () => hybridCalls };
}
