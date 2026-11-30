import { describe, expect, it } from 'vitest';
import type { Grade } from '../grade/types';
import type { CaseOutput } from '../models/types';
import { validateSuite } from '../suite/validate';
import { buildReport, computeVerdict, summarizeSide } from './report';
import { caseRan, countRan } from './ran';
import { median } from './median';
import type { SideSummary } from './types';

const side = (score: number, ran = 10, total = 10): SideSummary => ({
  score,
  passed: 0,
  total,
  ran,
  medianLatencyMs: 900,
  latencyCount: ran,
});
const ok = (ms: number): CaseOutput => ({ status: 'ok', text: 'x', parsed: undefined, latencyMs: ms, source: 'on_device' });
const bad = (status: CaseOutput['status']): CaseOutput => ({ status, text: null, parsed: undefined, latencyMs: null, source: null });
const pass: Grade = { result: 'pass' };
const fail: Grade = { result: 'fail' };

describe('computeVerdict', () => {
  it('AC-23: Nano not available gives Cant measure with the reason', () => {
    const v = computeVerdict(null, side(100), 8);
    expect(v.kind).toBe('CANT_MEASURE');
    expect(v.reason).toMatch(/not available on this device/i);
  });

  it('AC-24 and AC-25: 90% or more prefers on-device, including 90 against cloud 100', () => {
    expect(computeVerdict(side(90), side(100), 10).kind).toBe('PREFER_ON_DEVICE');
    expect(computeVerdict(side(100), side(88), 8).kind).toBe('PREFER_ON_DEVICE');
  });

  it('AC-26: thresholds at 89, 60 and 59', () => {
    expect(computeVerdict(side(89), side(100), 10).kind).toBe('BORDERLINE');
    expect(computeVerdict(side(60), side(100), 10).kind).toBe('BORDERLINE');
    expect(computeVerdict(side(59), side(100), 10).kind).toBe('PREFER_IN_CLOUD');
  });

  it('AC-27: borderline suggests Suggest a fix and highlights it', () => {
    const v = computeVerdict(side(75), side(88), 8);
    expect(v.reason).toMatch(/Suggest a fix/);
    expect(v.highlightFix).toBe(true);
    expect(computeVerdict(side(100), side(100), 8).highlightFix).toBe(false);
  });

  it('AC-28: below 60% prefers cloud', () => {
    expect(computeVerdict(side(40), side(90), 10).kind).toBe('PREFER_IN_CLOUD');
  });

  it('AC-29: with no cloud score, uses Nano thresholds and says the comparison is missing', () => {
    const v = computeVerdict(side(95), null, 8);
    expect(v.kind).toBe('PREFER_ON_DEVICE');
    expect(v.reason).toMatch(/cloud comparison missing/);
  });

  it('says how many cases the cloud ran when it ran fewer than all', () => {
    expect(computeVerdict(side(75), side(50, 4, 8), 8).reason).toMatch(/ran 4 of 8 cases/);
  });

  it('AC-30: cites both scores and always carries the caveat', () => {
    const v = computeVerdict(side(75), side(88), 8);
    expect(v.reason).toContain('75%');
    expect(v.reason).toContain('88%');
    expect(v.caveat).toBe('Based on 8 cases; answers can vary between runs, so treat as a hint, not a benchmark');
  });
});

describe('summarizeSide and median', () => {
  it('AC-19: score is passed over all cases as a whole-number percentage', () => {
    const s = summarizeSide(
      Array.from({ length: 8 }, () => ok(900)),
      [pass, pass, pass, pass, pass, pass, fail, fail],
    );
    expect(s.score).toBe(75);
    expect(summarizeSide([ok(1), ok(2), ok(3)], [pass, pass, fail]).score).toBe(67);
  });

  it('AC-20: median counts only cases that returned output, and reports that count', () => {
    const s = summarizeSide([ok(1000), bad('timeout'), ok(3000)], [pass, fail, pass]);
    expect(s.medianLatencyMs).toBe(2000);
    expect(s.latencyCount).toBe(2);
    expect(s.score).toBe(67);
  });

  it('takes the mean of the two middle values for an even count', () => {
    expect(median([1, 2, 3, 4])).toBe(3);
    expect(median([1001, 1002])).toBe(1002);
    expect(median([])).toBeNull();
  });
});

