import type { DeviceProbe } from './types';

export * from './types';

/** Adapter selection: the scripted device in `fake` mode; the Chrome probe is not part of this build. */
export async function createDeviceProbe(params: URLSearchParams): Promise<DeviceProbe> {
  if (import.meta.env.MODE === 'fake') {
    const { createFakeProbeFromParams } = await import('./fakeProbe');
    return createFakeProbeFromParams(params);
  }
  throw new Error('The Chrome device probe is not part of this build. Run `npm run dev:fake` for the scripted device.');
}
