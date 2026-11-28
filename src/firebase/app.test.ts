import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const initializeApp = vi.fn((options: unknown) => ({ kind: 'app', options }));
const initializeAppCheck = vi.fn();
const getAI = vi.fn((app: unknown, options: unknown) => ({ kind: 'ai', app, options }));

class FakeReCaptchaEnterpriseProvider {
  constructor(public siteKey: string) {}
}
class FakeGoogleAIBackend {}

vi.mock('firebase/app', () => ({ initializeApp }));
vi.mock('firebase/app-check', () => ({ initializeAppCheck, ReCaptchaEnterpriseProvider: FakeReCaptchaEnterpriseProvider }));
vi.mock('firebase/ai', () => ({ getAI, GoogleAIBackend: FakeGoogleAIBackend }));

const CONFIG_ENV: Record<string, string> = {
  VITE_FIREBASE_API_KEY: 'key-1',
  VITE_FIREBASE_AUTH_DOMAIN: 'demo.firebaseapp.com',
  VITE_FIREBASE_PROJECT_ID: 'demo-project',
  VITE_FIREBASE_APP_ID: '1:123:web:abc',
  VITE_FIREBASE_MESSAGING_SENDER_ID: '123',
  VITE_FIREBASE_STORAGE_BUCKET: 'demo.appspot.com',
  VITE_RECAPTCHA_SITE_KEY: 'site-key-1',
};

function stubAll(overrides: Record<string, string> = {}) {
  for (const [name, value] of Object.entries({ ...CONFIG_ENV, ...overrides })) vi.stubEnv(name, value);
}

async function load() {
  return import('./app');
}

type DebugGlobal = { FIREBASE_APPCHECK_DEBUG_TOKEN?: unknown };
const debugGlobal = () => globalThis as unknown as DebugGlobal;

beforeEach(() => {
  vi.resetModules();
  vi.clearAllMocks();
  vi.stubEnv('VITE_APPCHECK_DEBUG_TOKEN', '');
  delete debugGlobal().FIREBASE_APPCHECK_DEBUG_TOKEN;
});

afterEach(() => {
  vi.unstubAllEnvs();
  delete debugGlobal().FIREBASE_APPCHECK_DEBUG_TOKEN;
});

describe('getFirebase', () => {
  it('creates the app once across repeated calls and returns the same object', async () => {
    stubAll();
    const { getFirebase } = await load();
    const first = getFirebase();
    const second = getFirebase();
    expect(initializeApp).toHaveBeenCalledTimes(1);
    expect(initializeAppCheck).toHaveBeenCalledTimes(1);
    expect(getAI).toHaveBeenCalledTimes(1);
    expect(second).toBe(first);
  });

  it('does nothing at import time', async () => {
    stubAll();
    await load();
    expect(initializeApp).not.toHaveBeenCalled();
  });

  it('passes the six Firebase variables to initializeApp', async () => {
    stubAll();
    const { getFirebase } = await load();
    getFirebase();
    expect(initializeApp).toHaveBeenCalledWith({
      apiKey: 'key-1',
      authDomain: 'demo.firebaseapp.com',
      projectId: 'demo-project',
      appId: '1:123:web:abc',
      messagingSenderId: '123',
      storageBucket: 'demo.appspot.com',
    });
  });

  it('gives initializeAppCheck a reCAPTCHA Enterprise provider with the site key and auto refresh', async () => {
    stubAll();
    const { getFirebase } = await load();
    const { app } = getFirebase();
    expect(initializeAppCheck).toHaveBeenCalledTimes(1);
    const [calledApp, options] = initializeAppCheck.mock.calls[0] as unknown as [
      unknown,
      { provider: FakeReCaptchaEnterpriseProvider; isTokenAutoRefreshEnabled: boolean },
    ];
    expect(calledApp).toBe(app);
    expect(options.provider).toBeInstanceOf(FakeReCaptchaEnterpriseProvider);
    expect(options.provider.siteKey).toBe('site-key-1');
    expect(options.isTokenAutoRefreshEnabled).toBe(true);
  });

  it('initialises App Check before creating the AI service', async () => {
    stubAll();
    const { getFirebase } = await load();
    getFirebase();
    const checkOrder = initializeAppCheck.mock.invocationCallOrder[0] ?? Infinity;
    const aiOrder = getAI.mock.invocationCallOrder[0] ?? -1;
    expect(checkOrder).toBeLessThan(aiOrder);
  });

  it('creates the AI service on the Gemini Developer API backend', async () => {
    stubAll();
    const { getFirebase } = await load();
    const { app, ai } = getFirebase();
    expect(getAI).toHaveBeenCalledTimes(1);
    const [calledApp, options] = getAI.mock.calls[0] as unknown as [unknown, { backend: unknown }];
    expect(calledApp).toBe(app);
    expect(options.backend).toBeInstanceOf(FakeGoogleAIBackend);
    expect(ai).toEqual(expect.objectContaining({ kind: 'ai' }));
  });
});

