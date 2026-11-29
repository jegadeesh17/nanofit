import { caseRan } from '../report/ran';
import { answerValue } from '../suite/validate';
import type { Grade } from '../grade/types';
import { CONFIG_MESSAGE } from '../models/client';
import type { CaseOutput, HybridMode } from '../models/types';
import type { Suite } from '../suite/types';

/** The part of a suite that row building needs; an invalid draft can be shown as queued rows. */
export type RowSuite = Pick<Suite, 'cases'> & { exactMatch?: boolean };
import type { HybridCell, SourceTag } from './hybrid';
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

/** Marks of a real fail: the model answered, or tried to, and the result was wrong. Everything else in FAILING is a case that was not run or not graded. */
const REAL_FAILS: readonly MarkKind[] = ['fail', 'timeout', 'invalid', 'error'];

const NOT_RUN_ORDER: readonly MarkKind[] = ['not-graded', 'unavailable', 'quota', 'offline'];

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/**
 * The sub-label for a group of cases one model missed. Cases that were not run or not graded use the word on
 * their cells ("4 cases: cloud offline") and are never said to have failed; real fails say "failed" with a
 * count for each kind when there is more than one kind ("3 cases failed on-device (2 fail, 1 timed out)").
 */
export function missSummary(marks: MarkKind[], who: 'Nano' | 'cloud', failedPlace: string): string | undefined {
  const parts: string[] = [];
  const realCounts = REAL_FAILS.map((k) => ({ kind: k, n: marks.filter((m) => m === k).length })).filter((c) => c.n > 0);
  const realTotal = realCounts.reduce((sum, c) => sum + c.n, 0);
  if (realTotal > 0) {
    const kinds = realCounts.length === 1 && realCounts[0]?.kind === 'fail' ? '' : ` (${realCounts.map((c) => `${c.n} ${MARK_LABEL[c.kind].toLowerCase()}`).join(', ')})`;
    parts.push(`${plural(realTotal, 'case', 'cases')} failed ${failedPlace}${kinds}`);
  }
  for (const kind of NOT_RUN_ORDER) {
    const n = marks.filter((m) => m === kind).length;
    if (n > 0) parts.push(`${plural(n, 'case', 'cases')}: ${who} ${MARK_LABEL[kind].toLowerCase()}`);
  }
  return parts.length > 0 ? parts.join('; ') : undefined;
}

/** The shape of a model's coverage, read from its cell marks once results are final. */
export type Coverage =
  | { kind: 'full' }
  | { kind: 'partial'; ran: number; total: number }
  /** The model ran nothing; `word` is the word on its cells, for example "Offline". */
  | { kind: 'none'; word: string };

/**
 * How much of the suite a model ran, by the one definition in `caseRan` (AC-66). `caseCount` is the total; the
 * marks only say which cases were not run, so a mark list of another length cannot push `ran` outside 0..caseCount.
 */
export function coverageOf(marks: MarkKind[], caseCount: number): Coverage {
  const notRun = marks.filter((m) => !caseRan(m));
  if (notRun.length === 0) return { kind: 'full' };
  const ran = Math.min(Math.max(caseCount - notRun.length, 0), caseCount);
  if (ran > 0) return { kind: 'partial', ran, total: caseCount };
  // The most common word wins; a tie goes to the first word in NOT_RUN_ORDER, so the label never depends on case order.
  let top: MarkKind = 'unavailable';
  let topCount = 0;
  for (const kind of NOT_RUN_ORDER) {
    const n = notRun.filter((m) => m === kind).length;
    if (n > topCount) {
      top = kind;
      topCount = n;
    }
  }
  return { kind: 'none', word: MARK_LABEL[top] };
}

/** One count and its word in a gauge's tally line, for example `{ n: 8, word: 'offline' }`. */
export interface TallyPart {
  n: number;
  word: string;
}

