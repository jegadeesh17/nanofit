import { describe, expect, it } from 'vitest';
import type { Grade } from '../grade/types';
import type { CaseOutput } from '../models/types';
import type { HybridCell } from './hybrid';
import { caseChanges, coverageOf, hybridSummary, hybridTag, missSummary, tallyOf, type MarkKind } from './view';

const marks = (spec: Partial<Record<MarkKind, number>>): MarkKind[] =>
  Object.entries(spec).flatMap(([kind, n]) => Array<MarkKind>(n as number).fill(kind as MarkKind));

describe('missSummary', () => {
  it('AC-64: uses the cell word with the count for cases that were not run, and never says they failed', () => {
    expect(missSummary(marks({ offline: 4 }), 'cloud', 'only in the cloud')).toBe('4 cases: cloud offline');
    expect(missSummary(marks({ quota: 2 }), 'cloud', 'only in the cloud')).toBe('2 cases: cloud limit reached');
    expect(missSummary(marks({ unavailable: 1 }), 'Nano', 'on-device')).toBe('1 case: Nano not available');
    expect(missSummary(marks({ 'not-graded': 3 }), 'Nano', 'on-device')).toBe('3 cases: Nano not graded');
    for (const kind of ['offline', 'quota', 'unavailable', 'not-graded'] as const) {
      expect(missSummary(marks({ [kind]: 2 }), 'Nano', 'on-device')).not.toMatch(/fail/i);
    }
  });

  it('AC-64: real fails are still described as failed, each kind with its own count', () => {
    expect(missSummary(marks({ fail: 2 }), 'Nano', 'on-device')).toBe('2 cases failed on-device');
    expect(missSummary(marks({ fail: 1 }), 'cloud', 'only in the cloud')).toBe('1 case failed only in the cloud');
    expect(missSummary(marks({ fail: 2, timeout: 1, invalid: 1, error: 1 }), 'Nano', 'on-device')).toBe(
      '5 cases failed on-device (2 fail, 1 timed out, 1 invalid output, 1 error)',
    );
    expect(missSummary(marks({ timeout: 2 }), 'Nano', 'on-device')).toBe('2 cases failed on-device (2 timed out)');
  });

  it('AC-64: a mix keeps the failed cases and the cases that were not run apart', () => {
    expect(missSummary(marks({ fail: 1, offline: 3 }), 'cloud', 'only in the cloud')).toBe('1 case failed only in the cloud; 3 cases: cloud offline');
    expect(missSummary(marks({ quota: 2, offline: 1 }), 'cloud', 'only in the cloud')).toBe('2 cases: cloud limit reached; 1 case: cloud offline');
  });

  it('has no sub-label when there is nothing to say', () => {
    expect(missSummary([], 'Nano', 'on-device')).toBeUndefined();
    expect(missSummary(marks({ pass: 3, answered: 1 }), 'Nano', 'on-device')).toBeUndefined();
  });
});

describe('coverageOf', () => {
  it('AC-66: a model that ran X of N cases, 0 < X < N, is partial', () => {
    expect(coverageOf(marks({ pass: 1, fail: 1, quota: 6 }), 8)).toEqual({ kind: 'partial', ran: 2, total: 8 });
    expect(coverageOf(marks({ pass: 3, offline: 1 }), 4)).toEqual({ kind: 'partial', ran: 3, total: 4 });
  });

  it('AC-66: timed out, invalid and errored cases count as run, so they do not make a gauge partial', () => {
    expect(coverageOf(marks({ pass: 1, timeout: 1, invalid: 1, error: 1 }), 4)).toEqual({ kind: 'full' });
  });

  it('AC-66: a model that ran nothing is labelled with the word on its cells', () => {
    expect(coverageOf(marks({ offline: 8 }), 8)).toEqual({ kind: 'none', word: 'Offline' });
    expect(coverageOf(marks({ quota: 5 }), 5)).toEqual({ kind: 'none', word: 'Limit reached' });
    expect(coverageOf(marks({ unavailable: 3 }), 3)).toEqual({ kind: 'none', word: 'Not available' });
    expect(coverageOf(marks({ quota: 1, offline: 2 }), 3)).toEqual({ kind: 'none', word: 'Offline' });
  });

  it('AC-66: with a tie between cell words and nothing run, the first in the fixed order wins', () => {
    // 1 limit reached + 1 offline: the order is not-graded, unavailable, quota, offline, so "Limit reached" is named.
    expect(coverageOf(marks({ quota: 1, offline: 1 }), 2)).toEqual({ kind: 'none', word: 'Limit reached' });
    expect(coverageOf(marks({ offline: 1, quota: 1 }), 2)).toEqual({ kind: 'none', word: 'Limit reached' });
    expect(coverageOf(marks({ unavailable: 1, offline: 1 }), 2)).toEqual({ kind: 'none', word: 'Not available' });
  });

  it('AC-66: the case count is the total, so a mark list of another length cannot push ran outside 0..N', () => {
    // Fewer marks than cases: the cases without a mark are not known to be unrun.
    expect(coverageOf(marks({ pass: 2, offline: 1 }), 5)).toEqual({ kind: 'partial', ran: 4, total: 5 });
    // More marks than cases: ran never goes negative.
    expect(coverageOf(marks({ offline: 6 }), 4)).toEqual({ kind: 'none', word: 'Offline' });
    expect(coverageOf(marks({ pass: 2, offline: 3 }), 4)).toEqual({ kind: 'partial', ran: 1, total: 4 });
    expect(coverageOf([], 4)).toEqual({ kind: 'full' });
  });

  it('AC-66: a model that ran everything is full', () => {
    expect(coverageOf(marks({ pass: 4 }), 4)).toEqual({ kind: 'full' });
  });
});

