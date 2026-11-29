import { AIError, AIErrorCode, InferenceMode } from 'firebase/ai';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CONFIG, DEVICE_CREATE_OPTIONS } from '../config';
import { DEFAULT_RUN_OPTIONS, runCases, type RunEvent } from '../run/runner';
import type { JsonSchema, ValidSuite } from '../suite/types';
import { validateSuite } from '../suite/validate';
import { QUOTA_MESSAGE } from './client';
import type { GenerateRequest, Side } from './types';

// Only the Firebase SDK entry points are replaced. The services factory, Firebase app setup, the SDK
// adapter, error mapping, the model client and the runner are the real modules.
const sdk = vi.hoisted(() => ({
  initializeApp: vi.fn(),
  initializeAppCheck: vi.fn(),
  getAI: vi.fn(),
  getGenerativeModel: vi.fn(),
}));

vi.mock('firebase/app', () => ({ initializeApp: sdk.initializeApp }));
vi.mock('firebase/app-check', () => ({ initializeAppCheck: sdk.initializeAppCheck, ReCaptchaEnterpriseProvider: class {} }));
vi.mock('firebase/ai', async (importOriginal) => ({
  ...(await importOriginal<typeof import('firebase/ai')>()),
  getAI: sdk.getAI,
  getGenerativeModel: sdk.getGenerativeModel,
  GoogleAIBackend: class {},
}));

const APP_HANDLE = { name: 'app' };
const AI_HANDLE = { name: 'ai' };

const FIREBASE_ENV: Record<string, string> = {
  VITE_FIREBASE_API_KEY: 'key-1',
  VITE_FIREBASE_AUTH_DOMAIN: 'demo.firebaseapp.com',
  VITE_FIREBASE_PROJECT_ID: 'demo-project',
  VITE_FIREBASE_APP_ID: '1:123:web:abc',
  VITE_FIREBASE_MESSAGING_SENDER_ID: '123',
  VITE_FIREBASE_STORAGE_BUCKET: 'demo.appspot.com',
  VITE_RECAPTCHA_SITE_KEY: 'site-key-1',
};

/** Every SDK generateContent call, in the order the adapter made it. */
interface SdkCall {
  side: Side;
  text: string;
  signal?: AbortSignal;
}
const sdkCalls: SdkCall[] = [];
type Answer = (call: SdkCall) => Promise<unknown>;
let answer: Answer = () => Promise.reject(new Error('no answer scripted for this test'));

function sideOfMode(mode: string): Side {
  return mode === InferenceMode.ONLY_ON_DEVICE ? 'nano' : 'cloud';
}

function sdkModel(_ai: unknown, params: { mode: string }) {
  return {
    generateContent: (text: string, options?: { signal?: AbortSignal }) => {
      const call = { side: sideOfMode(params.mode), text, signal: options?.signal };
      sdkCalls.push(call);
      return answer(call);
    },
  };
}

/** The shape the SDK resolves with; inferenceSource is omitted when the test wants the SDK's silence. */
function reply(text: string, inferenceSource?: 'on_device' | 'in_cloud') {
  return { response: { text: () => text, ...(inferenceSource ? { inferenceSource } : {}) } };
}

function http429(): AIError {
  return new AIError(AIErrorCode.FETCH_ERROR, 'Error fetching from https://example.test: [429 Too Many Requests]', {
    status: 429,
    statusText: 'Too Many Requests',
  });
}

const SCHEMA: JsonSchema = { type: 'object', properties: { label: { type: 'string' } }, required: ['label'] };
const CATEGORY_SCHEMA_TEXT = JSON.stringify({
  type: 'object',
  properties: { category: { type: 'string', enum: ['billing', 'bug'] } },
  required: ['category'],
});

