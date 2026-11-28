import type { DeviceProbe } from './types';

export * from './types';

/**
 * Adapter selection: the scripted device in `fake` mode, the Chrome probe in every other mode.
 * Each is loaded on demand, so a fake build never contains Firebase or the Chrome probe.
 */
export async function createDeviceProbe(params: URLSearchParams): Promise<DeviceProbe> {
  if (import.meta.env.MODE === 'fake') {
    const { createFakeProbeFromParams } = await import('./fakeProbe');
    return createFakeProbeFromParams(params);
  }
  const [{ getFirebase }, { createChromeProbe }] = await Promise.all([import('../firebase/app'), import('./chromeProbe')]);
  // Firebase starts on the first download or warm-up, so a missing setting surfaces there, not as a blank page.
  return createChromeProbe(() => getFirebase().ai);
}