/**
 * The counts under a gauge that has no score. While the side is still running it is "pass" and "fail so far",
 * with every non-passing case counted as a fail. Once the side is done, real fails say "fail" and cases that
 * were not run or not graded use the word on their cells ("0 pass · 8 offline"), never "fail" (AC-64, AC-66).
 */
export function tallyOf(marks: MarkKind[], done: boolean): TallyPart[] {
  const passes = marks.filter((m) => m === 'pass').length;
  if (!done) return [{ n: passes, word: 'pass' }, { n: marks.filter((m) => FAILING.has(m)).length, word: 'fail so far' }];
  const real = marks.filter((m) => REAL_FAILS.includes(m)).length;
  const notRun = NOT_RUN_ORDER.map((kind) => ({ n: marks.filter((m) => m === kind).length, word: MARK_LABEL[kind].toLowerCase() })).filter((p) => p.n > 0);
  return [{ n: passes, word: 'pass' }, ...(real > 0 || notRun.length === 0 ? [{ n: real, word: 'fail' }] : []), ...notRun];
}

/**
 * Whether any cloud cell failed on a setup problem (App Check, a rejected key, a missing setting). That affects
 * every cloud call, so the screen says it once. `detail` is the first cause the cells report, when there is one.
 */
export function cloudSetupProblem(cloud: Cell[]): { detail?: string } | null {
  const failed = cloud.find((c) => c.output?.status === 'error' && c.output.message === CONFIG_MESSAGE);
  if (!failed?.output) return null;
  return failed.output.detail ? { detail: failed.output.detail } : {};
}

export type CaseOutcome = 'pass' | 'fail' | 'not graded';

export interface CaseChange {
  /** The case number as shown elsewhere on screen, counting from 1. */
  index: number;
  before: CaseOutcome;
  after: CaseOutcome;
}

const outcomeOf = (grade: Grade | undefined): CaseOutcome => (grade?.result === 'pass' || grade?.result === 'fail' ? grade.result : 'not graded');

/** How each case's grade moved between two gradings of the same suite, one entry per case in suite order. */
export function caseChanges(before: Grade[], after: Grade[]): CaseChange[] {
  return Array.from({ length: Math.max(before.length, after.length) }, (_, i) => ({
    index: i + 1,
    before: outcomeOf(before[i]),
    after: outcomeOf(after[i]),
  }));
}

/**
 * The source tag of a hybrid-mode answer, from where the SDK says it ran. Cloud under `prefer_on_device` is a
 * fallback. Outputs that are not `ok` or `invalid` have no tag; their row shows the usual cell word.
 */
export function hybridTag(output: CaseOutput, mode: HybridMode): SourceTag | null {
  if (output.status !== 'ok' && output.status !== 'invalid') return null;
  if (output.source === 'on_device') return 'On-device';
  if (output.source === 'in_cloud') return mode === 'prefer_in_cloud' ? 'Cloud' : 'Cloud fallback';
  return 'Source unknown';
}

/** "1 of 8 answered on-device, 7 in the cloud", once every cell is final; null before that. */
export function hybridSummary(cells: HybridCell[], mode: HybridMode): string | null {
  if (cells.length === 0 || cells.some((c) => c.status !== 'final' || !c.output)) return null;
  const tags = cells.map((c) => (c.output ? hybridTag(c.output, mode) : null));
  const onDevice = tags.filter((t) => t === 'On-device').length;
  const cloud = tags.filter((t) => t === 'Cloud' || t === 'Cloud fallback').length;
  const unknown = tags.filter((t) => t === 'Source unknown').length;
  const notAnswered = tags.filter((t) => t === null).length;
  return [
    `${onDevice} of ${cells.length} answered on-device, ${cloud} in the cloud`,
    ...(unknown > 0 ? [`${unknown} source unknown`] : []),
    ...(notAnswered > 0 ? [`${notAnswered} not answered`] : []),
  ].join(', ');
}