const nanoRequest = (overrides: Partial<GenerateRequest> = {}): GenerateRequest => ({
  side: 'nano',
  purpose: 'case',
  text: 'Classify: refund',
  timeoutMs: CONFIG.nanoTimeoutMs,
  ...overrides,
});
const cloudRequest = (overrides: Partial<GenerateRequest> = {}): GenerateRequest => ({
  side: 'cloud',
  purpose: 'case',
  text: 'Classify: refund',
  schema: SCHEMA,
  timeoutMs: CONFIG.cloudTimeoutMs,
  ...overrides,
});

/** Two cases, an enum schema (so the suite is exact-match), and a category answer per input. */
function ticketSuite(): ValidSuite {
  const result = validateSuite({
    id: 'tickets',
    name: 'Tickets',
    prompt: 'Classify the ticket.',
    schemaText: CATEGORY_SCHEMA_TEXT,
    cases: [
      { id: 'c1', input: 'Refund please', expected: 'billing' },
      { id: 'c2', input: 'App crashes', expected: 'bug' },
    ],
  });
  if (!result.ok) throw new Error('The fixture suite must be valid');
  return result.suite;
}
const categoryJson = (text: string) => JSON.stringify({ category: text.includes('Refund') ? 'billing' : 'bug' });
const caseOf = (text: string) => (text.includes('Refund') ? 'refund' : 'crash');

async function liveServices(query = '') {
  const { createModelServices } = await import('./index');
  return createModelServices(new URLSearchParams(query));
}

