import type { AI } from 'firebase/ai';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CONFIG, DEVICE_CREATE_OPTIONS } from '../config';
import { createChromeProbe } from './chromeProbe';
import { createDeviceProbe } from './index';

const sdk = vi.hoisted(() => ({
  getGenerativeModel: vi.fn(),
  initializeDeviceModel: vi.fn(),
  generateContent: vi.fn(),
  getFirebase: vi.fn(),
}));

vi.mock('firebase/ai', async (importOriginal) => ({
  ...(await importOriginal<typeof import('firebase/ai')>()),
  getGenerativeModel: sdk.getGenerativeModel,
}));
vi.mock('../firebase/app', () => ({ getFirebase: sdk.getFirebase }));

const AI_HANDLE = { kind: 'ai' } as unknown as AI;
const scope = globalThis as { LanguageModel?: unknown };

function stubAvailability(result: unknown) {
  const availability = vi.fn(async () => result);
  scope.LanguageModel = { availability };
  return availability;
}

beforeEach(() => {
  sdk.getGenerativeModel.mockReset().mockReturnValue({
    initializeDeviceModel: sdk.initializeDeviceModel,
    generateContent: sdk.generateContent,
  });
  sdk.initializeDeviceModel.mockReset().mockResolvedValue(undefined);
  sdk.generateContent.mockReset().mockResolvedValue({ response: { text: () => 'OK' } });
  sdk.getFirebase.mockReset().mockReturnValue({ ai: AI_HANDLE });
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});

afterEach(() => {
  delete scope.LanguageModel;
  vi.restoreAllMocks();
});

describe('chromeProbe status', () => {
  it('AC-4: reports no-api with the help link when the browser has no LanguageModel', async () => {
    delete scope.LanguageModel;
    expect(await createChromeProbe(AI_HANDLE).status()).toEqual({
      kind: 'unavailable',
      reason: 'no-api',
      helpUrl: CONFIG.nanoHelpUrl,
    });
  });

  it.each([
    ['available', { kind: 'ready' }],
    ['downloadable', { kind: 'needs-download' }],
    ['downloading', { kind: 'downloading', progress: 0 }],
    ['unavailable', { kind: 'unavailable', reason: 'unsupported-device', helpUrl: CONFIG.nanoHelpUrl }],
  ])('AC-1, AC-2: maps availability %s to its device status', async (value, expected) => {
    stubAvailability(value);
    expect(await createChromeProbe(AI_HANDLE).status()).toEqual(expected);
  });

  it('asks about the same options the transport creates its session with', async () => {
    const availability = stubAvailability('available');
    await createChromeProbe(AI_HANDLE).status();
    expect(availability).toHaveBeenCalledWith(DEVICE_CREATE_OPTIONS);
  });

  it('maps an unrecognised availability value to unknown', async () => {
    stubAvailability('mystery');
    expect(await createChromeProbe(AI_HANDLE).status()).toMatchObject({ kind: 'unavailable', reason: 'unknown' });
  });

  it('maps a non-string availability result to unknown', async () => {
    stubAvailability(undefined);
    expect(await createChromeProbe(AI_HANDLE).status()).toMatchObject({ kind: 'unavailable', reason: 'unknown' });
  });

  it('maps a throwing availability call to unknown', async () => {
    scope.LanguageModel = {
      availability: vi.fn(async () => {
        throw new Error('boom');
      }),
    };
    expect(await createChromeProbe(AI_HANDLE).status()).toMatchObject({
      kind: 'unavailable',
      reason: 'unknown',
      helpUrl: CONFIG.nanoHelpUrl,
    });
  });

  it('ignores a LanguageModel global that has no availability function', async () => {
    scope.LanguageModel = {};
    expect(await createChromeProbe(AI_HANDLE).status()).toMatchObject({ kind: 'unavailable', reason: 'no-api' });
  });

  it('does not start Firebase when only reading the status', async () => {
    stubAvailability('available');
    await createChromeProbe(sdk.getFirebase).status();
    expect(sdk.getFirebase).not.toHaveBeenCalled();
  });
});

