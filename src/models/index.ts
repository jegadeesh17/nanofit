import { CONFIG } from '../config';
import type { Suite } from '../suite/types';
import { createModelClient } from './client';
import type { ModelClient, ModelTransport } from './types';

export * from './types';
export { createModelClient, QUOTA_MESSAGE } from './client';

export interface ModelServices {
  client: ModelClient;
  /** Lets the scripted model answer an authored suite. A no-op for the live transport. */
  prepare(suite: Suite): void;
  /** Timeouts to use for run calls (the scripted model shortens them). */
  timeouts: { nanoMs: number; cloudMs: number; hybridMs: number };
  /** True when answers are scripted, not measured. */
  simulated: boolean;
  /** Whether cloud calls can currently be made. */
  isOnline: () => boolean;
  /** Sample to open when the URL names none (the scripted model may prefer a judged suite). */
  defaultSample?: string;
}

/**
 * Adapter selection: the scripted model in `fake` mode, the Firebase transport in every other mode.
 * Both are loaded on demand, so a fake build never contains Firebase and a live build never contains the scripted model.
 */
export async function createModelServices(params: URLSearchParams): Promise<ModelServices> {
  if (import.meta.env.MODE === 'fake') {
    const { createFakeModelServices } = await import('./fakeTransport');
    const fake = createFakeModelServices(params);
    return {
      client: createModelClient(fake.transport, fake.config),
      prepare: fake.prepare,
      timeouts: {
        nanoMs: fake.config.nanoTimeoutMs,
        cloudMs: fake.config.cloudTimeoutMs,
        hybridMs: fake.config.nanoTimeoutMs,
      },
      simulated: true,
      isOnline: fake.config.isOnline,
      defaultSample: fake.defaultSample,
    };
  }
  return createLiveModelServices();
}

async function createLiveModelServices(): Promise<ModelServices> {
  const [{ getFirebase }, { createFirebaseTransport }, { mapError }] = await Promise.all([
    import('../firebase/app'),
    import('./firebaseTransport'),
    import('./mapError'),
  ]);
  // Firebase starts on the first model call, so a missing setting surfaces as a `config` error on that call, not as a blank page.
  let transport: ModelTransport | undefined;
  const load = (): ModelTransport => (transport ??= createFirebaseTransport(getFirebase().ai));
  const lazy: ModelTransport = {
    call(req, signal) {
      let loaded: ModelTransport;
      try {
        loaded = load();
      } catch (err) {
        return Promise.reject(mapError(err));
      }
      return loaded.call(req, signal);
    },
    callHybrid(req, signal) {
      let loaded: ModelTransport;
      try {
        loaded = load();
      } catch (err) {
        return Promise.reject(mapError(err));
      }
      return loaded.callHybrid(req, signal);
    },
  };
  const isOnline = () => navigator.onLine;
  return {
    client: createModelClient(lazy, {
      nanoTimeoutMs: CONFIG.nanoTimeoutMs,
      cloudTimeoutMs: CONFIG.cloudTimeoutMs,
      cloudPerMinute: CONFIG.cloudPerMinute,
      isOnline,
      now: () => performance.now(),
    }),
    prepare: () => {},
    timeouts: { nanoMs: CONFIG.nanoTimeoutMs, cloudMs: CONFIG.cloudTimeoutMs, hybridMs: CONFIG.hybridTimeoutMs },
    simulated: false,
    isOnline,
  };
}