describe('getFirebase configuration errors', () => {
  it('throws a typed error naming a missing VITE_FIREBASE_PROJECT_ID', async () => {
    stubAll({ VITE_FIREBASE_PROJECT_ID: '' });
    const { getFirebase, FirebaseConfigError } = await load();
    let caught: unknown;
    try {
      getFirebase();
    } catch (e) {
      caught = e;
    }
    expect(caught).toBeInstanceOf(FirebaseConfigError);
    expect(caught).toBeInstanceOf(Error);
    expect((caught as Error).message).toContain('VITE_FIREBASE_PROJECT_ID');
    expect((caught as InstanceType<typeof FirebaseConfigError>).variable).toBe('VITE_FIREBASE_PROJECT_ID');
    expect(initializeApp).not.toHaveBeenCalled();
  });

  it.each(Object.keys(CONFIG_ENV))('throws naming %s when it is blank', async (name) => {
    stubAll({ [name]: '   ' });
    const { getFirebase } = await load();
    expect(() => getFirebase()).toThrow(name);
    expect(initializeApp).not.toHaveBeenCalled();
  });

  it('does not memoise a failure, so a later call with complete config succeeds', async () => {
    stubAll({ VITE_RECAPTCHA_SITE_KEY: '' });
    const { getFirebase } = await load();
    expect(() => getFirebase()).toThrow('VITE_RECAPTCHA_SITE_KEY');
    vi.stubEnv('VITE_RECAPTCHA_SITE_KEY', 'site-key-2');
    expect(() => getFirebase()).not.toThrow();
  });
});

describe('App Check debug token', () => {
  it('is assigned to the global before initializeAppCheck in a development build', async () => {
    stubAll();
    vi.stubEnv('DEV', true);
    vi.stubEnv('VITE_APPCHECK_DEBUG_TOKEN', 'debug-token-1');
    let seenAtInit: unknown;
    initializeAppCheck.mockImplementationOnce(() => {
      seenAtInit = debugGlobal().FIREBASE_APPCHECK_DEBUG_TOKEN;
    });
    const { getFirebase } = await load();
    getFirebase();
    expect(seenAtInit).toBe('debug-token-1');
  });

  it('is not assigned in a development build when no token is configured', async () => {
    stubAll();
    vi.stubEnv('DEV', true);
    const { getFirebase } = await load();
    getFirebase();
    expect(debugGlobal().FIREBASE_APPCHECK_DEBUG_TOKEN).toBeUndefined();
  });

  // Runtime guard only. That the token is absent from the compiled bundle is checked by app.build.slow.test.ts.
  it('is not assigned when DEV is false, even when a token is configured', async () => {
    stubAll();
    vi.stubEnv('DEV', false);
    vi.stubEnv('VITE_APPCHECK_DEBUG_TOKEN', 'debug-token-1');
    const { getFirebase } = await load();
    getFirebase();
    expect(debugGlobal().FIREBASE_APPCHECK_DEBUG_TOKEN).toBeUndefined();
    expect(initializeAppCheck).toHaveBeenCalledTimes(1);
  });
});