describe('chromeProbe download', () => {
  it('AC-3: forwards progress to the caller and returns ready once availability reports available', async () => {
    const availability = vi.fn().mockResolvedValueOnce('downloadable').mockResolvedValue('available');
    scope.LanguageModel = { availability };
    sdk.initializeDeviceModel.mockImplementation(async (onProgress: (p: number) => void) => {
      onProgress(0.25);
      onProgress(1);
    });
    const onProgress = vi.fn();

    const probe = createChromeProbe(AI_HANDLE);
    expect(await probe.status()).toEqual({ kind: 'needs-download' });
    expect(await probe.download(onProgress)).toEqual({ kind: 'ready' });

    expect(onProgress.mock.calls).toEqual([[0.25], [1]]);
    expect(availability).toHaveBeenLastCalledWith(DEVICE_CREATE_OPTIONS);
  });

  it('builds an on-device-only model with the transport options', async () => {
    stubAvailability('available');
    await createChromeProbe(AI_HANDLE).download(() => {});
    expect(sdk.getGenerativeModel).toHaveBeenCalledWith(AI_HANDLE, {
      mode: 'only_on_device',
      onDeviceParams: { createOptions: DEVICE_CREATE_OPTIONS },
    });
  });

  it('reports unknown when the download throws and the model is still not usable', async () => {
    stubAvailability('downloadable');
    sdk.initializeDeviceModel.mockRejectedValue(new Error('needs a user gesture'));
    expect(await createChromeProbe(AI_HANDLE).download(() => {})).toMatchObject({ kind: 'unavailable', reason: 'unknown' });
  });

  it('returns ready when the download throws but the model turns out to be available', async () => {
    stubAvailability('available');
    sdk.initializeDeviceModel.mockRejectedValue(new Error('late error'));
    expect(await createChromeProbe(AI_HANDLE).download(() => {})).toEqual({ kind: 'ready' });
  });

  it('keeps the browser reason when the download ends with the device unsupported', async () => {
    stubAvailability('unavailable');
    sdk.initializeDeviceModel.mockRejectedValue(new Error('not enabled'));
    expect(await createChromeProbe(AI_HANDLE).download(() => {})).toMatchObject({
      kind: 'unavailable',
      reason: 'unsupported-device',
    });
  });

  it('reports unknown, without throwing, when Firebase cannot start', async () => {
    stubAvailability('downloadable');
    const probe = createChromeProbe(() => {
      throw new Error('Firebase is not configured');
    });
    expect(await probe.download(() => {})).toMatchObject({ kind: 'unavailable', reason: 'unknown' });
  });
});

describe('chromeProbe warmUp', () => {
  it('makes one on-device call and resolves with how long it took', async () => {
    const times = [1_000, 41_000];
    vi.spyOn(performance, 'now').mockImplementation(() => times.shift() ?? 0);
    const ms = await createChromeProbe(AI_HANDLE).warmUp();
    expect(ms).toBe(40_000);
    expect(sdk.generateContent).toHaveBeenCalledTimes(1);
    expect(sdk.generateContent).toHaveBeenCalledWith('Reply with OK.');
  });

  it('still resolves with the elapsed time when the call fails', async () => {
    const times = [10, 25];
    vi.spyOn(performance, 'now').mockImplementation(() => times.shift() ?? 0);
    sdk.generateContent.mockRejectedValue(new Error('no model'));
    await expect(createChromeProbe(AI_HANDLE).warmUp()).resolves.toBe(15);
  });

  it('still resolves when Firebase cannot start', async () => {
    const probe = createChromeProbe(() => {
      throw new Error('Firebase is not configured');
    });
    await expect(probe.warmUp()).resolves.toBeGreaterThanOrEqual(0);
    expect(sdk.generateContent).not.toHaveBeenCalled();
  });
});

describe('createDeviceProbe outside the fake build', () => {
  it('selects the Chrome probe, which reads availability and leaves Firebase unstarted', async () => {
    delete scope.LanguageModel;
    const probe = await createDeviceProbe(new URLSearchParams('device=ready'));
    expect(await probe.status()).toMatchObject({ kind: 'unavailable', reason: 'no-api' });
    expect(sdk.getFirebase).not.toHaveBeenCalled();
  });

  it('starts Firebase only for the download', async () => {
    stubAvailability('downloadable');
    const probe = await createDeviceProbe(new URLSearchParams());
    await probe.download(() => {});
    expect(sdk.getFirebase).toHaveBeenCalledTimes(1);
  });
});
