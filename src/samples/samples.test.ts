import { describe, expect, it } from 'vitest';
import { buildReport } from '../report/report';
import type { Suite } from '../suite/types';
import { validateSuite } from '../suite/validate';
import { CATALOG } from './catalog';
import { DEFAULT_SAMPLE_ID, hasSample, listSamples, loadSample, provenanceLabel } from './index';
import arithmeticSuite from './suites/arithmetic-word-problems.json';
import contactSuite from './suites/contact-to-json.json';
import intentSuite from './suites/intent-routing.json';
import summarySuite from './suites/one-sentence-summary.json';
import piiSuite from './suites/pii-redaction.json';
import sentimentSuite from './suites/sentiment.json';
import reasoningSuite from './suites/two-step-reasoning.json';

const CATALOG_IDS = [
  'support-triage',
  'receipt-extract',
  'polite-rewrite',
  'sentiment',
  'intent-routing',
  'contact-to-json',
  'one-sentence-summary',
  'pii-redaction',
  'arithmetic-word-problems',
  'two-step-reasoning',
];

// The suite files each new recording was made from (read here only; never bundled into the app).
const SUITE_FILES: Record<string, Suite> = {
  sentiment: sentimentSuite,
  'intent-routing': intentSuite,
  'contact-to-json': contactSuite,
  'one-sentence-summary': summarySuite,
  'pii-redaction': piiSuite,
  'arithmetic-word-problems': arithmeticSuite,
  'two-step-reasoning': reasoningSuite,
};

// Cases per sample: the first three keep the counts they were recorded with; the seven new ones have 8.
const CASE_COUNTS: Record<string, number> = {
  'support-triage': 8,
  'receipt-extract': 5,
  'polite-rewrite': 4,
  ...Object.fromEntries(Object.keys(SUITE_FILES).map((id) => [id, 8])),
};

