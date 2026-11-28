import { answerValue } from '../suite/validate';
import type { Grade } from '../grade/types';
import type { CaseOutput } from '../models/types';
import type { Suite } from '../suite/types';

/** The part of a suite that row building needs; an invalid draft can be shown as queued rows. */
export type RowSuite = Pick<Suite, 'cases'> & { exactMatch?: boolean };
import type { Cell } from './reducer';

/** What one case looks like on one side. Every kind has a text label and a shape in the UI. */
export type MarkKind =
  | 'queued'
  | 'running'
  | 'answered'
  | 'pass'
  | 'fail'
  | 'not-graded'
  | 'timeout'
  | 'invalid'
  | 'error'
  | 'unavailable'
  | 'quota'
  | 'offline';

export const MARK_LABEL: Record<MarkKind, string> = {
  queued: 'Queued',
  running: 'Running',
  answered: 'Answered',
  pass: 'Pass',
  fail: 'Fail',
  'not-graded': 'Not graded',
  timeout: 'Timed out',
  invalid: 'Invalid output',
  error: 'Error',
  unavailable: 'Not available',
  quota: 'Limit reached',
  offline: 'Offline',
};

/** Marks that count as a failed case in the score. */
export const FAILING: ReadonlySet<MarkKind> = new Set<MarkKind>([
  'fail',
  'not-graded',
  'timeout',
  'invalid',
  'error',
  'unavailable',
  'quota',
  'offline',
]);

/** Local exact-match comparison, used to show a result the moment a case lands on an exact-match suite. */
export function provisionalGrade(suite: RowSuite, output: CaseOutput, index: number): 'pass' | 'fail' {
  const expected = suite.cases[index]?.expected ?? '';
  return answerValue(output).trim().toLowerCase() === expected.trim().toLowerCase() ? 'pass' : 'fail';
}

export function cellMark(cell: Cell, grade: Grade | undefined, suite: RowSuite | null, index: number): MarkKind {
  if (cell.status === 'queued') return 'queued';
  if (cell.status === 'running' || !cell.output) return 'running';
  const o = cell.output;
  if (o.status !== 'ok') return o.status === 'invalid' ? 'invalid' : o.status;
  if (grade) return grade.result;
  if (suite?.exactMatch) return provisionalGrade(suite, o, index);
  return 'answered';
}

/** A non-breaking space, so a number never separates from its unit. */
export const NBSP = String.fromCodePoint(0xa0);

export function formatSeconds(ms: number | null): string {
  if (ms === null) return '–';
  return `${(ms / 1000).toFixed(ms < 10_000 ? 1 : 0)}${NBSP}s`;
}

export interface RowSide {
  mark: MarkKind;
  output: CaseOutput | null;
  /** Replaces the mark's default label when the grade carries a reason worth showing, for example "Not graded (offline)". */
  label?: string;
}

export interface CaseRowData {
  index: number;
  input: string;
  expected: string;
  nano: RowSide;
  cloud: RowSide;
}

/** The label for a grade that could not be given because the browser was offline; other reasons keep the default label. */
export function gradeLabel(grade: Grade | undefined): string | undefined {
  return grade?.result === 'not-graded' && grade.why === 'offline' ? `${MARK_LABEL['not-graded']} (offline)` : undefined;
}

/** One row per case, pairing each side's mark with its output. */
export function caseRows(
  suite: RowSuite,
  cells: { nano: Cell[]; cloud: Cell[] },
  grades: { nano: Grade[] | null; cloud: Grade[] | null },
): CaseRowData[] {
  const empty: Cell = { status: 'queued', output: null };
  return suite.cases.map((c, index) => {
    const side = (name: 'nano' | 'cloud'): RowSide => {
      const cell = cells[name][index] ?? empty;
      const grade = grades[name]?.[index];
      const mark = cellMark(cell, grade, suite, index);
      const label = mark === 'not-graded' ? gradeLabel(grade) : undefined;
      return { mark, output: cell.output, ...(label ? { label } : {}) };
    };
    return { index, input: c.input, expected: c.expected, nano: side('nano'), cloud: side('cloud') };
  });
}

/** What the answer pane shows: the model's text when there was any, otherwise why there was none. */
export function answerText(row: RowSide): string {
  const o = row.output;
  if (!o) return row.mark === 'running' ? 'Waiting for an answer…' : 'Not run yet';
  if (o.text !== null && o.text !== '') return o.text.trim();
  return o.message ?? MARK_LABEL[row.mark];
}
