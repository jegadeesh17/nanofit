import { act, renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { CaseOutput, HybridRequest, ModelClient } from '../models/types';
import { validateSuite } from '../suite/validate';
import { useHybridTest, type HybridEnv } from './useHybridTest';

const validated = validateSuite({
  id: 's',
  name: 's',
  prompt: 'p',
  schemaText: '',
  cases: [1, 2, 3].map((n) => ({ id: `c${n}`, input: `in${n}`, expected: 'a' })),
});
if (!validated.ok) throw new Error('fixture suite is not valid');
const suite = validated.suite;

const answer: CaseOutput = { status: 'ok', text: 'a', parsed: undefined, latencyMs: 5, source: 'on_device' };
const cancelled: CaseOutput = { status: 'error', text: null, parsed: undefined, latencyMs: null, source: null, message: 'Cancelled' };

/** A client whose hybrid calls stay open until the test settles them or the call's signal aborts. */
function pendingClient() {
  const requests: HybridRequest[] = [];
  const resolvers: ((o: CaseOutput) => void)[] = [];
  const client: ModelClient = {
    generateHybrid(req) {
      requests.push(req);
      return new Promise<CaseOutput>((resolve) => {
        resolvers.push(resolve);
        req.signal?.addEventListener('abort', () => resolve(cancelled), { once: true });
      });
    },
    async generate() {
      throw new Error('not used');
    },
    async idle() {},
    counts: () => ({ nano: 0, cloud: 0 }),
    hybridCalls: () => requests.length,
  };
  return { client, requests, settle: (i: number, o: CaseOutput = answer) => resolvers[i]?.(o) };
}

const envFor = (client: ModelClient): HybridEnv => ({
  client,
  nanoReady: true,
  timeoutMs: 20_000,
  settleCapMs: 20_000,
  abandonedCallPolicy: 'wait-for-settle',
});

const flush = () =>
  act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });

describe('useHybridTest', () => {
  it('starts idle and not running', () => {
    const { client } = pendingClient();
    const { result } = renderHook(() => useHybridTest(envFor(client)));
    expect(result.current.state.status).toBe('idle');
    expect(result.current.running).toBe(false);
  });

  it('start runs the cases one at a time and ends done with every cell final', async () => {
    const { client, requests, settle } = pendingClient();
    const { result } = renderHook(() => useHybridTest(envFor(client)));
    act(() => result.current.start(suite, 'prefer_on_device'));
    expect(result.current.running).toBe(true);
    expect(result.current.state.mode).toBe('prefer_on_device');
    await flush();
    expect(requests).toHaveLength(1);
    for (let i = 0; i < 3; i++) {
      settle(i);
      await flush();
    }
    expect(requests).toHaveLength(3);
    expect(result.current.running).toBe(false);
    expect(result.current.state.status).toBe('done');
    expect(result.current.state.cells.every((c) => c.status === 'final')).toBe(true);
  });

  it('clear aborts a test in progress and returns to idle, and the aborted test makes no further call', async () => {
    const { client, requests, settle } = pendingClient();
    const { result } = renderHook(() => useHybridTest(envFor(client)));
    act(() => result.current.start(suite, 'prefer_in_cloud'));
    await flush();
    expect(requests[0]?.signal?.aborted).toBe(false);

    act(() => result.current.clear());
    await flush();
    expect(requests[0]?.signal?.aborted).toBe(true);
    expect(result.current.state.status).toBe('idle');
    expect(result.current.state.cells).toEqual([]);

    settle(0);
    await flush();
    expect(requests).toHaveLength(1);
    expect(result.current.state.status).toBe('idle');
  });

  it('unmount aborts a test in progress', async () => {
    const { client, requests } = pendingClient();
    const { result, unmount } = renderHook(() => useHybridTest(envFor(client)));
    act(() => result.current.start(suite, 'prefer_on_device'));
    await flush();
    unmount();
    expect(requests[0]?.signal?.aborted).toBe(true);
  });

  it('pagehide aborts a test in progress', async () => {
    const { client, requests } = pendingClient();
    const { result } = renderHook(() => useHybridTest(envFor(client)));
    act(() => result.current.start(suite, 'prefer_on_device'));
    await flush();
    window.dispatchEvent(new Event('pagehide'));
    expect(requests[0]?.signal?.aborted).toBe(true);
  });

  it('starting again replaces the test in progress and ignores its late events', async () => {
    const { client, requests, settle } = pendingClient();
    const { result } = renderHook(() => useHybridTest(envFor(client)));
    act(() => result.current.start(suite, 'prefer_on_device'));
    await flush();
    act(() => result.current.start(suite, 'prefer_in_cloud'));
    await flush();
    expect(requests[0]?.signal?.aborted).toBe(true);
    expect(requests).toHaveLength(2);
    settle(0);
    await flush();
    expect(result.current.state.mode).toBe('prefer_in_cloud');
    expect(result.current.state.cells[0]?.status).toBe('running');
  });
});