describe('tallyOf', () => {
  it('while the side is running, every case that did not pass counts under "fail so far"', () => {
    expect(tallyOf(marks({ pass: 2, fail: 1, offline: 1, queued: 4 }), false)).toEqual([
      { n: 2, word: 'pass' },
      { n: 2, word: 'fail so far' },
    ]);
  });

  it('AC-64: once the side is done, cases that were not run use their cell word and are not counted as fails', () => {
    expect(tallyOf(marks({ offline: 8 }), true)).toEqual([
      { n: 0, word: 'pass' },
      { n: 8, word: 'offline' },
    ]);
    expect(tallyOf(marks({ quota: 2, unavailable: 1, 'not-graded': 1 }), true).map((p) => p.word)).toEqual(['pass', 'not graded', 'not available', 'limit reached']);
  });

  it('AC-64: once the side is done, real fails still say "fail" next to the cell words', () => {
    expect(tallyOf(marks({ pass: 1, fail: 2, timeout: 1, offline: 3 }), true)).toEqual([
      { n: 1, word: 'pass' },
      { n: 3, word: 'fail' },
      { n: 3, word: 'offline' },
    ]);
  });

  it('a finished side with only passes still reads "0 fail"', () => {
    expect(tallyOf(marks({ pass: 3 }), true)).toEqual([
      { n: 3, word: 'pass' },
      { n: 0, word: 'fail' },
    ]);
  });
});

describe('caseChanges', () => {
  const pass: Grade = { result: 'pass' };
  const fail: Grade = { result: 'fail' };
  const notGraded: Grade = { result: 'not-graded', why: 'offline' };

  it('AC-35: reports each transition for the same case', () => {
    expect(caseChanges([pass], [pass])).toEqual([{ index: 1, before: 'pass', after: 'pass' }]);
    expect(caseChanges([fail], [pass])).toEqual([{ index: 1, before: 'fail', after: 'pass' }]);
    expect(caseChanges([pass], [fail])).toEqual([{ index: 1, before: 'pass', after: 'fail' }]);
    expect(caseChanges([fail], [fail])).toEqual([{ index: 1, before: 'fail', after: 'fail' }]);
  });

  it('AC-35: maps a grade that was not given to "not graded", whatever the reason, on either side', () => {
    expect(caseChanges([notGraded], [pass])).toEqual([{ index: 1, before: 'not graded', after: 'pass' }]);
    expect(caseChanges([fail], [{ result: 'not-graded', why: 'quota' }])).toEqual([{ index: 1, before: 'fail', after: 'not graded' }]);
  });

  it('AC-35: lists cases in suite order with a 1-based index', () => {
    expect(caseChanges([fail, pass, fail], [pass, pass, fail]).map((c) => [c.index, c.before, c.after])).toEqual([
      [1, 'fail', 'pass'],
      [2, 'pass', 'pass'],
      [3, 'fail', 'fail'],
    ]);
  });

  it('AC-35: a case with no grade on one side reads as "not graded" instead of being dropped', () => {
    expect(caseChanges([pass, fail], [pass])).toEqual([
      { index: 1, before: 'pass', after: 'pass' },
      { index: 2, before: 'fail', after: 'not graded' },
    ]);
    expect(caseChanges([], [])).toEqual([]);
  });
});

