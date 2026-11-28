import { InferenceMode } from 'firebase/ai';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CONFIG, DEVICE_CREATE_OPTIONS } from '../config';

// Only the Firebase SDK entry points and the browser's LanguageModel global are replaced. The probe factory,
// Firebase app setup and the model services are the real modules.
const sdk = vi.hoisted(() => ({
  initializeApp: vi.fn(),
  initializeAppCheck: vi.fn(),
  getAI: vi.fn(),
  getGenerativeModel: vi.fn(),
  initializeDeviceModel: vi.fn(),
  generateContent: vi.fn(),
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
const scope = globalThis as { LanguageModel?: unknown };

const FIREBASE_ENV: Record<string, string> = {
  VITE_FIREBASE_API_KEY: 'key-1',
  VITE_FIREBASE_AUTH_DOMAIN: 'demo.firebaseapp.com',
  VITE_FIREBASE_PROJECT_ID: 'demo-project',
  VITE_FIREBASE_APP_ID: '1:123:web:abc',
  VITE_FIREBASE_MESSAGING_SENDER_ID: '123',
  VITE_FIREBASE_STORAGE_BUCKET: 'demo.appspot.com',
  VITE_RECAPTCHA_SITE_KEY: 'site-key-1',
};

/** The browser's on-device model. `status` is what the next availability read reports. */
let browserStatus = 'available';
let availability: ReturnType<typeof vi.fn>;

async function loadProbe() {
  const { createDeviceProbe } = await import('./index');
  return createDeviceProbe(new URLSearchParams());
}

beforeEach(() => {
  vi.resetModules();
  vi.clearAllMocks();
  for (const [name, value] of Object.entries(FIREBASE_ENV)) vi.stubEnv(name, value);
  browserStatus = 'available';
  availability = vi.fn(async () => browserStatus);
  scope.LanguageModel = { availability };
  sdk.initializeApp.mockReturnValue(APP_HANDLE);
  sdk.getAI.mockReturnValue(AI_HANDLE);
  sdk.getGenerativeModel.mockReturnValue({
    initializeDeviceModel: sdk.initializeDeviceModel,
    generateContent: sdk.generateContent,
  });
  sdk.initializeDeviceModel.mockResolvedValue(undefined);
  sdk.generateContent.mockResolvedValue({ response: { text: () => 'OK', inferenceSource: 'on_device' } });
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});

afterEach(() => {
  delete scope.LanguageModel;
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe('device probe outside the fake build', () => {
  it('AC-1: reads Ready from the browser, asking about the transport options, and starts no Firebase work', async () => {
    const probe = await loadProbe();
    await expect(probe.status()).resolves.toEqual({ kind: 'ready' });
    expect(availability).toHaveBeenCalledWith(DEVICE_CREATE_OPTIONS);
    expect(sdk.initializeApp).not.toHaveBeenCalled();
  });

  it('AC-2: a downloadable model reads as needs-download', async () => {
    browserStatus = 'downloadable';
    const probe = await loadProbe();
    await expect(probe.status()).resolves.toEqual({ kind: 'needs-download' });
  });

  it('AC-3: a download reports the SDK progress, then reads Ready once the browser reports the model available', async () => {
    browserStatus = 'downloadable';
    sdk.initializeDeviceModel.mockImplementation(async (onProgress: (p: number) => void) => {
      onProgress(0.25);
      onProgress(0.6);
      browserStatus = 'available';
    });
    const probe = await loadProbe();
    const progress: number[] = [];
    await expect(probe.download((p) => progress.push(p))).resolves.toEqual({ kind: 'ready' });
    expect(progress).toEqual([0.25, 0.6]);
    expect(sdk.initializeDeviceModel).toHaveBeenCalledTimes(1);
    expect(sdk.getGenerativeModel).toHaveBeenCalledWith(AI_HANDLE, {
      mode: InferenceMode.ONLY_ON_DEVICE,
      onDeviceParams: { createOptions: DEVICE_CREATE_OPTIONS },
    });
  });

  it('the warm-up makes one on-device call through the real app and resolves with its duration', async () => {
    const probe = await loadProbe();
    const ms = await probe.warmUp();
    expect(ms).toBeGreaterThanOrEqual(0);
    expect(sdk.generateContent).toHaveBeenCalledTimes(1);
    expect(sdk.generateContent).toHaveBeenCalledWith('Reply with OK.');
    expect(sdk.getGenerativeModel).toHaveBeenCalledWith(AI_HANDLE, {
      mode: InferenceMode.ONLY_ON_DEVICE,
      onDeviceParams: { createOptions: DEVICE_CREATE_OPTIONS },
    });
  });

  it('the probe and the model services use one Firebase app and one AI handle', async () => {
    browserStatus = 'downloadable';
    const { createModelServices } = await import('../models');
    const probe = await loadProbe();
    await probe.download(() => {});
    const services = await createModelServices(new URLSearchParams());
    sdk.generateContent.mockResolvedValueOnce({ response: { text: () => 'Refund', inferenceSource: 'on_device' } });
    await expect(services.client.generate({ side: 'nano', purpose: 'case', text: 'Q', timeoutMs: CONFIG.nanoTimeoutMs })).resolves.toMatchObject({
      status: 'ok',
    });
    expect(sdk.initializeApp).toHaveBeenCalledTimes(1);
    expect(sdk.getAI).toHaveBeenCalledTimes(1);
    expect(sdk.getAI).toHaveBeenCalledWith(APP_HANDLE, expect.anything());
    for (const [ai] of sdk.getGenerativeModel.mock.calls) expect(ai).toBe(AI_HANDLE);
  });

  it('a missing VITE_ setting makes a download end as unknown without throwing, and never starts the download', async () => {
    vi.stubEnv('VITE_FIREBASE_PROJECT_ID', '');
    browserStatus = 'downloadable';
    const probe = await loadProbe();
    await expect(probe.download(() => {})).resolves.toEqual({
      kind: 'unavailable',
      reason: 'unknown',
      helpUrl: CONFIG.nanoHelpUrl,
    });
    expect(sdk.initializeDeviceModel).not.toHaveBeenCalled();
    expect(sdk.initializeApp).not.toHaveBeenCalled();
    expect(String(vi.mocked(console.warn).mock.calls[0]?.[0])).toContain('VITE_FIREBASE_PROJECT_ID');
  });

  it('a missing VITE_ setting does not stop the warm-up from resolving', async () => {
    vi.stubEnv('VITE_FIREBASE_PROJECT_ID', '');
    const probe = await loadProbe();
    await expect(probe.warmUp()).resolves.toBeGreaterThanOrEqual(0);
    expect(sdk.generateContent).not.toHaveBeenCalled();
  });
});