describe('buildReport', () => {
  const suite = (() => {
    const r = validateSuite({
      id: 's',
      name: 's',
      prompt: 'p',
      schemaText: '',
      cases: [1, 2, 3].map((n) => ({ id: `c${n}`, input: `in${n}`, expected: 'a' })),
    });
    if (!r.ok) throw new Error('bad fixture');
    return r.suite;
  })();
  const outs = (o: CaseOutput[]) => ({ nano: o, cloud: o });

  it('AC-21: lists every case that failed on either side', () => {
    const report = buildReport({
      suite,
      outputs: outs([ok(1), ok(1), ok(1)]),
      grades: { nano: [pass, fail, pass], cloud: [pass, pass, fail] },
    });
    expect(report.failures.map((f) => f.caseIndex)).toEqual([1, 2]);
  });

  it('AC-22: no failed case gives an empty list', () => {
    const report = buildReport({
      suite,
      outputs: outs([ok(1), ok(1), ok(1)]),
      grades: { nano: [pass, pass, pass], cloud: [pass, pass, pass] },
    });
    expect(report.failures).toEqual([]);
  });

  it('AC-18: not-graded answers stay in the denominator and mark grading incomplete', () => {
    const ng: Grade = { result: 'not-graded', why: 'judge-missing' };
    const report = buildReport({
      suite,
      outputs: outs([ok(1), ok(1), ok(1)]),
      grades: { nano: [pass, ng, pass], cloud: [pass, pass, pass] },
    });
    expect(report.gradingIncomplete).toBe(true);
    expect(report.nano?.score).toBe(67);
  });

  it('AC-65: keeps the Nano pass percentage and adds one clause per cause with its count', () => {
    const off: Grade = { result: 'not-graded', why: 'offline' };
    const missing: Grade = { result: 'not-graded', why: 'judge-missing' };
    const report = buildReport({
      suite,
      outputs: outs([ok(1), ok(1), ok(1)]),
      grades: { nano: [off, off, missing], cloud: [pass, pass, pass] },
    });
    expect(report.verdict.reason).toBe(
      "Nano passed 0% (cloud 100%). Nano's 2 answers were not graded (offline). Nano's 1 answer was not graded (grading incomplete).",
    );
    // The clause changes the wording only: the score and the verdict still follow AC-19 and ADR-0007.
    expect(report.nano?.score).toBe(0);
    expect(report.verdict.kind).toBe('PREFER_IN_CLOUD');
  });

  it('AC-65: a single not-graded answer reads in the singular, and the Borderline hint stays last', () => {
    const missing: Grade = { result: 'not-graded', why: 'judge-invalid' };
    const report = buildReport({
      suite,
      outputs: outs([ok(1), ok(1), ok(1)]),
      grades: { nano: [pass, pass, missing], cloud: [pass, pass, pass] },
    });
    expect(report.verdict.reason).toBe(
      "Nano passed 67% (cloud 100%). Nano's 1 answer was not graded (grading incomplete). Try Suggest a fix.",
    );
    expect(report.verdict.kind).toBe('BORDERLINE');
  });

  it('AC-65: says nothing extra when every answer was graded, and ignores cases that never produced an answer', () => {
    const off: Grade = { result: 'not-graded', why: 'offline' };
    const graded = buildReport({ suite, outputs: outs([ok(1), ok(1), ok(1)]), grades: { nano: [pass, pass, fail], cloud: [pass, pass, pass] } });
    expect(graded.verdict.reason).toBe('Nano passed 67% (cloud 100%). Try Suggest a fix.');
    const noAnswer = buildReport({
      suite,
      outputs: { nano: [ok(1), bad('timeout'), bad('timeout')], cloud: [ok(1), ok(1), ok(1)] },
      grades: { nano: [pass, off, off], cloud: [pass, pass, pass] },
    });
    expect(noAnswer.verdict.reason).not.toContain('not graded');
  });

  it('AC-65: the clause also appears in the verdict recomputed after a re-run', () => {
    const missing: Grade = { result: 'not-graded', why: 'judge-missing' };
    const report = buildReport({
      suite,
      outputs: outs([ok(1), ok(1), ok(1)]),
      grades: { nano: [pass, pass, missing], cloud: [fail, fail, fail] },
      cloudBaseline: side(88),
    });
    expect(report.verdict.reason).toContain("Nano's 1 answer was not graded (grading incomplete).");
    expect(report.nano?.score).toBe(67);
  });

  it('AC-65: a cloud side whose answers were all not graded adds a cloud clause after the Nano clauses', () => {
    const missing: Grade = { result: 'not-graded', why: 'judge-invalid' };
    const nanoMissing: Grade = { result: 'not-graded', why: 'judge-missing' };
    const report = buildReport({
      suite,
      outputs: outs([ok(1), ok(1), ok(1)]),
      grades: { nano: [pass, pass, nanoMissing], cloud: [missing, missing, missing] },
    });
    expect(report.verdict.reason).toBe(
      "Nano passed 67% (cloud 0%). Nano's 1 answer was not graded (grading incomplete). Cloud's 3 answers were not graded (grading incomplete). Try Suggest a fix.",
    );
    // The clause changes the wording only: scores, verdict kind and the cloud summary are untouched (AC-18, AC-19).
    expect(report.nano?.score).toBe(67);
    expect(report.cloud?.score).toBe(0);
    expect(report.verdict.kind).toBe('BORDERLINE');
  });

  it('AC-65: cloud clause reads in the singular and names the offline cause', () => {
    const off: Grade = { result: 'not-graded', why: 'offline' };
    const one = buildReport({
      suite,
      outputs: outs([ok(1), ok(1), ok(1)]),
      grades: { nano: [pass, pass, pass], cloud: [pass, pass, off] },
    });
    expect(one.verdict.reason).toBe("Nano passed 100% (cloud 67%). Cloud's 1 answer was not graded (offline).");
    expect(one.verdict.kind).toBe('PREFER_ON_DEVICE');
    expect(one.cloud?.score).toBe(67);
    const many = buildReport({
      suite,
      outputs: outs([ok(1), ok(1), ok(1)]),
      grades: { nano: [pass, pass, pass], cloud: [pass, off, off] },
    });
    expect(many.verdict.reason).toBe("Nano passed 100% (cloud 33%). Cloud's 2 answers were not graded (offline).");
  });

  it('AC-65: a mix of causes on the cloud side gives one clause per cause, and a fully graded cloud gives none', () => {
    const off: Grade = { result: 'not-graded', why: 'offline' };
    const missing: Grade = { result: 'not-graded', why: 'judge-missing' };
    const mixed = buildReport({
      suite,
      outputs: outs([ok(1), ok(1), ok(1)]),
      grades: { nano: [pass, pass, pass], cloud: [off, missing, missing] },
    });
    expect(mixed.verdict.reason).toBe(
      "Nano passed 100% (cloud 0%). Cloud's 1 answer was not graded (offline). Cloud's 2 answers were not graded (grading incomplete).",
    );
    const graded = buildReport({
      suite,
      outputs: outs([ok(1), ok(1), ok(1)]),
      grades: { nano: [pass, pass, pass], cloud: [pass, fail, fail] },
    });
    expect(graded.verdict.reason).not.toContain('Cloud');
    expect(graded.verdict.reason).not.toContain('not graded');
  });

  it('AC-65: cloud cases that never produced an answer are not counted as not graded', () => {
    const off: Grade = { result: 'not-graded', why: 'offline' };
    const report = buildReport({
      suite,
      outputs: { nano: [ok(1), ok(1), ok(1)], cloud: [ok(1), bad('offline'), bad('offline')] },
      grades: { nano: [pass, pass, pass], cloud: [pass, off, off] },
    });
    expect(report.verdict.reason).not.toContain('Cloud');
  });

  it('has no Nano summary when every Nano cell is unavailable', () => {
    const report = buildReport({
      suite,
      outputs: { nano: [bad('unavailable'), bad('unavailable'), bad('unavailable')], cloud: [ok(1), ok(1), ok(1)] },
      grades: { nano: [fail, fail, fail], cloud: [pass, pass, pass] },
    });
    expect(report.nano).toBeNull();
    expect(report.verdict.kind).toBe('CANT_MEASURE');
  });

  it('AC-35: a re-run uses the new Nano score and the original cloud score', () => {
    const baseline = side(88);
    const report = buildReport({
      suite,
      outputs: outs([ok(1), ok(1), ok(1)]),
      grades: { nano: [pass, pass, pass], cloud: [fail, fail, fail] },
      cloudBaseline: baseline,
    });
    expect(report.cloud?.score).toBe(88);
    expect(report.nano?.score).toBe(100);
  });
});

