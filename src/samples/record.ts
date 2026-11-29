import type { Grade } from '../grade/types';
import type { CaseOutput, OutputStatus, Side } from '../models/types';
import { buildReport } from '../report/report';
import type { RunState } from '../run/reducer';
import type { Suite } from '../suite/types';
import type { Recording } from './types';

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Statuses that describe what the model did: an answer, an answer that broke the schema, or no answer in time.
 * Everything else (quota, offline, unavailable, error) comes from the environment, and a recording holding one
 * would replay as a verdict computed on partial data.
 */
const RECORDABLE_STATUSES: ReadonlySet<OutputStatus> = new Set<OutputStatus>(['ok', 'invalid', 'timeout']);

/** Chrome's major version from userAgentData when present, else from the UA string; null when neither names Chrome. */
export function detectChromeVersion(nav: Navigator = navigator): string | null {
  const brands = (nav as Navigator & { userAgentData?: { brands?: { brand: string; version: string }[] } }).userAgentData?.brands;
  const brand = brands?.find((b) => b.brand === 'Google Chrome') ?? brands?.find((b) => b.brand === 'Chromium');
  if (brand && /^\d+$/.test(brand.version)) return brand.version;
  const match = /\bChrome\/(\d+)/.exec(nav.userAgent);
  return match?.[1] ?? null;
}

/** Today as YYYY-MM-DD in the local time zone. */
export function todayIso(now: Date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

/**
 * Turns a graded live run into a bundled-sample recording (formatVersion 1, with recordedOn set).
 * Throws when the state is not a finished, measured run, so a half-run or a replay never becomes a sample.
 */
export function exportRecording(state: RunState, meta: { chromeVersion: string; date: string }): Recording {
  if (!/^\d+$/.test(meta.chromeVersion)) throw new Error('Cannot export: the Chrome version must be a whole number.');
  if (!ISO_DATE.test(meta.date)) throw new Error('Cannot export: the date must be YYYY-MM-DD.');
  if (state.mode !== 'live') throw new Error('Cannot export: only a live run can be recorded, not a replay.');
  if (state.phase !== 'done' || !state.suite || !state.grades) throw new Error('Cannot export: the run is not graded yet.');
  if (state.fix.status === 'kept') {
    throw new Error('Cannot export: the prompt was replaced by a kept fix, so it no longer matches the recorded answers.');
  }

  if (state.judge !== 'ok' && state.judge !== 'not-needed') {
    throw new Error(
      `Cannot export: grading did not finish (judge: ${state.judge ?? 'none'}), so the recording would show ungraded cells with no way to retry. Run again once the cause is gone.`,
    );
  }

  const { suite, grades } = state;
  const pick = (side: Side): CaseOutput[] =>
    state.cells[side].map((cell, i) => {
      if (cell.status !== 'final' || cell.output === null) {
        throw new Error(`Cannot export: ${side} case ${i + 1} has no final answer.`);
      }
      if (!RECORDABLE_STATUSES.has(cell.output.status)) {
        throw new Error(
          `Cannot export: ${side} case ${i + 1} is "${cell.output.status}", not a model answer, so the recording would hold partial data. Run again once the cause is gone.`,
        );
      }
      return cell.output;
    });
  const outputs: Record<Side, CaseOutput[]> = { nano: pick('nano'), cloud: pick('cloud') };
  const recordedGrades: Record<Side, Grade[]> = { nano: grades.nano, cloud: grades.cloud };
  for (const side of ['nano', 'cloud'] as const) {
    if (outputs[side].length !== suite.cases.length || recordedGrades[side].length !== suite.cases.length) {
      throw new Error(`Cannot export: ${side} answers and grades do not cover every case.`);
    }
    const ungraded = recordedGrades[side].findIndex((g) => g.result === 'not-graded');
    if (ungraded !== -1) {
      throw new Error(`Cannot export: ${side} case ${ungraded + 1} is not graded, so the recording would show an ungraded cell with no way to retry.`);
    }
  }

  const plainSuite: Suite = {
    id: suite.id,
    name: suite.name,
    prompt: suite.prompt,
    schemaText: suite.schemaText,
    cases: suite.cases.map((c) => ({ id: c.id, input: c.input, expected: c.expected })),
  };
  const verdict = buildReport({ suite, outputs, grades: recordedGrades }).verdict.kind;

  return {
    formatVersion: 1,
    suite: plainSuite,
    recordedOn: { chromeVersion: meta.chromeVersion, date: meta.date },
    ...(state.warmupMs !== null && state.warmupMs > 0 ? { warmupMs: Math.round(state.warmupMs) } : {}),
    outputs,
    grades: recordedGrades,
    verdict,
  };
}

/** Saves the recording as a JSON file through the browser's download. */
export function downloadRecording(rec: Recording): void {
  const slug = rec.suite.id.replace(/[^A-Za-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '') || 'suite';
  const url = URL.createObjectURL(new Blob([`${JSON.stringify(rec, null, 2)}\n`], { type: 'application/json' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = `${slug}.json`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  // Revoke after the click has been handled, so the download does not depend on timing.
  setTimeout(() => URL.revokeObjectURL(url), 0);
}
