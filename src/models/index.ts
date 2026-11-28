import type { Suite } from '../suite/types';
import { createModelClient } from './client';
import type { ModelClient } from './types';

export * from './types';
export { createModelClient, QUOTA_MESSAGE } from './client';

export interface ModelServices {
  client: ModelClient;
  /** Lets the scripted model answer an authored suite. A no-op for the live transport. */
  prepare(suite: Suite): void;
  /** Timeouts to use for run calls (the scripted model shortens them). */
  timeouts: { nanoMs: number; cloudMs: number };
  /** True when answers are scripted, not measured. */
  simulated: boolean;
  /** Whether cloud calls can currently be made. */
  isOnline: () => boolean;
  /** Sample to open when the URL names none (the scripted model may prefer a judged suite). */
  defaultSample?: string;
}

/**
 * Adapter selection: the scripted model in `fake` mode; the live Firebase
 * transport is not part of this build.
 */
export async function createModelServices(params: URLSearchParams): Promise<ModelServices> {
  if (import.meta.env.MODE === 'fake') {
    const { createFakeModelServices } = await import('./fakeTransport');
    const fake = createFakeModelServices(params);
    return {
      client: createModelClient(fake.transport, fake.config),
      prepare: fake.prepare,
      timeouts: { nanoMs: fake.config.nanoTimeoutMs, cloudMs: fake.config.cloudTimeoutMs },
      simulated: true,
      isOnline: fake.config.isOnline,
      defaultSample: fake.defaultSample,
    };
  }
  throw new Error('The live model transport is not part of this build. Run `npm run dev:fake` for the scripted model.');
}
