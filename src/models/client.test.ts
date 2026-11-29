import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createModelClient } from './client';
import { createFakeTransport } from './fakeTransport';
import { TransportError, type ModelConfig, type TransportRequest } from './types';
import type { FakeStep } from '../fake/scenarios';
import { DEFAULT_RUN_OPTIONS, runCases } from '../run/runner';
import { validateSuite } from '../suite/validate';

const cfg = (over: Partial<ModelConfig> = {}): ModelConfig => ({
  nanoTimeoutMs: 20_000,
  cloudTimeoutMs: 30_000,
  cloudPerMinute: 1000,
  isOnline: () => true,
  now: () => Date.now(),
  ...over,
});

const make = (step: FakeStep | ((r: TransportRequest) => FakeStep), over?: Partial<ModelConfig>) => {
  const seen: TransportRequest[] = [];
  const transport = createFakeTransport((req) => {
    seen.push(req);
    return typeof step === 'function' ? step(req) : step;
  });
  return { client: createModelClient(transport, cfg(over)), seen };
};

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe('ModelClient', () => {
  it('AC-47: a Nano call returning at 19.9 s is not timed out', async () => {
    const { client } = make({ text: 'billing', delayMs: 19_900 });
    const p = client.generate({ side: 'nano', purpose: 'case', text: 't', timeoutMs: 20_000 });
    await vi.advanceTimersByTimeAsync(19_900);
    const out = await p;
    expect(out.status).toBe('ok');
    expect(out.latencyMs).toBe(19_900);
  });

  it('AC-46: a Nano call not back after 20 s is timed out and counted as a failure', async () => {
    const { client } = make({ text: 'billing', delayMs: 25_000 });
    const p = client.generate({ side: 'nano', purpose: 'case', text: 't', timeoutMs: 20_000 });
    await vi.advanceTimersByTimeAsync(20_000);
    const out = await p;
    expect(out.status).toBe('timeout');
    expect(out.latencyMs).toBeNull();
  });

  it('keeps an abandoned call until it settles, and idle() waits for it', async () => {
    const { client } = make({ hang: true, lingerMs: 5_000 });
    const p = client.generate({ side: 'nano', purpose: 'case', text: 't', timeoutMs: 1_000 });
    await vi.advanceTimersByTimeAsync(1_000);
    expect((await p).status).toBe('timeout');
    let idle = false;
    void client.idle(20_000).then(() => (idle = true));
    await vi.advanceTimersByTimeAsync(3_000);
    expect(idle).toBe(false);
    await vi.advanceTimersByTimeAsync(2_000);
    expect(idle).toBe(true);
  });

  it('refuses a cloud call while offline and makes no transport call', async () => {
    const { client, seen } = make({ text: 'x', delayMs: 10 }, { isOnline: () => false });
    const out = await client.generate({ side: 'cloud', purpose: 'case', text: 't', timeoutMs: 1000 });
    expect(out.status).toBe('offline');
    expect(seen).toHaveLength(0);
    expect(client.counts()).toEqual({ nano: 0, cloud: 0 });
  });

  it('still calls Nano while offline (AC-60)', async () => {
    const { client } = make({ text: 'x', delayMs: 10 }, { isOnline: () => false });
    const p = client.generate({ side: 'nano', purpose: 'case', text: 't', timeoutMs: 1000 });
    await vi.advanceTimersByTimeAsync(10);
    expect((await p).status).toBe('ok');
  });

  it('maps a 429 to the quota status with the fixed message (AC-58)', async () => {
    const { client } = make({ error: 'quota', delayMs: 5 });
    const p = client.generate({ side: 'cloud', purpose: 'case', text: 't', timeoutMs: 1000 });
    await vi.advanceTimersByTimeAsync(5);
    const out = await p;
    expect(out.status).toBe('quota');
    expect(out.message).toBe('Cloud limit reached, try again in a minute');
  });

  const schema = { type: 'object', properties: { category: { enum: ['a', 'b'] } }, required: ['category'] };

  it('AC-48: text that is not JSON is Invalid output when the suite has a schema', async () => {
    const { client } = make({ text: 'not json at all', delayMs: 5 });
    const p = client.generate({ side: 'nano', purpose: 'case', text: 't', schema, timeoutMs: 1000 });
    await vi.advanceTimersByTimeAsync(5);
    expect((await p).status).toBe('invalid');
  });

  it('AC-49: JSON that does not match the schema is Invalid output', async () => {
    const { client } = make({ text: '{"category":"zzz"}', delayMs: 5 });
    const p = client.generate({ side: 'nano', purpose: 'case', text: 't', schema, timeoutMs: 1000 });
    await vi.advanceTimersByTimeAsync(5);
    expect((await p).status).toBe('invalid');
  });

  it('accepts JSON that matches the schema and parses it', async () => {
    const { client } = make({ text: '{"category":"a"}', delayMs: 5 });
    const p = client.generate({ side: 'cloud', purpose: 'case', text: 't', schema, timeoutMs: 1000 });
    await vi.advanceTimersByTimeAsync(5);
    const out = await p;
    expect(out.status).toBe('ok');
    expect(out.parsed).toEqual({ category: 'a' });
  });

  it('turns a Nano result that ran in the cloud into an error, never a silent cloud score', async () => {
    const transport = {
      call: async () => ({ text: 'x', source: 'in_cloud' as const }),
      callHybrid: async () => ({ text: 'x', source: 'in_cloud' as const }),
    };
    const client = createModelClient(transport, cfg());
    const out = await client.generate({ side: 'nano', purpose: 'case', text: 't', timeoutMs: 1000 });
    expect(out.status).toBe('error');
    expect(out.message).toMatch(/cloud unexpectedly/i);
  });

  it('never rejects, even when the transport throws something unexpected', async () => {
    const transport = {
      call: async () => {
        throw new TransportError('other', 'boom');
      },
      callHybrid: async () => {
        throw new TransportError('other', 'boom');
      },
    };
    const client = createModelClient(transport, cfg());
    const out = await client.generate({ side: 'cloud', purpose: 'case', text: 't', timeoutMs: 1000 });
    expect(out).toMatchObject({ status: 'error', message: 'boom' });
  });

  it('counts transport calls per side', async () => {
    const { client } = make({ text: 'x', delayMs: 1 });
    const a = client.generate({ side: 'nano', purpose: 'case', text: 't', timeoutMs: 1000 });
    await vi.advanceTimersByTimeAsync(1);
    await a;
    const b = client.generate({ side: 'cloud', purpose: 'case', text: 't', timeoutMs: 1000 });
    await vi.advanceTimersByTimeAsync(1);
    await b;
    expect(client.counts()).toEqual({ nano: 1, cloud: 1 });
  });
});

