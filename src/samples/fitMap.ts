import { buildReport } from '../report/report';
import { validateSuite } from '../suite/validate';
import { listSamples, loadSample } from './index';

/** The three verdicts a bundled recording can carry; "can't measure" is not expected for a recording. */
export type FitGroup = 'PREFER_ON_DEVICE' | 'BORDERLINE' | 'PREFER_IN_CLOUD';

export interface FitMapRow {
  id: string;
  name: string;
  taskType: string;
  caseCount: number;
  /** Whole-number percentage, as the results screen shows it. */
  nanoScore: number;
  cloudScore: number;
  /** `nanoScore - cloudScore` in percentage points, so a row always adds up as shown. */
  gap: number;
  gapLabel: string;
  /** The verdict stored in the recording. */
  verdict: FitGroup;
}

export interface FitMapGroup {
  verdict: FitGroup;
  heading: string;
  rows: FitMapRow[];
}

/** The groups in the order the fit map shows them, with the plain-words heading of each. */
const GROUPS: { verdict: FitGroup; heading: string }[] = [
  { verdict: 'PREFER_ON_DEVICE', heading: 'Nano is good enough' },
  { verdict: 'BORDERLINE', heading: 'Borderline' },
  { verdict: 'PREFER_IN_CLOUD', heading: 'Use the cloud' },
];

const isFitGroup = (kind: string): kind is FitGroup => GROUPS.some((g) => g.verdict === kind);

/** "+5 pts", "0 pts", "-13 pts": the signed difference in percentage points. */
export function formatGap(points: number): string {
  return `${points > 0 ? '+' : ''}${points} pts`;
}

/**
 * One row per bundled sample, in catalog order, computed from its recording the way the results screen and the
 * README check compute it. Throws, naming the sample, when a recording cannot be shown: the fast tests run this on
 * the bundled data, so a broken recording fails there and never reaches the page.
 */
export function fitMapRows(): FitMapRow[] {
  return listSamples().map((sample) => {
    const rec = loadSample(sample.id);
    const valid = validateSuite(rec.suite);
    if (!valid.ok) throw new Error(`Fit map: sample "${sample.id}" has an invalid suite`);
    const report = buildReport({ suite: valid.suite, outputs: rec.outputs, grades: rec.grades });
    if (!report.nano || !report.cloud) throw new Error(`Fit map: sample "${sample.id}" is missing a side's summary`);
    if (!isFitGroup(rec.verdict)) throw new Error(`Fit map: sample "${sample.id}" has verdict ${rec.verdict}, which has no group`);
    const gap = report.nano.score - report.cloud.score;
    return {
      id: sample.id,
      name: sample.name,
      taskType: sample.taskType,
      caseCount: rec.suite.cases.length,
      nanoScore: report.nano.score,
      cloudScore: report.cloud.score,
      gap,
      gapLabel: formatGap(gap),
      verdict: rec.verdict,
    };
  });
}

/**
 * The rows split into the three verdict groups, always all three and always in the same order. Within a group the
 * rows run from the highest Nano score down; the sort is stable, so ties keep the order the rows were given in.
 */
export function fitMapGroups(rows: FitMapRow[] = fitMapRows()): FitMapGroup[] {
  return GROUPS.map(({ verdict, heading }) => ({
    verdict,
    heading,
    rows: rows.filter((r) => r.verdict === verdict).sort((a, b) => b.nanoScore - a.nanoScore),
  }));
}