const RESERVED_EMAIL_DOMAINS = ['example.com', 'example.org', 'example.net'];
const EMAIL = /[A-Za-z0-9._%+-]+@([A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*)/g;
const PHONE_LIKE = /(?:\+\d{1,3}[\s.-]?)?(?:\(?\d{3}\)?[\s.-]?)?\d{3}[\s.-]\d{4}\b|\+\d[\d\s]{8,}\d/g;
const FICTION_PHONE = /^(?:(?:\+1[\s.-]?)?(?:\(?\d{3}\)?[\s.-]?)?555[\s.-]?01\d\d|\+44\s?7700\s?900\d{3})$/;

/** Every email and phone-like number in the text that is not in a range reserved for fiction. */
function realLookingContacts(text: string): string[] {
  const bad: string[] = [];
  for (const m of text.matchAll(EMAIL)) {
    if (!RESERVED_EMAIL_DOMAINS.includes((m[1] ?? '').toLowerCase())) bad.push(m[0]);
  }
  for (const m of text.matchAll(PHONE_LIKE)) {
    if (!FICTION_PHONE.test(m[0].trim())) bad.push(m[0]);
  }
  return bad;
}

describe('bundled recordings', () => {
  it('lists the samples in catalog order with each task type and the recording verdict', () => {
    const listed = listSamples();
    expect(listed.map((s) => s.id)).toEqual(CATALOG.map((c) => c.id));
    expect(listed.map((s) => s.taskType)).toEqual(CATALOG.map((c) => c.taskType));
    for (const s of listed) {
      expect(s.taskType.trim()).not.toBe('');
      expect(s.verdict).toBe(loadSample(s.id).verdict);
    }
  });

  it('AC-84: the catalog has exactly the ten samples in display order, each with a recording and its case count', () => {
    expect(CATALOG.map((c) => c.id)).toEqual(CATALOG_IDS);
    expect(listSamples().map((s) => s.id)).toEqual(CATALOG_IDS);
    for (const id of CATALOG_IDS) {
      expect(hasSample(id)).toBe(true);
      expect(loadSample(id).suite.cases).toHaveLength(CASE_COUNTS[id] as number);
    }
  });

  it('loading a sample outside the catalog still fails', () => {
    expect(() => loadSample('not-a-sample')).toThrow(/Unknown sample suite/);
    expect(hasSample('not-a-sample')).toBe(false);
  });

  it('AC-94: the recorded verdicts include at least one on-device, one borderline and one in-cloud', () => {
    const tally = Object.fromEntries(listSamples().map((s) => [s.id, s.verdict]));
    const kinds = new Set(Object.values(tally));
    expect(kinds.has('PREFER_ON_DEVICE'), JSON.stringify(tally)).toBe(true);
    expect(kinds.has('BORDERLINE'), JSON.stringify(tally)).toBe(true);
    expect(kinds.has('PREFER_IN_CLOUD'), JSON.stringify(tally)).toBe(true);
  });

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

    it(`AC-86: stored scores equal passed cases over the case count, and the stored verdict follows from them: ${id}`, () => {
      const rec = loadSample(id);
      const valid = validateSuite(rec.suite);
      if (!valid.ok) throw new Error(`invalid sample ${id}`);
      const report = buildReport({ suite: valid.suite, outputs: rec.outputs, grades: rec.grades });
      const cases = rec.suite.cases.length;
      for (const side of ['nano', 'cloud'] as const) {
        expect(rec.outputs[side]).toHaveLength(cases);
        expect(rec.grades[side]).toHaveLength(cases);
        const passed = rec.grades[side].filter((g) => g.result === 'pass').length;
        expect(report[side]?.passed).toBe(passed);
        expect(report[side]?.total).toBe(cases);
        expect(report[side]?.score).toBe(Math.round((100 * passed) / cases));
      }
      expect(report.verdict.kind).toBe(rec.verdict);
    });

    it(`AC-95: prompt, cases and recorded answers use only reserved emails and fictional phone numbers: ${id}`, () => {
      const rec = loadSample(id);
      const texts = [
        rec.suite.prompt,
        rec.suite.schemaText,
        ...rec.suite.cases.flatMap((c) => [c.input, c.expected]),
        ...[...rec.outputs.nano, ...rec.outputs.cloud].map((o) => o.text ?? ''),
      ];
      expect(texts.flatMap(realLookingContacts)).toEqual([]);
    });

    it(`every recording is either recorded on a named Chrome version or marked synthetic: ${id}`, () => {
      const rec = loadSample(id);
      expect(Boolean(rec.recordedOn) !== Boolean(rec.synthetic)).toBe(true);
    });
  }

  it('every new recording was made from its suite file: id, name, prompt, schema and cases match', () => {
    for (const [id, file] of Object.entries(SUITE_FILES)) {
      const { suite } = loadSample(id);
      expect(suite.id).toBe(file.id);
      expect(suite.name).toBe(file.name);
      expect(suite.prompt).toBe(file.prompt);
      expect(suite.schemaText).toBe(file.schemaText);
      expect(suite.cases).toEqual(file.cases);
    }
  });

  it('AC-41: the seven newest recordings are measured on Chrome 158 on 2026-11-29 and not synthetic', () => {
    for (const id of Object.keys(SUITE_FILES)) {
      const rec = loadSample(id);
      expect(rec.synthetic).toBeUndefined();
      expect(rec.recordedOn).toEqual({ chromeVersion: '158', date: '2026-11-29' });
    }
  });

  it('AC-41: the default sample carries the recorded Chrome version and date', () => {
    const rec = loadSample(DEFAULT_SAMPLE_ID);
    expect(rec.recordedOn).toEqual({ chromeVersion: '158', date: '2026-11-29' });
    expect(provenanceLabel(rec)).toBe('Recorded on Chrome 158 · 29 Nov 2026');
  });

  it('the recorded support-ticket run scores Nano 75 and cloud 88 over 8 cases', () => {
    const rec = loadSample(DEFAULT_SAMPLE_ID);
    const valid = validateSuite(rec.suite);
    if (!valid.ok) throw new Error('invalid sample');
    const report = buildReport({ suite: valid.suite, outputs: rec.outputs, grades: rec.grades });
    expect(report.nano?.score).toBe(75);
    expect(report.cloud?.score).toBe(88);
    expect(report.failures.map((f) => f.caseIndex)).toEqual([4, 5]);
    expect(rec.warmupMs).toBe(23174);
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