describe('ModelClient settle cap (AC-63, ADR-0012)', () => {
  const STUCK_MS = 600_000;

  async function abandonNano(client: ReturnType<typeof make>['client']) {
    const p = client.generate({ side: 'nano', purpose: 'case', text: 't', timeoutMs: 1_000 });
    await vi.advanceTimersByTimeAsync(1_000);
    expect((await p).status).toBe('timeout');
  }

  it('AC-63: idle() waits for an abandoned call once; after its cap it no longer blocks later idle() calls', async () => {
    const { client } = make({ hang: true, lingerMs: STUCK_MS });
    await abandonNano(client);

    let first = false;
    void client.idle(20_000).then(() => (first = true));
    await vi.advanceTimersByTimeAsync(19_999);
    expect(first).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(first).toBe(true);

    let second = false;
    void client.idle(20_000).then(() => (second = true));
    await vi.advanceTimersByTimeAsync(0);
    expect(second).toBe(true);
  });

  it('AC-63: the cap is measured from the first wait, so a later idle() only waits for what is left', async () => {
    const { client } = make({ hang: true, lingerMs: STUCK_MS });
    await abandonNano(client);

    void client.idle(20_000);
    await vi.advanceTimersByTimeAsync(15_000);
    let second = false;
    void client.idle(20_000).then(() => (second = true));
    await vi.advanceTimersByTimeAsync(4_999);
    expect(second).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(second).toBe(true);
  });

  it('AC-63: an abandoned call that settles before its cap releases idle() at once', async () => {
    const { client } = make({ hang: true, lingerMs: 5_000 });
    await abandonNano(client);
    let done = false;
    void client.idle(20_000).then(() => (done = true));
    await vi.advanceTimersByTimeAsync(4_000);
    expect(done).toBe(true);
  });

  describe('through a run', () => {
    const threeCases = (() => {
      const r = validateSuite({
        id: 's',
        name: 's',
        prompt: 'p',
        schemaText: '',
        cases: [1, 2, 3].map((n) => ({ id: `c${n}`, input: `in${n}`, expected: 'a' })),
      });
      if (!r.ok) throw new Error('fixture');
      return r.suite;
    })();

    /** Nano calls whose 1-based number is in `stuck` hang for ten minutes; every other call answers in 10 ms. */
    function runWith(stuck: number[]) {
      const startedAt: Record<string, number> = {};
      let nanoCalls = 0;
      const t0 = Date.now();
      const { client } = make((req) => {
        const n = req.side === 'nano' ? ++nanoCalls : nanoCalls;
        startedAt[`${req.side}${n}`] = Date.now() - t0;
        if (req.side === 'nano' && stuck.includes(n)) return { hang: true, lingerMs: STUCK_MS };
        return { text: 'a', delayMs: 10 };
      });
      const run = runCases(
        threeCases,
        { client, nanoReady: true },
        { ...DEFAULT_RUN_OPTIONS, sides: ['nano', 'cloud'], onEvent: () => {} },
      );
      return { run, startedAt };
    }

    it('AC-63: a Nano call stuck on case 1 of 3 adds one settle cap to the run, not one per later call', async () => {
      const { run, startedAt } = runWith([1]);
      let finished = false;
      void run.then(() => (finished = true));
      // 20 s deadline + 20 s cap + three quick calls. Waiting 20 s before each later call would take 100 s more.
      await vi.advanceTimersByTimeAsync(41_000);
      expect(finished).toBe(true);
      const outputs = await run;
      expect(outputs.nano.map((o) => o.status)).toEqual(['timeout', 'ok', 'ok']);
      expect(outputs.cloud.map((o) => o.status)).toEqual(['ok', 'ok', 'ok']);
      expect(startedAt.cloud1).toBe(40_000);
      expect(startedAt.nano2).toBe(40_010);
    });

    it('AC-63: a second, separately abandoned Nano call gets its own settle cap', async () => {
      const { run, startedAt } = runWith([1, 2]);
      let finished = false;
      void run.then(() => (finished = true));
      await vi.advanceTimersByTimeAsync(81_000);
      expect(finished).toBe(true);
      const outputs = await run;
      expect(outputs.nano.map((o) => o.status)).toEqual(['timeout', 'timeout', 'ok']);
      // Call 1: deadline at 20 s, cap to 40 s. Call 2 starts with no wait (call 1's cap is spent), times out at 60 s,
      // and is waited for until 80 s while call 1, still stuck, is not waited for again.
      expect(startedAt.cloud1).toBe(40_000);
      expect(startedAt.nano2).toBe(40_010);
      expect(startedAt.cloud2).toBe(80_010);
      expect(startedAt.nano3).toBe(80_020);
    });
  });
});
