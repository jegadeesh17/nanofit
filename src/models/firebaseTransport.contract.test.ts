import { AIError, AIErrorCode, InferenceMode } from 'firebase/ai';
import type { AI } from 'firebase/ai';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { CONFIG, DEVICE_CREATE_OPTIONS } from '../config';
import type { JsonSchema } from '../suite/types';
import { createFirebaseTransport } from './firebaseTransport';
import { runTransportContract, type SimulatedFailure, type Simulation } from './transport.contract';
import { TransportError, type HybridMode } from './types';

// The SDK is replaced by a model that acts out the current simulation; nothing here reaches the network.
const sdk = vi.hoisted(() => ({
  getGenerativeModel: vi.fn(),
  generateContent: vi.fn(),
}));

vi.mock('firebase/ai', async (importOriginal) => ({
  ...(await importOriginal<typeof import('firebase/ai')>()),
  getGenerativeModel: sdk.getGenerativeModel,
}));

const AI_HANDLE = { kind: 'ai' } as unknown as AI;
const LINGER_MS = 4_500;
const DEVICE_MODEL_MISSING = 'Inference mode is ONLY_ON_DEVICE, but an on-device model is not available.';

function http(status: number, statusText: string): AIError {
  return new AIError(AIErrorCode.FETCH_ERROR, `Error fetching from https://example.test: [${status} ${statusText}] boom`, {
    status,
    statusText,
  });
}

/** Each simulated failure that the SDK raises from generateContent, in the form the SDK reports it. */
const NATIVE_FAILURE: Record<Exclude<SimulatedFailure, 'safety_block'>, () => unknown> = {
  quota: () => http(429, 'Too Many Requests'),
  network: () => new TypeError('Failed to fetch'),
  device_not_ready: () => new AIError(AIErrorCode.UNSUPPORTED, DEVICE_MODEL_MISSING),
  auth: () => http(403, 'Forbidden'),
  unknown: () => new Error('something broke'),
};

/** A blocked response: the SDK returns it, and response.text() is what throws. */
const blockedError = () =>
  new AIError(AIErrorCode.RESPONSE_ERROR, 'Text not available. Response was blocked due to SAFETY', {
    response: { candidates: [], promptFeedback: { blockReason: 'SAFETY' } } as never,
  });

let simulation: Simulation = { behavior: 'succeed', text: 'ok' };

/** Where the SDK reports an answer ran: fixed by the mode for the two ONLY_ modes, chosen by the simulation for a hybrid mode. */
function sourceOf(mode: string, current: Simulation): string | undefined {
  if (mode === InferenceMode.ONLY_ON_DEVICE) return 'on_device';
  if (mode === InferenceMode.ONLY_IN_CLOUD) return 'in_cloud';
  if (current.behavior === 'succeed' && current.hybridSource !== undefined) return current.hybridSource ?? undefined;
  return 'in_cloud';
}

function actOut(current: Simulation, inferenceSource: string | undefined, signal?: AbortSignal): Promise<unknown> {
  switch (current.behavior) {
    case 'succeed': {
      const answer = current.text;
      return Promise.resolve({ response: { text: () => answer, inferenceSource } });
    }
    case 'fail': {
      if (current.failure === 'safety_block') {
        const text = (): string => {
          throw blockedError();
        };
        return Promise.resolve({ response: { text, inferenceSource } });
      }
      return Promise.reject(NATIVE_FAILURE[current.failure]());
    }
    case 'pending':
      // Like the SDK on a cloud request: an abort rejects the call.
      return new Promise((_resolve, reject) => {
        const abort = () => reject(new DOMException('The operation was aborted.', 'AbortError'));
        if (signal?.aborted) abort();
        else signal?.addEventListener('abort', abort, { once: true });
      });
    case 'hang':
      // Like an on-device prompt: the SDK does not stop it, so it ends only by itself.
      return new Promise((_resolve, reject) => {
        setTimeout(() => reject(new Error('The prompt finished')), current.lingerMs);
      });
  }
}

beforeEach(() => {
  sdk.getGenerativeModel.mockReset();
  sdk.generateContent.mockReset();
  sdk.getGenerativeModel.mockImplementation((_ai: unknown, params: { mode: string }) => ({
    generateContent: (text: string, options?: { signal?: AbortSignal }) => {
      sdk.generateContent(text, options);
      return actOut(simulation, sourceOf(params.mode, simulation), options?.signal);
    },
  }));
});

