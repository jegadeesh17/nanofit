import { describe, expect, it } from 'vitest';
import { buildReport } from '../report/report';
import { validateSuite } from '../suite/validate';
import { DEFAULT_SAMPLE_ID, listSamples, loadSample, provenanceLabel } from './index';

describe('bundled recordings', () => {
  it('AC-5: lists at least one sample suite', () => {
    expect(listSamples().length).toBeGreaterThanOrEqual(1);
    expect(listSamples().map((s) => s.id)).toContain(DEFAULT_SAMPLE_ID);
  });

  for (const { id } of listSamples()) {
    it(`recomputed verdict equals the stored verdict: ${id}`, () => {
      const rec = loadSample(id);
      const valid = validateSuite(rec.suite);
      expect(valid.ok).toBe(true);
      if (!valid.ok) return;
      const report = buildReport({ suite: valid.suite, outputs: rec.outputs, grades: rec.grades });
      expect(report.verdict.kind).toBe(rec.verdict);
    });

    it(`every recording is either recorded on a named Chrome version or marked synthetic: ${id}`, () => {
      const rec = loadSample(id);
      expect(Boolean(rec.recordedOn) !== Boolean(rec.synthetic)).toBe(true);
    });
  }

  it('AC-41: the default sample carries the recorded Chrome version and date', () => {
    const rec = loadSample(DEFAULT_SAMPLE_ID);
    expect(rec.recordedOn).toEqual({ chromeVersion: '158', date: '2026-11-27' });
    expect(provenanceLabel(rec)).toBe('Recorded on Chrome 158 · 27 Nov 2026');
  });

  it('the recorded support-ticket run scores Nano 75 and cloud 88 over 8 cases', () => {
    const rec = loadSample(DEFAULT_SAMPLE_ID);
    const valid = validateSuite(rec.suite);
    if (!valid.ok) throw new Error('invalid sample');
    const report = buildReport({ suite: valid.suite, outputs: rec.outputs, grades: rec.grades });
    expect(report.nano?.score).toBe(75);
    expect(report.cloud?.score).toBe(88);
    expect(report.failures.map((f) => f.caseIndex)).toEqual([4, 5]);
    expect(rec.warmupMs).toBe(42311);
  });

  it('AC-41: the receipt and polite-rewrite samples are recorded on Chrome 158 on 2026-11-29, not synthetic', () => {
    for (const id of ['receipt-extract', 'polite-rewrite']) {
      const rec = loadSample(id);
      expect(rec.synthetic).toBeUndefined();
      expect(rec.recordedOn).toEqual({ chromeVersion: '158', date: '2026-11-29' });
      expect(provenanceLabel(rec)).toBe('Recorded on Chrome 158 · 29 Nov 2026');
      expect(listSamples().find((x) => x.id === id)?.synthetic).toBe(false);
    }
  });

  it('the recorded polite-rewrite run shows Nano failing every case and the cloud passing, so the verdict prefers the cloud', () => {
    const rec = loadSample('polite-rewrite');
    const valid = validateSuite(rec.suite);
    if (!valid.ok) throw new Error('invalid sample');
    const report = buildReport({ suite: valid.suite, outputs: rec.outputs, grades: rec.grades });
    expect(report.nano?.score).toBe(0);
    expect(report.cloud?.score).toBe(100);
    expect(rec.verdict).toBe('PREFER_IN_CLOUD');
  });

  it('no bundled sample is synthetic', () => {
    expect(listSamples().filter((x) => x.synthetic)).toEqual([]);
  });

  it('a recording with a synthetic block is labelled synthetic and carries its note', () => {
    const synthetic = { ...loadSample(DEFAULT_SAMPLE_ID), recordedOn: undefined, synthetic: { note: 'These answers were not produced by any model.' } };
    expect(provenanceLabel(synthetic)).toMatch(/synthetic/i);
    expect(synthetic.synthetic.note).toBe('These answers were not produced by any model.');
  });
});