describe('hybridTag', () => {
  const out = (over: Partial<CaseOutput>): CaseOutput => ({
    status: 'ok',
    text: 'a',
    parsed: undefined,
    latencyMs: 10,
    source: 'on_device',
    ...over,
  });

  it('AC-71: on-device is "On-device"; cloud is "Cloud" under prefer_in_cloud and "Cloud fallback" under prefer_on_device', () => {
    expect(hybridTag(out({ source: 'on_device' }), 'prefer_on_device')).toBe('On-device');
    expect(hybridTag(out({ source: 'on_device' }), 'prefer_in_cloud')).toBe('On-device');
    expect(hybridTag(out({ source: 'in_cloud' }), 'prefer_in_cloud')).toBe('Cloud');
    expect(hybridTag(out({ source: 'in_cloud' }), 'prefer_on_device')).toBe('Cloud fallback');
  });

  it('AC-72: an answer with no reported source is "Source unknown"', () => {
    expect(hybridTag(out({ source: null }), 'prefer_on_device')).toBe('Source unknown');
    expect(hybridTag(out({ source: null }), 'prefer_in_cloud')).toBe('Source unknown');
  });

  it('AC-83: an invalid answer keeps its tag', () => {
    expect(hybridTag(out({ status: 'invalid', source: 'in_cloud' }), 'prefer_on_device')).toBe('Cloud fallback');
    expect(hybridTag(out({ status: 'invalid', source: null }), 'prefer_in_cloud')).toBe('Source unknown');
  });

  it('AC-82: outputs that are not answers have no tag', () => {
    for (const status of ['timeout', 'error', 'unavailable', 'quota', 'offline'] as const) {
      expect(hybridTag(out({ status, text: null, source: null }), 'prefer_on_device')).toBeNull();
    }
  });
});

describe('hybridSummary', () => {
  const answered = (source: CaseOutput['source'], status: CaseOutput['status'] = 'ok'): HybridCell => ({
    status: 'final',
    output: { status, text: 'a', parsed: undefined, latencyMs: 10, source },
  });
  const failed = (status: CaseOutput['status']): HybridCell => ({
    status: 'final',
    output: { status, text: null, parsed: undefined, latencyMs: null, source: null },
  });

  it('AC-73: reads "<k> of <n> answered on-device, <m> in the cloud" with no extra parts when u and e are 0', () => {
    const cells = [answered('on_device'), ...Array.from({ length: 7 }, () => answered('in_cloud'))];
    expect(hybridSummary(cells, 'prefer_in_cloud')).toBe('1 of 8 answered on-device, 7 in the cloud');
    expect(hybridSummary([answered('on_device'), answered('on_device')], 'prefer_on_device')).toBe(
      '2 of 2 answered on-device, 0 in the cloud',
    );
  });

  it('AC-73: cloud fallback answers count as in the cloud', () => {
    expect(hybridSummary([answered('on_device'), answered('in_cloud'), answered('in_cloud')], 'prefer_on_device')).toBe(
      '1 of 3 answered on-device, 2 in the cloud',
    );
  });

  it('AC-72, AC-73: unknown-source answers are counted separately and not as on-device or cloud', () => {
    expect(hybridSummary([answered('on_device'), answered(null), answered('in_cloud')], 'prefer_in_cloud')).toBe(
      '1 of 3 answered on-device, 1 in the cloud, 1 source unknown',
    );
  });

  it('AC-73, AC-79: not-answered cases are appended, after unknown, only when above 0', () => {
    expect(hybridSummary([answered('on_device'), failed('quota'), failed('quota')], 'prefer_on_device')).toBe(
      '1 of 3 answered on-device, 0 in the cloud, 2 not answered',
    );
    expect(
      hybridSummary([answered('on_device'), answered('in_cloud'), answered(null), failed('timeout')], 'prefer_on_device'),
    ).toBe('1 of 4 answered on-device, 1 in the cloud, 1 source unknown, 1 not answered');
  });

  it('AC-83: invalid answers count by their source and errored outputs count as not answered', () => {
    const cells = [answered('on_device', 'invalid'), answered('in_cloud', 'invalid'), failed('error'), failed('offline')];
    expect(hybridSummary(cells, 'prefer_on_device')).toBe('1 of 4 answered on-device, 1 in the cloud, 2 not answered');
  });

  it('AC-73: is null until every cell is final, and for no cells', () => {
    expect(hybridSummary([answered('on_device'), { status: 'running', output: null }], 'prefer_on_device')).toBeNull();
    expect(hybridSummary([answered('on_device'), { status: 'queued', output: null }], 'prefer_on_device')).toBeNull();
    expect(hybridSummary([], 'prefer_on_device')).toBeNull();
  });
});
