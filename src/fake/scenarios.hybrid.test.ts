import { describe, expect, it } from 'vitest';
import type { HybridMode } from '../models/types';
import { loadSample } from '../samples';
import { composePrompt } from '../suite/validate';
import {
  createFakeBackend,
  effectiveDeviceKind,
  FAKE_TIMING,
  scenarioInfo,
  type FakeHybridStep,
  type FakeHybridScript,
} from './scenarios';

const rec = loadSample('support-triage');
const CASES = rec.suite.cases.length;

function ask(hybrid: FakeHybridScript, mode: HybridMode, index: number): FakeHybridStep {
  const c = rec.suite.cases[index] as (typeof rec.suite.cases)[number];
  return hybrid({ mode, text: composePrompt(rec.suite.prompt, c.input) });
}

/** The step for every case of the sample. */
function askAll(hybrid: FakeHybridScript, mode: HybridMode): FakeHybridStep[] {
  return Array.from({ length: CASES }, (_, i) => ask(hybrid, mode, i));
}

function textStep(step: FakeHybridStep): Extract<FakeHybridStep, { text: string }> {
  if (!('text' in step)) throw new Error(`Expected a text step, got ${JSON.stringify(step)}`);
  return step;
}

const sourcesOf = (steps: FakeHybridStep[]) => steps.map((s) => ('source' in s ? s.source : 'no-source'));

describe('hybrid replay delay', () => {
  it('a recorded answer slower than the hybrid timeout is capped so it still settles inside it', () => {
    const { hybrid } = createFakeBackend('mixed');
    const slowest = Math.max(...rec.outputs.cloud.map((o) => o.latencyMs ?? 0));
    expect(Math.round(slowest * FAKE_TIMING.timeScale)).toBeGreaterThan(FAKE_TIMING.nanoTimeoutMs);
    for (const mode of ['prefer_on_device', 'prefer_in_cloud'] as const) {
      for (const step of askAll(hybrid, mode).map(textStep)) {
        expect(step.delayMs).toBeLessThan(FAKE_TIMING.nanoTimeoutMs);
      }
    }
  });
});

describe('default hybrid source rule (ADR-0014)', () => {
  it('mixed: prefer_on_device answers on_device with the recorded Nano text and the scaled recorded latency', () => {
    const { hybrid } = createFakeBackend('mixed');
    const steps = askAll(hybrid, 'prefer_on_device').map(textStep);
    expect(steps.map((s) => s.source)).toEqual(Array(CASES).fill('on_device'));
    steps.forEach((s, i) => {
      const recorded = rec.outputs.nano[i];
      expect(s.text).toBe(recorded?.text);
      expect(s.delayMs).toBe(Math.max(FAKE_TIMING.minDelayMs, Math.round((recorded?.latencyMs ?? 0) * FAKE_TIMING.timeScale)));
    });
  });

  it('mixed: prefer_in_cloud answers in_cloud with the recorded cloud text', () => {
    const { hybrid } = createFakeBackend('mixed');
    const steps = askAll(hybrid, 'prefer_in_cloud').map(textStep);
    expect(steps.map((s) => s.source)).toEqual(Array(CASES).fill('in_cloud'));
    steps.forEach((s, i) => expect(s.text).toBe(rec.outputs.cloud[i]?.text));
  });

  it('nano-unavailable: every prefer_on_device case is answered in the cloud (the cloud fallback of J10 step 6)', () => {
    const info = scenarioInfo('nano-unavailable');
    const { hybrid } = createFakeBackend('nano-unavailable', { device: info.device, online: info.online });
    expect(sourcesOf(askAll(hybrid, 'prefer_on_device'))).toEqual(Array(CASES).fill('in_cloud'));
  });

  it('the device kind passed in overrides the scenario: a downloadable device answers in the cloud under prefer_on_device', () => {
    const { hybrid } = createFakeBackend('mixed', { device: 'downloadable' });
    expect(sourcesOf(askAll(hybrid, 'prefer_on_device'))).toEqual(Array(CASES).fill('in_cloud'));
  });

  describe('offline (AC-80, AC-81)', () => {
    const info = scenarioInfo('offline');

    it('AC-80: prefer_on_device with Nano ready is answered on the device', () => {
      const { hybrid } = createFakeBackend('offline', { device: info.device, online: info.online });
      expect(info.online).toBe(false);
      expect(sourcesOf(askAll(hybrid, 'prefer_on_device'))).toEqual(Array(CASES).fill('on_device'));
    });

    it('AC-81: prefer_in_cloud with Nano ready falls back to the device', () => {
      const { hybrid } = createFakeBackend('offline', { device: info.device, online: info.online });
      expect(sourcesOf(askAll(hybrid, 'prefer_in_cloud'))).toEqual(Array(CASES).fill('on_device'));
    });

    it('AC-81: prefer_in_cloud with Nano not ready fails with an offline error', () => {
      const { hybrid } = createFakeBackend('offline', { device: 'unavailable', online: false });
      const steps = askAll(hybrid, 'prefer_in_cloud');
      for (const step of steps) expect(step).toMatchObject({ error: 'offline' });
    });
  });

  it('an unknown request text is an error step, not a guess', () => {
    const { hybrid } = createFakeBackend('mixed');
    expect(hybrid({ mode: 'prefer_on_device', text: 'not a case in any sample' })).toMatchObject({ error: 'other' });
  });
});

