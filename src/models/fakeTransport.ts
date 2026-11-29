import {
  createFakeBackend,
  effectiveDeviceKind,
  FAKE_TIMING,
  scenarioInfo,
  type FakeHybridScript,
  type FakeHybridStep,
  type FakeStep,
  type FakeScript,
} from '../fake/scenarios';
import type { Suite } from '../suite/types';
import { TransportError, type HybridTransportResult, type ModelConfig, type ModelTransport } from './types';

/**
 * Present on every fake transport as a property, so the minifier cannot drop it.
 * scripts/check-dist.mjs fails the production build if this string appears in dist/.
 */
export const FAKE_TRANSPORT_MARKER = '__NANOFIT_FAKE__' as const;

export type FakeTransport = ModelTransport & { readonly [FAKE_TRANSPORT_MARKER]: true };

type PlayableStep = FakeStep | FakeHybridStep;

/** Waits out a step with setTimeout, so fake timers control it; a hang ignores abort and settles after lingerMs. */
function play<T>(
  step: PlayableStep,
  signal: AbortSignal,
  answer: (text: string) => T,
): Promise<T> {
  return new Promise((resolve, reject) => {
    if ('hang' in step) {
      // Ignores abort on purpose: it settles only after lingerMs, like a Nano call that keeps running.
      setTimeout(() => reject(new TransportError('other', 'The abandoned call finished')), step.lingerMs);
      return;
    }
    if (signal.aborted) {
      reject(new TransportError('other', 'Aborted'));
      return;
    }
    const onAbort = () => {
      clearTimeout(timer);
      reject(new TransportError('other', 'Aborted'));
    };
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', onAbort);
      if ('error' in step) reject(new TransportError(step.error, step.message ?? step.error));
      else resolve(answer(step.text));
    }, step.delayMs);
    signal.addEventListener('abort', onAbort, { once: true });
  });
}

/**
 * Plays a script: per request a text, a delay, an error, or a hang. Delays use setTimeout, so fake timers control them.
 * `hybrid` scripts callHybrid; without one, callHybrid rejects with a TransportError.
 */
export function createFakeTransport(script: FakeScript, hybrid?: FakeHybridScript): FakeTransport {
  return {
    [FAKE_TRANSPORT_MARKER]: true,
    call(req, signal) {
      const step = script(req);
      return play(step, signal, (text) => ({ text, source: req.side === 'nano' ? 'on_device' : 'in_cloud' }));
    },
    callHybrid(req, signal) {
      if (!hybrid) return Promise.reject(new TransportError('other', 'The scripted model has no hybrid answers'));
      const step = hybrid(req);
      // The source is part of the step, so it is read here, not in the shared player.
      const source = 'source' in step ? step.source : null;
      return play(step, signal, (text): HybridTransportResult => ({ text, source }));
    },
  };
}

export interface FakeModelServices {
  transport: ModelTransport;
  config: ModelConfig;
  prepare(suite: Suite): void;
  defaultSample?: string;
}

/** The scripted model for the clickable prototype, chosen by the `scenario` URL parameter. */
export function createFakeModelServices(params: URLSearchParams): FakeModelServices {
  const info = scenarioInfo(params.get('scenario'));
  const online = info.online;
  const backend = createFakeBackend(info.name, { device: effectiveDeviceKind(params), online });
  return {
    transport: createFakeTransport(backend.script, backend.hybrid),
    prepare: backend.prepare,
    defaultSample: info.defaultSample,
    config: {
      nanoTimeoutMs: FAKE_TIMING.nanoTimeoutMs,
      cloudTimeoutMs: FAKE_TIMING.cloudTimeoutMs,
      cloudPerMinute: 1000,
      isOnline: () => online,
      now: () => performance.now(),
    },
  };
}