describe('a case ran for a model (AC-66)', () => {
  const suiteOf = (n: number) => {
    const r = validateSuite({
      id: 's',
      name: 's',
      prompt: 'p',
      schemaText: '',
      cases: Array.from({ length: n }, (_, i) => ({ id: `c${i}`, input: `in${i}`, expected: 'a' })),
    });
    if (!r.ok) throw new Error('bad fixture');
    return r.suite;
  };
  const many = <T,>(n: number, make: () => T): T[] => Array.from({ length: n }, make);
  const reportOf = (cloud: CaseOutput[], cloudGrades: Grade[]) => {
    const nano = many(cloud.length, () => ok(500));
    return buildReport({
      suite: suiteOf(cloud.length),
      outputs: { nano, cloud },
      grades: { nano: nano.map(() => pass), cloud: cloudGrades },
    });
  };

  it('timed-out, invalid and errored calls ran; offline, limit reached and not available did not', () => {
    for (const status of ['ok', 'invalid', 'timeout', 'error'] as const) expect(caseRan(status)).toBe(true);
    for (const status of ['offline', 'quota', 'unavailable'] as const) expect(caseRan(status)).toBe(false);
    expect(countRan([ok(1), bad('timeout'), bad('error'), bad('invalid'), bad('quota'), bad('offline'), bad('unavailable')])).toBe(4);
  });

  it('cloud 8 ok + 1 timeout + 1 limit reached: summarizeSide counts 9 ran and the verdict says "ran 9 of 10 cases"', () => {
    const cloud = [...many(8, () => ok(900)), bad('timeout'), bad('quota')];
    const report = reportOf(cloud, [...many(8, () => pass), fail, fail]);
    expect(report.cloud?.ran).toBe(9);
    expect(report.cloud?.score).toBe(80);
    expect(report.verdict.reason).toContain('cloud 80%, ran 9 of 10 cases');
    expect(report.verdict.reason).not.toContain('ran 8 of 10');
  });

  it('cloud 9 ok + 1 timeout: every call ran, so the reason does not say "ran 9 of 10"', () => {
    const cloud = [...many(9, () => ok(900)), bad('timeout')];
    const report = reportOf(cloud, [...many(9, () => pass), fail]);
    expect(report.cloud?.ran).toBe(10);
    expect(report.verdict.reason).toContain('cloud 90%');
    expect(report.verdict.reason).not.toMatch(/ran \d+ of/);
  });

  it('cloud 2 errors + 8 offline: the cloud result is kept (ran 2 of 10, 0%), so the comparison is not missing', () => {
    const cloud = [bad('error'), bad('error'), ...many(8, () => bad('offline'))];
    const report = reportOf(cloud, many(10, () => fail));
    expect(report.cloud).not.toBeNull();
    expect(report.cloud?.ran).toBe(2);
    expect(report.cloud?.score).toBe(0);
    expect(report.verdict.reason).toContain('cloud 0%, ran 2 of 10 cases');
    expect(report.verdict.reason).not.toContain('cloud comparison missing');
  });

  it('AC-29: when every cloud call was offline or limit reached, no cloud call ran and the comparison is missing', () => {
    const cloud = [...many(5, () => bad('offline')), ...many(5, () => bad('quota'))];
    const report = reportOf(cloud, many(10, () => fail));
    expect(report.cloud).toBeNull();
    expect(report.verdict.reason).toContain('cloud comparison missing');
  });

  it('AC-29: every cloud call timing out still ran, so it is a 0% cloud and not a missing one', () => {
    const report = reportOf(many(4, () => bad('timeout')), many(4, () => fail));
    expect(report.cloud?.ran).toBe(4);
    expect(report.verdict.reason).toContain('cloud 0%');
    expect(report.verdict.reason).not.toContain('missing');
  });
});
