import { describe, expect, it } from 'vitest';
import type { Grade } from '../grade/types';
import type { CaseOutput } from '../models/types';
import type { Cell } from '../run/reducer';
import { cellMark, tallyOf, type MarkKind, type TallyPart } from '../run/view';
import { countNotGraded, notGradedClauses } from './report';

// The gauge's finished tally and the verdict reason both count a side's ungraded answers. They must agree (AC-65, AC-64).

const suite = { cases: ['a', 'b', 'c', 'd', 'e', 'f'].map((input, i) => ({ id: `case-${i + 1}`, input, expected: 'x' })) };

const ok = (text: string): CaseOutput => ({ status: 'ok', text, parsed: null, latencyMs: 900, source: 'in_cloud' });
const notRun = (status: 'offline' | 'quota' | 'timeout'): CaseOutput => ({ status, text: null, parsed: null, latencyMs: null, source: null });
const final = (output: CaseOutput): Cell => ({ status: 'final', output });

/** Marks for one side, the way the results screen derives them from cells and grades. */
function marksOf(outputs: CaseOutput[], grades: (Grade | undefined)[]): MarkKind[] {
  const cells = outputs.map(final);
  return cells.map((cell, i) => cellMark(cell, grades[i], suite, i));
}

const countOf = (parts: TallyPart[], word: string) => parts.find((p) => p.word === word)?.n ?? 0;

describe('the finished tally agrees with the verdict reason on ungraded answers', () => {
  it('a side with answers that were not graded counts them in the tally and in the reason, with the same total', () => {
    const outputs = [ok('x'), ok('y'), ok('z'), ok('w'), ok('v'), ok('u')];
    const grades: Grade[] = [
      { result: 'pass' },
      { result: 'pass' },
      { result: 'fail' },
      { result: 'not-graded', why: 'offline' },
      { result: 'not-graded', why: 'judge-missing' },
      { result: 'not-graded', why: 'judge-missing' },
    ];
    const marks = marksOf(outputs, grades);
    const tally = tallyOf(marks, true);
    const counts = countNotGraded(outputs, grades);
    const clauses = notGradedClauses(counts, 'Cloud');

    expect(countOf(tally, 'pass')).toBe(2);
    expect(countOf(tally, 'fail')).toBe(1);
    expect(countOf(tally, 'not graded')).toBe(3);
    expect(counts.offline + counts.incomplete).toBe(countOf(tally, 'not graded'));
    expect(clauses).toEqual(["Cloud's 1 answer was not graded (offline).", "Cloud's 2 answers were not graded (grading incomplete)."]);
    // Every case is in exactly one part of the tally.
    expect(tally.reduce((sum, part) => sum + part.n, 0)).toBe(outputs.length);
  });

  it('a side whose cases never ran is counted by the word on its cells and has no ungraded clause', () => {
    const outputs = [notRun('offline'), notRun('offline'), notRun('offline'), notRun('offline'), notRun('offline'), notRun('offline')];
    const marks = marksOf(outputs, []);
    const tally = tallyOf(marks, true);
    const counts = countNotGraded(outputs, []);

    expect(countOf(tally, 'offline')).toBe(6);
    expect(countOf(tally, 'fail')).toBe(0);
    expect(counts).toEqual({ offline: 0, incomplete: 0 });
    expect(notGradedClauses(counts, 'Cloud')).toEqual([]);
  });

  it('a side whose answers all failed grading reads as not graded in the tally and in the reason, never as a real fail', () => {
    const outputs = [ok('x'), ok('y'), ok('z')];
    const grades: Grade[] = [0, 1, 2].map((): Grade => ({ result: 'not-graded', why: 'judge-invalid' }));
    const marks = marksOf(outputs, grades);
    const tally = tallyOf(marks, true);
    const counts = countNotGraded(outputs, grades);

    expect(countOf(tally, 'not graded')).toBe(3);
    expect(countOf(tally, 'fail')).toBe(0);
    expect(counts.incomplete).toBe(3);
    expect(notGradedClauses(counts, 'Cloud')).toEqual(["Cloud's 3 answers were not graded (grading incomplete)."]);
  });
});