function makeTransport(next: Simulation) {
  simulation = next;
  return createFirebaseTransport(AI_HANDLE);
}

// Clauses 1 to 3 and 5 of the seam contract.
runTransportContract('firebaseTransport', makeTransport, { hang: { lingerMs: LINGER_MS } });

const SCHEMA: JsonSchema = { type: 'object', properties: { label: { type: 'string' } }, required: ['label'] };

async function callOnce(side: 'nano' | 'cloud', schema?: JsonSchema, signal = new AbortController().signal) {
  const transport = makeTransport({ behavior: 'succeed', text: '{"label":"billing"}' });
  return transport.call({ side, text: 'Classify this', schema }, signal);
}

// Clause 4: what the adapter asks of the SDK (AC-14).
describe('firebaseTransport requests (AC-14)', () => {
  it('a Nano request uses ONLY_ON_DEVICE with the device create options and the schema as responseConstraint', async () => {
    await callOnce('nano', SCHEMA);
    expect(sdk.getGenerativeModel).toHaveBeenCalledTimes(1);
    const [ai, params] = sdk.getGenerativeModel.mock.calls[0] ?? [];
    expect(ai).toBe(AI_HANDLE);
    expect(params).toEqual({
      mode: InferenceMode.ONLY_ON_DEVICE,
      onDeviceParams: { createOptions: DEVICE_CREATE_OPTIONS, promptOptions: { responseConstraint: SCHEMA } },
    });
  });

  it('a cloud request uses ONLY_IN_CLOUD, the configured model, JSON mime type and the schema as responseJsonSchema', async () => {
    await callOnce('cloud', SCHEMA);
    const [, params] = sdk.getGenerativeModel.mock.calls[0] ?? [];
    expect(CONFIG.cloudModel).toBe('gemini-3.5-flash-lite');
    expect(params).toEqual({
      mode: InferenceMode.ONLY_IN_CLOUD,
      inCloudParams: {
        model: 'gemini-3.5-flash-lite',
        generationConfig: { responseMimeType: 'application/json', responseJsonSchema: SCHEMA },
      },
    });
  });

  it('omits every schema field when the request has no schema', async () => {
    await callOnce('nano');
    await callOnce('cloud');
    const nano = sdk.getGenerativeModel.mock.calls[0]?.[1];
    const cloud = sdk.getGenerativeModel.mock.calls[1]?.[1];
    expect(nano).toEqual({ mode: InferenceMode.ONLY_ON_DEVICE, onDeviceParams: { createOptions: DEVICE_CREATE_OPTIONS } });
    expect(cloud).toEqual({ mode: InferenceMode.ONLY_IN_CLOUD, inCloudParams: { model: 'gemini-3.5-flash-lite' } });
  });

  it('sends the composed text and the abort signal to generateContent', async () => {
    const controller = new AbortController();
    await callOnce('cloud', undefined, controller.signal);
    expect(sdk.generateContent).toHaveBeenCalledWith('Classify this', { signal: controller.signal });
  });

  it('builds one model per side and schema, and reuses it', async () => {
    const transport = makeTransport({ behavior: 'succeed', text: 'x' });
    const signal = new AbortController().signal;
    await transport.call({ side: 'nano', text: 'a', schema: SCHEMA }, signal);
    await transport.call({ side: 'nano', text: 'b', schema: { ...SCHEMA } }, signal);
    await transport.call({ side: 'nano', text: 'c' }, signal);
    await transport.call({ side: 'cloud', text: 'd', schema: SCHEMA }, signal);
    expect(sdk.getGenerativeModel).toHaveBeenCalledTimes(3);
  });

  it('reports a response without an inference source as cloud, so a Nano call is not scored as on-device', async () => {
    sdk.getGenerativeModel.mockImplementation(() => ({
      generateContent: () => Promise.resolve({ response: { text: () => 'x' } }),
    }));
    const transport = createFirebaseTransport(AI_HANDLE);
    await expect(transport.call({ side: 'nano', text: 'a' }, new AbortController().signal)).resolves.toEqual({
      text: 'x',
      source: 'in_cloud',
    });
  });

  it('rejects with a TransportError when the SDK cannot build the model', async () => {
    sdk.getGenerativeModel.mockImplementation(() => {
      throw new AIError(AIErrorCode.UNSUPPORTED, DEVICE_MODEL_MISSING);
    });
    const transport = createFirebaseTransport(AI_HANDLE);
    const failure = await transport.call({ side: 'nano', text: 'a' }, new AbortController().signal).catch((e: unknown) => e);
    expect(failure).toBeInstanceOf(TransportError);
    expect((failure as TransportError).kind).toBe('unavailable');
  });
});

