import { FAKE_TIMING, scenarioInfo, type FakeDeviceKind } from '../fake/scenarios';
import { CONFIG } from '../config';
import type { DeviceProbe, DeviceStatus } from './types';

function fromKind(kind: FakeDeviceKind): DeviceStatus {
  switch (kind) {
    case 'ready':
      return { kind: 'ready' };
    case 'downloadable':
      return { kind: 'needs-download' };
    case 'no-api':
      return { kind: 'unavailable', reason: 'no-api', helpUrl: CONFIG.nanoHelpUrl };
    case 'unavailable':
      return { kind: 'unavailable', reason: 'unsupported-device', helpUrl: CONFIG.nanoHelpUrl };
  }
}

const KINDS: FakeDeviceKind[] = ['ready', 'downloadable', 'unavailable', 'no-api'];

export function createFakeProbe(initial: FakeDeviceKind, opts?: { stepMs?: number; warmUpMs?: number }): DeviceProbe {
  let current: DeviceStatus = fromKind(initial);
  const stepMs = opts?.stepMs ?? FAKE_TIMING.downloadStepMs;
  const warmUpMs = opts?.warmUpMs ?? FAKE_TIMING.warmUpMs;
  const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
  return {
    async status() {
      return current;
    },
    async download(onProgress) {
      for (const p of [0.12, 0.31, 0.58, 0.83, 1]) {
        current = { kind: 'downloading', progress: p };
        onProgress(p);
        await wait(stepMs);
      }
      current = { kind: 'ready' };
      return current;
    },
    async warmUp() {
      await wait(warmUpMs);
      return warmUpMs;
    },
  };
}

/** The scripted device for the clickable prototype: `device` URL parameter, else the scenario's default. */
export function createFakeProbeFromParams(params: URLSearchParams): DeviceProbe {
  const asked = params.get('device');
  const kind = KINDS.find((k) => k === asked) ?? scenarioInfo(params.get('scenario')).device;
  return createFakeProbe(kind);
}