describe('hybrid scenarios', () => {
  it('hybrid-fallback: cases at index 2 and 5 report the other source and carry its recorded text; the rest keep the default', () => {
    const { hybrid } = createFakeBackend('hybrid-fallback');
    const onDevice = askAll(hybrid, 'prefer_on_device').map(textStep);
    onDevice.forEach((s, i) => {
      const flipped = i % 3 === 2;
      expect(s.source).toBe(flipped ? 'in_cloud' : 'on_device');
      expect(s.text).toBe((flipped ? rec.outputs.cloud : rec.outputs.nano)[i]?.text);
    });
    const inCloud = askAll(hybrid, 'prefer_in_cloud').map(textStep);
    inCloud.forEach((s, i) => {
      const flipped = i % 3 === 2;
      expect(s.source).toBe(flipped ? 'on_device' : 'in_cloud');
      expect(s.text).toBe((flipped ? rec.outputs.nano : rec.outputs.cloud)[i]?.text);
    });
  });

  it('hybrid-unknown: only case 2 (index 1) reports a null source, and keeps its answer', () => {
    const { hybrid } = createFakeBackend('hybrid-unknown');
    const steps = askAll(hybrid, 'prefer_on_device').map(textStep);
    expect(steps.map((s) => s.source)).toEqual(steps.map((_, i) => (i === 1 ? null : 'on_device')));
    expect(steps[1]?.text).toBe(rec.outputs.nano[1]?.text);
  });

  it('hybrid-quota: case 3 (index 2) answers 429, the other cases answer normally', () => {
    const { hybrid } = createFakeBackend('hybrid-quota');
    const steps = askAll(hybrid, 'prefer_in_cloud');
    steps.forEach((s, i) => {
      if (i === 2) expect(s).toMatchObject({ error: 'quota' });
      else expect(textStep(s).source).toBe('in_cloud');
    });
  });

  it('hybrid-timeout: case 2 (index 1) is a lingering hang, the other cases answer normally', () => {
    const { hybrid } = createFakeBackend('hybrid-timeout');
    const steps = askAll(hybrid, 'prefer_on_device');
    steps.forEach((s, i) => {
      if (i === 1) expect(s).toEqual({ hang: true, lingerMs: FAKE_TIMING.hangLingerMs });
      else expect(textStep(s).source).toBe('on_device');
    });
  });

  it('hybrid-invalid: case 2 (index 1) returns text that is not JSON and keeps its source; it opens receipt-extract', () => {
    const { hybrid } = createFakeBackend('hybrid-invalid');
    const steps = askAll(hybrid, 'prefer_on_device').map(textStep);
    steps.forEach((s, i) => {
      if (i === 1) {
        expect(() => JSON.parse(s.text)).toThrow();
        expect(s.source).toBe('on_device');
      } else {
        expect(s.text).toBe(rec.outputs.nano[i]?.text);
      }
    });
    expect(scenarioInfo('hybrid-invalid').defaultSample).toBe('receipt-extract');
  });

  it('there are exactly five hybrid scenarios, and an unknown name still falls back to mixed', () => {
    const hybridNames = ['hybrid-fallback', 'hybrid-unknown', 'hybrid-quota', 'hybrid-timeout', 'hybrid-invalid'];
    for (const name of hybridNames) expect(scenarioInfo(name).name).toBe(name);
    expect(scenarioInfo('hybrid-nonsense').name).toBe('mixed');
    expect(scenarioInfo(null).name).toBe('mixed');
  });

  it('the plain scripted answers do not change in a hybrid scenario', () => {
    const plain = createFakeBackend('mixed').script;
    const inHybrid = createFakeBackend('hybrid-quota').script;
    const c = rec.suite.cases[2] as (typeof rec.suite.cases)[number];
    const req = { side: 'cloud', text: composePrompt(rec.suite.prompt, c.input) } as const;
    expect(inHybrid(req)).toEqual(plain(req));
  });
});

describe('effectiveDeviceKind', () => {
  it('uses the device parameter, else the scenario device, and ignores an invalid value', () => {
    expect(effectiveDeviceKind(new URLSearchParams({ scenario: 'mixed', device: 'downloadable' }))).toBe('downloadable');
    expect(effectiveDeviceKind(new URLSearchParams({ scenario: 'nano-unavailable' }))).toBe('unavailable');
    expect(effectiveDeviceKind(new URLSearchParams({ scenario: 'mixed', device: 'bogus' }))).toBe('ready');
  });
});
