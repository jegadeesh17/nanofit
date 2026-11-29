import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createModelClient } from './client';
import { createFakeTransport } from './fakeTransport';
import type { HybridRequest, HybridTransportRequest, ModelClient, ModelConfig } from './types';
import type { FakeHybridStep, FakeStep } from '../fake/scenarios';

// Pacing for hybrid-mode calls when the browser is offline or Nano is not ready (AC-70). The rule is applied
// to the expected place of each answer: a call expected on the device skips the cloud queue only while the
// rolling minute has a free cloud slot.

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

/** A client whose connectivity the test controls, with a fake transport that records hybrid calls. */
function setup(step: FakeHybridStep = { text: 'a', delayMs: 5, source: 'on_device' }) {
  let online = true;
  const hybridSeen: HybridTransportRequest[] = [];
  const plain: FakeStep = { text: 'x', delayMs: 1 };
  const transport = createFakeTransport(
    () => plain,
    (req) => {
      hybridSeen.push(req);
      return step;
    },
  );
  const config: ModelConfig = {
    nanoTimeoutMs: 20_000,
    cloudTimeoutMs: 30_000,
    cloudPerMinute: 12,
    isOnline: () => online,
    now: () => Date.now(),
  };
  const client: ModelClient = createModelClient(transport, config);
  return {
    client,
    hybridSeen,
    goOffline: () => {
      online = false;
    },
  };
}

const hybrid = (over: Partial<HybridRequest> = {}): HybridRequest => ({
  mode: 'prefer_in_cloud',
  text: 't',
  nanoReady: true,
  timeoutMs: 20_000,
  ...over,
});

/** Fills the rolling minute with 12 cloud answers made while the browser was still online. */
async function fillWindow(client: ModelClient) {
  const calls = Array.from({ length: 12 }, () => client.generate({ side: 'cloud', purpose: 'case', text: 't', timeoutMs: 1000 }));
  await vi.advanceTimersByTimeAsync(1);
  await Promise.all(calls);
}

describe('hybrid pacing when a call is expected on the device (AC-70)', () => {
  it('AC-70: offline with Nano ready, a prefer_in_cloud call waits for a cloud slot when the window is full', async () => {
    const { client, hybridSeen, goOffline } = setup();
    await fillWindow(client);
    goOffline();
    const p = client.generateHybrid(hybrid({ mode: 'prefer_in_cloud', nanoReady: true }));
    await vi.advanceTimersByTimeAsync(58_000);
    expect(hybridSeen).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(2_000);
    expect(hybridSeen).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(5);
    expect((await p).status).toBe('ok');
  });

  it('AC-70: offline with Nano ready, a prefer_on_device call starts at once while the window has a free slot', async () => {
    const { client, hybridSeen, goOffline } = setup();
    goOffline();
    const p = client.generateHybrid(hybrid({ mode: 'prefer_on_device', nanoReady: true }));
    await vi.advanceTimersByTimeAsync(1);
    expect(hybridSeen).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(5);
    expect((await p).status).toBe('ok');
  });

  it('AC-70: offline with Nano not ready, a prefer_on_device call is not expected on the device, so it waits for a full window', async () => {
    const { client, hybridSeen, goOffline } = setup();
    await fillWindow(client);
    goOffline();
    const p = client.generateHybrid(hybrid({ mode: 'prefer_on_device', nanoReady: false }));
    await vi.advanceTimersByTimeAsync(58_000);
    expect(hybridSeen).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(2_000);
    expect(hybridSeen).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(5);
    expect((await p).status).toBe('ok');
  });

  it('AC-70: online with Nano not ready, a prefer_on_device call is expected in the cloud and waits for a full window', async () => {
    const { client, hybridSeen } = setup();
    await fillWindow(client);
    const p = client.generateHybrid(hybrid({ mode: 'prefer_on_device', nanoReady: false }));
    await vi.advanceTimersByTimeAsync(58_000);
    expect(hybridSeen).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(2_000);
    expect(hybridSeen).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(5);
    expect((await p).status).toBe('ok');
  });
});
