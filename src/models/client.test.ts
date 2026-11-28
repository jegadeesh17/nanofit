import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createModelClient } from './client';
import { createFakeTransport } from './fakeTransport';
import { TransportError, type ModelConfig, type TransportRequest } from './types';
import type { FakeStep } from '../fake/scenarios';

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
