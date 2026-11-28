import { getGenerativeModel, InferenceMode } from 'firebase/ai';
import type { AI, GenerativeModel } from 'firebase/ai';
import { CONFIG, DEVICE_CREATE_OPTIONS } from '../config';
import type { DeviceProbe, DeviceStatus } from './types';

/** The part of Chrome's Prompt API this probe calls. Chrome exposes it as the global `LanguageModel`. */
interface LanguageModelApi {
  availability(options?: typeof DEVICE_CREATE_OPTIONS): Promise<string>;
}

const WARM_UP_PROMPT = 'Reply with OK.';

function languageModel(): LanguageModelApi | undefined {
  const api = (globalThis as { LanguageModel?: LanguageModelApi }).LanguageModel;
  return api && typeof api.availability === 'function' ? api : undefined;
}

function unavailable(reason: 'no-api' | 'unsupported-device' | 'unknown'): DeviceStatus {
  return { kind: 'unavailable', reason, helpUrl: CONFIG.nanoHelpUrl };
}

function errorText(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

/**
 * Nano in Chrome, through the Prompt API and the Firebase AI SDK. `ai` may be a getter, so
 * Firebase starts only when a download or the warm-up needs it; reading the status never does.
 */
export function createChromeProbe(ai: AI | (() => AI)): DeviceProbe {
  let model: GenerativeModel | undefined;
  function nanoModel(): GenerativeModel {
    // Same parameters as the transport's on-device model, so availability and the download match what runs use.
    model ??= getGenerativeModel(typeof ai === 'function' ? ai() : ai, {
      mode: InferenceMode.ONLY_ON_DEVICE,
      onDeviceParams: { createOptions: DEVICE_CREATE_OPTIONS },
    });
    return model;
  }

  async function status(): Promise<DeviceStatus> {
    const api = languageModel();
    if (!api) return unavailable('no-api');
    try {
      switch (await api.availability(DEVICE_CREATE_OPTIONS)) {
        case 'available':
          return { kind: 'ready' };
        case 'downloadable':
          return { kind: 'needs-download' };
        case 'downloading':
          return { kind: 'downloading', progress: 0 };
        case 'unavailable':
          return unavailable('unsupported-device');
        default:
          return unavailable('unknown');
      }
    } catch (err) {
      console.warn(`Reading the on-device model availability failed: ${errorText(err)}`);
      return unavailable('unknown');
    }
  }

  return {
    status,

    async download(onProgress) {
      let failed = false;
      try {
        await nanoModel().initializeDeviceModel(onProgress);
      } catch (err) {
        failed = true;
        console.warn(`Downloading the on-device model failed: ${errorText(err)}`);
      }
      const next = await status();
      // A failed download that left the model neither ready nor ruled out is reported as unusable, not as "download again".
      if (failed && next.kind !== 'ready' && next.kind !== 'unavailable') return unavailable('unknown');
      return next;
    },

    async warmUp() {
      const start = performance.now();
      try {
        await nanoModel().generateContent(WARM_UP_PROMPT);
      } catch (err) {
        // The first timed Nano call reports a model that cannot answer; the warm-up only absorbs the cold start.
        console.warn(`The on-device warm-up call failed: ${errorText(err)}`);
      }
      return performance.now() - start;
    },
  };
}
