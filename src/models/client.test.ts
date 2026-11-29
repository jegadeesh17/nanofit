import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createModelClient } from './client';
import { createFakeTransport } from './fakeTransport';
import {
  TransportError,
  type HybridRequest,
  type HybridTransportRequest,
  type ModelClient,
  type ModelConfig,
  type TransportRequest,
} from './types';
import type { FakeHybridStep, FakeStep } from '../fake/scenarios';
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

describe('ModelClient generateHybrid (ADR-0014)', () => {
  const makeHybrid = (
    step: FakeHybridStep | ((r: HybridTransportRequest) => FakeHybridStep),
    over?: Partial<ModelConfig>,
  ) => {
    const seen: HybridTransportRequest[] = [];
    const startedAt: number[] = [];
    const t0 = Date.now();
    const transport = createFakeTransport(
      () => ({ text: 'x', delayMs: 1 }),
      (req) => {
        seen.push(req);
        startedAt.push(Date.now() - t0);
        return typeof step === 'function' ? step(req) : step;
      },
    );
    return { client: createModelClient(transport, cfg({ cloudPerMinute: 12, ...over })), seen, startedAt };
  };

  const req = (over: Partial<HybridRequest> = {}): HybridRequest => ({
    mode: 'prefer_in_cloud',
    text: 't',
    nanoReady: true,
    timeoutMs: 20_000,
    ...over,
  });

  const cloudCall = (client: ModelClient) =>
    client.generate({ side: 'cloud', purpose: 'case', text: 't', timeoutMs: 1000 });

  /** Uses `n` slots of the rolling window with cloud calls made at the current time. */
  async function useSlots(client: ModelClient, n: number) {
    const calls = Array.from({ length: n }, () => cloudCall(client));
    await vi.advanceTimersByTimeAsync(1);
    await Promise.all(calls);
  }

  it('AC-70: with a free slot, a call expected on the device starts at once and takes no slot when answered on the device', async () => {
    const { client, seen } = makeHybrid({ text: 'a', delayMs: 5, source: 'on_device' });
    for (let i = 0; i < 13; i++) {
      const p = client.generateHybrid(req({ mode: 'prefer_on_device' }));
      await vi.advanceTimersByTimeAsync(0);
      expect(seen).toHaveLength(i + 1);
      await vi.advanceTimersByTimeAsync(5);
      expect((await p).source).toBe('on_device');
    }
    // Thirteen on-device answers left the window empty: a cloud call still starts at once.
    let cloudDone = false;
    void cloudCall(client).then(() => (cloudDone = true));
    await vi.advanceTimersByTimeAsync(1);
    expect(cloudDone).toBe(true);
  });

  it('AC-70: with a full window a call expected on the device waits for a cloud slot', async () => {
    const { client, seen } = makeHybrid({ text: 'a', delayMs: 5, source: 'on_device' });
    await useSlots(client, 12);
    const p = client.generateHybrid(req({ mode: 'prefer_on_device' }));
    await vi.advanceTimersByTimeAsync(58_000);
    expect(seen).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(2_000);
    expect(seen).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(5);
    expect((await p).status).toBe('ok');
  });

  it('AC-70: a prefer_in_cloud call online waits for a slot when the window is full', async () => {
    const { client, seen } = makeHybrid({ text: 'a', delayMs: 5, source: 'in_cloud' });
    await useSlots(client, 12);
    const p = client.generateHybrid(req());
    await vi.advanceTimersByTimeAsync(58_000);
    expect(seen).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(2_000);
    expect(seen).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(5);
    expect((await p).source).toBe('in_cloud');
  });

  it('AC-70: an unpaced call answered in the cloud is counted, so the next cloud call waits', async () => {
    const { client } = makeHybrid({ text: 'a', delayMs: 5, source: 'in_cloud' });
    // Eleven slots used: one is free, so the unpaced call starts at once and takes none itself.
    await useSlots(client, 11);

    const p = client.generateHybrid(req({ mode: 'prefer_on_device' }));
    await vi.advanceTimersByTimeAsync(5);
    expect((await p).source).toBe('in_cloud');

    let next = false;
    void cloudCall(client).then(() => (next = true));
    await vi.advanceTimersByTimeAsync(50_000);
    expect(next).toBe(false);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(next).toBe(true);
  });

  it('AC-70: an unpaced call that times out is counted, so the next cloud call waits', async () => {
    const { client } = makeHybrid({ text: 'a', delayMs: 30_000, source: 'on_device' });
    // Eleven slots used: one is free, so the unpaced call starts at once and takes none itself.
    await useSlots(client, 11);

    const p = client.generateHybrid(req({ mode: 'prefer_on_device' }));
    await vi.advanceTimersByTimeAsync(20_000);
    expect(await p).toMatchObject({ status: 'timeout', source: null });

    let next = false;
    void cloudCall(client).then(() => (next = true));
    await vi.advanceTimersByTimeAsync(30_000);
    expect(next).toBe(false);
    await vi.advanceTimersByTimeAsync(11_000);
    expect(next).toBe(true);
  });

  it('AC-70: an unpaced call that is cancelled is counted, so the next cloud call waits', async () => {
    const { client } = makeHybrid({ text: 'a', delayMs: 30_000, source: 'on_device' });
    await useSlots(client, 11);

    const controller = new AbortController();
    const p = client.generateHybrid(req({ mode: 'prefer_on_device', signal: controller.signal }));
    await vi.advanceTimersByTimeAsync(5);
    controller.abort();
    expect(await p).toMatchObject({ status: 'error', message: 'Cancelled', source: null });

    let next = false;
    void cloudCall(client).then(() => (next = true));
    await vi.advanceTimersByTimeAsync(50_000);
    expect(next).toBe(false);
    await vi.advanceTimersByTimeAsync(11_000);
    expect(next).toBe(true);
  });

  it('AC-70: no 60 s window ever holds more than 12 cloud answers, however the calls are paced', async () => {
    const { client, startedAt } = makeHybrid({ text: 'a', delayMs: 10, source: 'in_cloud' });
    for (let i = 0; i < 30; i++) {
      // Sequential, as the test runs them: each starts after the previous one has returned.
      let settled = false;
      void client.generateHybrid(req({ mode: 'prefer_on_device' })).then(() => (settled = true));
      while (!settled) await vi.advanceTimersByTimeAsync(1_000);
    }
    expect(startedAt).toHaveLength(30);
    for (let i = 0; i + 12 < startedAt.length; i++) {
      expect((startedAt[i + 12] as number) - (startedAt[i] as number)).toBeGreaterThanOrEqual(60_000);
    }
  });

  it('AC-81: offline, prefer_in_cloud and Nano not Ready returns offline with no transport call', async () => {
    const { client, seen } = makeHybrid({ text: 'a', delayMs: 5, source: 'on_device' }, { isOnline: () => false });
    const out = await client.generateHybrid(req({ nanoReady: false }));
    expect(out.status).toBe('offline');
    expect(seen).toHaveLength(0);
    expect(client.hybridCalls()).toBe(0);
  });

  it('AC-81: offline, prefer_in_cloud and Nano Ready still makes the call', async () => {
    const { client, seen } = makeHybrid({ text: 'a', delayMs: 5, source: 'on_device' }, { isOnline: () => false });
    const p = client.generateHybrid(req());
    await vi.advanceTimersByTimeAsync(5);
    const out = await p;
    expect(seen).toHaveLength(1);
    expect(out).toMatchObject({ status: 'ok', source: 'on_device' });
  });

  it('AC-80: offline with prefer_on_device makes the call', async () => {
    const { client, seen } = makeHybrid({ text: 'a', delayMs: 5, source: 'on_device' }, { isOnline: () => false });
    const p = client.generateHybrid(req({ mode: 'prefer_on_device', nanoReady: false }));
    await vi.advanceTimersByTimeAsync(5);
    expect((await p).status).toBe('ok');
    expect(seen).toEqual([{ mode: 'prefer_on_device', text: 't', schema: undefined }]);
  });

  it('AC-72: a null source is kept on an ok output', async () => {
    const { client } = makeHybrid({ text: 'a', delayMs: 5, source: null });
    const p = client.generateHybrid(req());
    await vi.advanceTimersByTimeAsync(5);
    expect(await p).toMatchObject({ status: 'ok', text: 'a', source: null });
  });

  it('AC-82: a hybrid call times out at 20,000 ms but not at 19,900 ms, and is then waited for once', async () => {
    const quick = makeHybrid({ text: 'a', delayMs: 19_900, source: 'in_cloud' });
    const a = quick.client.generateHybrid(req());
    await vi.advanceTimersByTimeAsync(19_900);
    expect((await a).status).toBe('ok');

    const slow = makeHybrid({ hang: true, lingerMs: 600_000 });
    const b = slow.client.generateHybrid(req());
    await vi.advanceTimersByTimeAsync(20_000);
    expect(await b).toMatchObject({ status: 'timeout', source: null });

    let idle = false;
    void slow.client.idle(20_000).then(() => (idle = true));
    await vi.advanceTimersByTimeAsync(19_999);
    expect(idle).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(idle).toBe(true);
    let again = false;
    void slow.client.idle(20_000).then(() => (again = true));
    await vi.advanceTimersByTimeAsync(0);
    expect(again).toBe(true);
  });

  it('AC-83: text that is not JSON, or does not match the schema, is invalid and keeps its source', async () => {
    const schema = { type: 'object', properties: { category: { enum: ['a', 'b'] } }, required: ['category'] };
    for (const text of ['not json', '{"category":"zzz"}']) {
      const { client } = makeHybrid({ text, delayMs: 5, source: 'in_cloud' });
      const p = client.generateHybrid(req({ schema }));
      await vi.advanceTimersByTimeAsync(5);
      expect(await p).toMatchObject({ status: 'invalid', source: 'in_cloud' });
    }
  });

  it('AC-83: a 429 gives the quota status', async () => {
    const { client } = makeHybrid({ error: 'quota', delayMs: 5 });
    const p = client.generateHybrid(req());
    await vi.advanceTimersByTimeAsync(5);
    expect(await p).toMatchObject({ status: 'quota', message: 'Cloud limit reached, try again in a minute' });
  });

  it('AC-69, AC-75: hybridCalls() counts each hybrid transport call and counts() is unchanged', async () => {
    const { client } = makeHybrid({ text: 'a', delayMs: 5, source: 'on_device' });
    expect(client.hybridCalls()).toBe(0);
    for (let i = 1; i <= 3; i++) {
      const p = client.generateHybrid(req({ mode: 'prefer_on_device' }));
      await vi.advanceTimersByTimeAsync(5);
      await p;
      expect(client.hybridCalls()).toBe(i);
    }
    expect(client.counts()).toEqual({ nano: 0, cloud: 0 });
  });

  it('never rejects: a cancelled signal returns an error output without a transport call', async () => {
    const { client, seen } = makeHybrid({ text: 'a', delayMs: 5, source: 'on_device' });
    const controller = new AbortController();
    controller.abort();
    const out = await client.generateHybrid(req({ signal: controller.signal }));
    expect(out).toMatchObject({ status: 'error', message: 'Cancelled' });
    expect(seen).toHaveLength(0);
  });
});