beforeEach(() => {
  // Firebase keeps its app in module state; a fresh module graph per test keeps one test's app out of the next.
  vi.resetModules();
  vi.clearAllMocks();
  sdkCalls.length = 0;
  for (const [name, value] of Object.entries(FIREBASE_ENV)) vi.stubEnv(name, value);
  sdk.initializeApp.mockReturnValue(APP_HANDLE);
  sdk.getAI.mockReturnValue(AI_HANDLE);
  sdk.getGenerativeModel.mockImplementation(sdkModel);
  answer = () => Promise.reject(new Error('no answer scripted for this test'));
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe('live model services', () => {
  it('are not simulated, and do no Firebase work until a model is called', async () => {
    const services = await liveServices();
    expect(services.simulated).toBe(false);
    expect(services.timeouts).toEqual({
      nanoMs: CONFIG.nanoTimeoutMs,
      cloudMs: CONFIG.cloudTimeoutMs,
      hybridMs: CONFIG.hybridTimeoutMs,
    });
    expect(services.isOnline()).toBe(navigator.onLine);
    expect(sdk.initializeApp).not.toHaveBeenCalled();
  });

  it('reports a missing VITE_ setting as a config error on the first call, without throwing', async () => {
    vi.stubEnv('VITE_FIREBASE_PROJECT_ID', '');
    const services = await liveServices();
    await expect(services.client.generate(cloudRequest())).resolves.toMatchObject({
      status: 'error',
      message: 'App Check or API setup problem',
    });
    expect(sdk.initializeApp).not.toHaveBeenCalled();
    expect(sdkCalls).toEqual([]);
  });

  it('starts Firebase on the first call after the setting is fixed, so the earlier failure is not kept', async () => {
    vi.stubEnv('VITE_FIREBASE_PROJECT_ID', '');
    const services = await liveServices();
    await services.client.generate(cloudRequest());
    vi.stubEnv('VITE_FIREBASE_PROJECT_ID', 'demo-project');
    answer = () => Promise.resolve(reply('{"label":"billing"}', 'in_cloud'));
    await expect(services.client.generate(cloudRequest())).resolves.toMatchObject({ status: 'ok' });
    expect(sdk.initializeApp).toHaveBeenCalledTimes(1);
    expect(sdk.initializeApp).toHaveBeenCalledWith(expect.objectContaining({ projectId: 'demo-project' }));
  });
});

describe('requests through the live adapter', () => {
  it('AC-14: a Nano request runs with ONLY_ON_DEVICE on the AI handle the app created, and keeps its on-device source', async () => {
    answer = () => Promise.resolve(reply('Refund request', 'on_device'));
    const services = await liveServices();
    await expect(services.client.generate(nanoRequest())).resolves.toMatchObject({
      status: 'ok',
      text: 'Refund request',
      source: 'on_device',
    });
    expect(sdk.getAI).toHaveBeenCalledWith(APP_HANDLE, expect.anything());
    expect(sdk.getGenerativeModel).toHaveBeenCalledWith(AI_HANDLE, {
      mode: InferenceMode.ONLY_ON_DEVICE,
      onDeviceParams: { createOptions: DEVICE_CREATE_OPTIONS },
    });
  });

  it('AC-14: a cloud request runs with ONLY_IN_CLOUD on gemini-3.5-flash-lite and returns the parsed JSON', async () => {
    answer = () => Promise.resolve(reply('{"label":"billing"}', 'in_cloud'));
    const services = await liveServices();
    await expect(services.client.generate(cloudRequest())).resolves.toMatchObject({
      status: 'ok',
      source: 'in_cloud',
      parsed: { label: 'billing' },
    });
    expect(sdk.getGenerativeModel).toHaveBeenCalledWith(AI_HANDLE, {
      mode: InferenceMode.ONLY_IN_CLOUD,
      inCloudParams: {
        model: 'gemini-3.5-flash-lite',
        generationConfig: { responseMimeType: 'application/json', responseJsonSchema: SCHEMA },
      },
    });
  });

  it('AC-48: a cloud answer that is not JSON is Invalid output and keeps its text', async () => {
    answer = () => Promise.resolve(reply('Sorry, I cannot classify that.', 'in_cloud'));
    const services = await liveServices();
    await expect(services.client.generate(cloudRequest())).resolves.toMatchObject({
      status: 'invalid',
      message: 'Not valid JSON',
      text: 'Sorry, I cannot classify that.',
    });
  });

  it('AC-49: a cloud answer that is valid JSON but breaks the schema is Invalid output', async () => {
    answer = () => Promise.resolve(reply('{"label": 7}', 'in_cloud'));
    const services = await liveServices();
    await expect(services.client.generate(cloudRequest())).resolves.toMatchObject({
      status: 'invalid',
      message: 'Does not match the schema',
    });
  });

  it('AC-58: a cloud 429 becomes the quota status with the fixed message, and a later Nano call still runs', async () => {
    answer = (call) => (call.side === 'cloud' ? Promise.reject(http429()) : Promise.resolve(reply('Refund', 'on_device')));
    const services = await liveServices();
    await expect(services.client.generate(cloudRequest())).resolves.toMatchObject({
      status: 'quota',
      message: QUOTA_MESSAGE,
    });
    await expect(services.client.generate(nanoRequest())).resolves.toMatchObject({ status: 'ok' });
  });

  it('AC-60: offline, a cloud request is refused before the SDK is called, and a Nano request still runs', async () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    answer = () => Promise.resolve(reply('Refund', 'on_device'));
    const services = await liveServices();
    expect(services.isOnline()).toBe(false);
    await expect(services.client.generate(cloudRequest())).resolves.toMatchObject({ status: 'offline' });
    expect(sdkCalls).toEqual([]);
    await expect(services.client.generate(nanoRequest())).resolves.toMatchObject({ status: 'ok', source: 'on_device' });
    expect(sdkCalls.map((c) => c.side)).toEqual(['nano']);
  });

  it.each([
    ['no inference source', undefined],
    ['a cloud inference source', 'in_cloud' as const],
  ])('AC-14: a Nano answer with %s is an error, not a scored on-device answer', async (_label, source) => {
    answer = () => Promise.resolve(reply('Refund', source));
    const services = await liveServices();
    await expect(services.client.generate(nanoRequest())).resolves.toMatchObject({
      status: 'error',
      message: 'Ran in the cloud unexpectedly',
    });
  });
});

describe('deadlines through the live adapter', () => {
  it('AC-46: a Nano call the SDK has not answered at 20 s is Timed out', async () => {
    const services = await liveServices();
    vi.useFakeTimers();
    answer = () => new Promise(() => {});
    let settled: unknown;
    void services.client.generate(nanoRequest()).then((out) => (settled = out));
    await vi.advanceTimersByTimeAsync(CONFIG.nanoTimeoutMs - 100);
    expect(settled).toBeUndefined();
    await vi.advanceTimersByTimeAsync(100);
    expect(settled).toMatchObject({ status: 'timeout' });
  });

  it('AC-47: a Nano call answered at 19.9 s is not timed out', async () => {
    const services = await liveServices();
    vi.useFakeTimers();
    answer = () =>
      new Promise((resolve) => setTimeout(() => resolve(reply('Refund', 'on_device')), CONFIG.nanoTimeoutMs - 100));
    const pending = services.client.generate(nanoRequest());
    await vi.advanceTimersByTimeAsync(CONFIG.nanoTimeoutMs - 100);
    await expect(pending).resolves.toMatchObject({ status: 'ok' });
  });

  it('a cloud call past its deadline aborts the SDK request, so the cloud stops working on it', async () => {
    const services = await liveServices();
    vi.useFakeTimers();
    let seen: AbortSignal | undefined;
    answer = (call) =>
      new Promise((_resolve, reject) => {
        seen = call.signal;
        call.signal?.addEventListener('abort', () => reject(new DOMException('The operation was aborted.', 'AbortError')));
      });
    const pending = services.client.generate(cloudRequest());
    await vi.advanceTimersByTimeAsync(0);
    await vi.advanceTimersByTimeAsync(CONFIG.cloudTimeoutMs);
    await expect(pending).resolves.toMatchObject({ status: 'timeout' });
    expect(seen?.aborted).toBe(true);
  });
});

describe('a run through the live adapter', () => {
  const describeEvent = (e: RunEvent) =>
    e.type === 'call-start' ? `start ${e.side}` : e.type === 'call-end' ? `${e.side} ${e.output.status}` : e.type;

  it('AC-11, AC-12: runs Nano then cloud for each case with one call in flight, and reports each cell as it starts and ends', async () => {
    const services = await liveServices();
    let inFlight = 0;
    let maxInFlight = 0;
    answer = async (call) => {
      inFlight += 1;
      maxInFlight = Math.max(maxInFlight, inFlight);
      // Yield to the event loop so an overlapping call, if the runner allowed one, would be seen.
      await new Promise((resolve) => setTimeout(resolve, 0));
      inFlight -= 1;
      return reply(categoryJson(call.text), call.side === 'nano' ? 'on_device' : 'in_cloud');
    };
    const events: RunEvent[] = [];
    const outputs = await runCases(
      ticketSuite(),
      { client: services.client, nanoReady: true },
      { ...DEFAULT_RUN_OPTIONS, sides: ['nano', 'cloud'], onEvent: (e) => events.push(e) },
    );

    expect(sdkCalls.map((c) => `${c.side}:${caseOf(c.text)}`)).toEqual([
      'nano:refund',
      'cloud:refund',
      'nano:crash',
      'cloud:crash',
    ]);
    expect(maxInFlight).toBe(1);
    expect(outputs.nano.map((o) => o.status)).toEqual(['ok', 'ok']);
    expect(outputs.cloud.map((o) => o.status)).toEqual(['ok', 'ok']);
    expect(events.map(describeEvent)).toEqual([
      'start nano',
      'nano ok',
      'start cloud',
      'cloud ok',
      'start nano',
      'nano ok',
      'start cloud',
      'cloud ok',
    ]);
  });

  it('AC-48: an invalid cloud answer marks only its own cell invalid, and the run goes on', async () => {
    const services = await liveServices();
    answer = async (call) =>
      call.side === 'cloud' && call.text.includes('crashes') ? reply('no idea', 'in_cloud') : reply(categoryJson(call.text), call.side === 'nano' ? 'on_device' : 'in_cloud');
    const outputs = await runCases(
      ticketSuite(),
      { client: services.client, nanoReady: true },
      { ...DEFAULT_RUN_OPTIONS, sides: ['nano', 'cloud'], onEvent: () => {} },
    );
    expect(outputs.cloud.map((o) => o.status)).toEqual(['ok', 'invalid']);
    expect(outputs.nano.map((o) => o.status)).toEqual(['ok', 'ok']);
    expect(sdkCalls).toHaveLength(4);
  });

  it('AC-58: after a cloud 429, the remaining cloud cells are skipped without a call and Nano keeps running', async () => {
    const services = await liveServices();
    answer = async (call) =>
      call.side === 'cloud' ? Promise.reject(http429()) : reply(categoryJson(call.text), 'on_device');
    const events: RunEvent[] = [];
    const outputs = await runCases(
      ticketSuite(),
      { client: services.client, nanoReady: true },
      { ...DEFAULT_RUN_OPTIONS, sides: ['nano', 'cloud'], onEvent: (e) => events.push(e) },
    );
    expect(sdkCalls.filter((c) => c.side === 'cloud')).toHaveLength(1);
    expect(sdkCalls.filter((c) => c.side === 'nano')).toHaveLength(2);
    expect(outputs.cloud).toEqual([
      expect.objectContaining({ status: 'quota', message: QUOTA_MESSAGE }),
      expect.objectContaining({ status: 'quota', message: 'Limit reached' }),
    ]);
    expect(events.some((e) => e.type === 'quota-hit')).toBe(true);
  });

  // An on-device prompt cannot be cancelled. After its 20 s deadline the run waits at most one settle cap
  // (20 s) for it, then moves on and discards whatever it returns late (AC-46, AC-63, ADR-0012).
  it('AC-63: the cloud call starts after one settle cap while the timed-out on-device call is still running, and its late answer is discarded', async () => {
    const services = await liveServices();
    vi.useFakeTimers();
    const t0 = Date.now();
    let nanoSettled = false;
    let nanoSettledAtCloudStart: boolean | undefined;
    let cloudStartedAt: number | undefined;
    let nanoCalls = 0;
    answer = (call) => {
      if (call.side === 'cloud') {
        nanoSettledAtCloudStart ??= nanoSettled;
        cloudStartedAt ??= Date.now() - t0;
        return Promise.resolve(reply(categoryJson(call.text), 'in_cloud'));
      }
      nanoCalls += 1;
      if (nanoCalls > 1) return Promise.resolve(reply(categoryJson(call.text), 'on_device'));
      // The first on-device prompt takes 45 s: past its 20 s deadline and past the 20 s settle cap.
      return new Promise((resolve) =>
        setTimeout(() => {
          nanoSettled = true;
          resolve(reply(categoryJson(call.text), 'on_device'));
        }, 45_000),
      );
    };
    const run = runCases(
      ticketSuite(),
      { client: services.client, nanoReady: true },
      { ...DEFAULT_RUN_OPTIONS, sides: ['nano', 'cloud'], onEvent: () => {} },
    );
    await vi.advanceTimersByTimeAsync(60_000);
    const outputs = await run;
    expect(nanoSettledAtCloudStart).toBe(false);
    expect(cloudStartedAt).toBe(CONFIG.nanoTimeoutMs + CONFIG.settleCapMs);
    expect(outputs.nano.map((o) => o.status)).toEqual(['timeout', 'ok']);
    expect(outputs.nano[0]).toMatchObject({ text: null, parsed: undefined, latencyMs: null });
    expect(outputs.cloud.map((o) => o.status)).toEqual(['ok', 'ok']);
  });
});