async function callHybridOnce(mode: HybridMode, schema?: JsonSchema, signal = new AbortController().signal) {
  const transport = makeTransport({ behavior: 'succeed', text: '{"label":"billing"}', hybridSource: 'on_device' });
  return transport.callHybrid({ mode, text: 'Classify this', schema }, signal);
}

// Clause 5: what callHybrid asks of the SDK (AC-68) and what it reports back (AC-72).
describe('firebaseTransport hybrid requests (AC-68, AC-72)', () => {
  it.each([
    ['prefer_on_device', InferenceMode.PREFER_ON_DEVICE],
    ['prefer_in_cloud', InferenceMode.PREFER_IN_CLOUD],
  ] as const)('AC-68: %s uses %s with the schema in both parameter blocks and the cloud model', async (mode, inferenceMode) => {
    await callHybridOnce(mode, SCHEMA);
    expect(sdk.getGenerativeModel).toHaveBeenCalledTimes(1);
    const [ai, params] = sdk.getGenerativeModel.mock.calls[0] ?? [];
    expect(ai).toBe(AI_HANDLE);
    expect(params).toEqual({
      mode: inferenceMode,
      onDeviceParams: { createOptions: DEVICE_CREATE_OPTIONS, promptOptions: { responseConstraint: SCHEMA } },
      inCloudParams: {
        model: 'gemini-3.5-flash-lite',
        generationConfig: { responseMimeType: 'application/json', responseJsonSchema: SCHEMA },
      },
    });
  });

  it('omits every schema field when the request has no schema', async () => {
    await callHybridOnce('prefer_on_device');
    expect(sdk.getGenerativeModel.mock.calls[0]?.[1]).toEqual({
      mode: InferenceMode.PREFER_ON_DEVICE,
      onDeviceParams: { createOptions: DEVICE_CREATE_OPTIONS },
      inCloudParams: { model: 'gemini-3.5-flash-lite' },
    });
  });

  it('sends the composed text and the abort signal to generateContent', async () => {
    const controller = new AbortController();
    await callHybridOnce('prefer_in_cloud', undefined, controller.signal);
    expect(sdk.generateContent).toHaveBeenCalledWith('Classify this', { signal: controller.signal });
  });

  it('builds one model per mode and schema, separate from the ONLY_ models, and reuses it', async () => {
    const transport = makeTransport({ behavior: 'succeed', text: 'x' });
    const signal = new AbortController().signal;
    await transport.callHybrid({ mode: 'prefer_on_device', text: 'a', schema: SCHEMA }, signal);
    await transport.callHybrid({ mode: 'prefer_on_device', text: 'b', schema: { ...SCHEMA } }, signal);
    await transport.callHybrid({ mode: 'prefer_in_cloud', text: 'c', schema: SCHEMA }, signal);
    await transport.callHybrid({ mode: 'prefer_in_cloud', text: 'd' }, signal);
    await transport.call({ side: 'cloud', text: 'e', schema: SCHEMA }, signal);
    expect(sdk.getGenerativeModel).toHaveBeenCalledTimes(4);
  });

  it('AC-72: a response without an inference source resolves with source null, not in_cloud', async () => {
    sdk.getGenerativeModel.mockImplementation(() => ({
      generateContent: () => Promise.resolve({ response: { text: () => 'x' } }),
    }));
    const transport = createFirebaseTransport(AI_HANDLE);
    await expect(transport.callHybrid({ mode: 'prefer_on_device', text: 'a' }, new AbortController().signal)).resolves.toEqual({
      text: 'x',
      source: null,
    });
  });

  it('rejects with a TransportError when the SDK cannot build the model', async () => {
    sdk.getGenerativeModel.mockImplementation(() => {
      throw new AIError(AIErrorCode.UNSUPPORTED, DEVICE_MODEL_MISSING);
    });
    const transport = createFirebaseTransport(AI_HANDLE);
    const failure = await transport.callHybrid({ mode: 'prefer_on_device', text: 'a' }, new AbortController().signal).catch((e: unknown) => e);
    expect(failure).toBeInstanceOf(TransportError);
    expect((failure as TransportError).kind).toBe('unavailable');
  });
});
