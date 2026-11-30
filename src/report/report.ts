import { CONFIG, type VerdictThresholds } from '../config';
import type { Grade } from '../grade/types';
import type { CaseOutput, Side } from '../models/types';
import type { ValidSuite } from '../suite/types';
import { median } from './median';
import { countRan } from './ran';
import type { FailedCase, Report, SideSummary, Verdict } from './types';

export function caseCountCaveat(n: number): string {
  return `Based on ${n} ${n === 1 ? 'case' : 'cases'}; answers can vary between runs, so treat as a hint, not a benchmark`;
}

export function summarizeSide(outputs: CaseOutput[], grades: Grade[]): SideSummary {
  const total = outputs.length;
  const passed = grades.filter((g) => g.result === 'pass').length;
  const answered = outputs.filter((o) => (o.status === 'ok' || o.status === 'invalid') && o.latencyMs !== null);
  const latencies = answered.map((o) => o.latencyMs as number);
  return {
    score: total === 0 ? 0 : Math.round((100 * passed) / total),
    passed,
    total,
    ran: countRan(outputs),
    medianLatencyMs: median(latencies),
    latencyCount: latencies.length,
  };
}

function cloudPhrase(cloud: SideSummary | null, caseCount: number): string {
  if (cloud === null) return 'cloud comparison missing';
  if (cloud.ran < caseCount) return `cloud ${cloud.score}%, ran ${cloud.ran} of ${caseCount} cases`;
  return `cloud ${cloud.score}%`;
}

/** How many of one side's answers show "Not graded", split by why. */
export interface NotGradedCounts {
  offline: number;
  incomplete: number;
}

const NO_UNGRADED: NotGradedCounts = { offline: 0, incomplete: 0 };

/** One clause per cause, with the count: "Nano's 4 answers were not graded (offline)". Empty when every answer was graded. */
export function notGradedClauses(counts: NotGradedCounts, owner: 'Nano' | 'Cloud' = 'Nano'): string[] {
  const clause = (n: number, cause: string) => `${owner}'s ${n} ${n === 1 ? 'answer was' : 'answers were'} not graded (${cause}).`;
  const out: string[] = [];
  if (counts.offline > 0) out.push(clause(counts.offline, 'offline'));
  if (counts.incomplete > 0) out.push(clause(counts.incomplete, 'grading incomplete'));
  return out;
}

/** Answers of one side that were given but not graded. Offline is its own cause; every other grading failure is "grading incomplete". */
export function countNotGraded(outputs: CaseOutput[], grades: Grade[]): NotGradedCounts {
  const counts = { offline: 0, incomplete: 0 };
  outputs.forEach((o, i) => {
    const g = grades[i];
    if (o.status !== 'ok' || g?.result !== 'not-graded') return;
    if (g.why === 'offline') counts.offline += 1;
    else counts.incomplete += 1;
  });
  return counts;
}

export function computeVerdict(
  nano: SideSummary | null,
  cloud: SideSummary | null,
  caseCount: number,
  t: VerdictThresholds = CONFIG.verdict,
  notGraded: NotGradedCounts = NO_UNGRADED,
  cloudNotGraded: NotGradedCounts = NO_UNGRADED,
): Verdict {
  const caveat = caseCountCaveat(caseCount);
  if (nano === null) {
    return { kind: 'CANT_MEASURE', reason: 'Nano is not available on this device.', caveat, highlightFix: false };
  }
  const base = [`Nano passed ${nano.score}% (${cloudPhrase(cloud, caseCount)}).`, ...notGradedClauses(notGraded), ...notGradedClauses(cloudNotGraded, 'Cloud')].join(' ');
  if (nano.score >= t.preferOnDeviceMin) {
    return { kind: 'PREFER_ON_DEVICE', reason: base, caveat, highlightFix: false };
  }
  if (nano.score >= t.borderlineMin) {
    return { kind: 'BORDERLINE', reason: `${base} Try Suggest a fix.`, caveat, highlightFix: true };
  }
  return { kind: 'PREFER_IN_CLOUD', reason: base, caveat, highlightFix: false };
}

export function buildReport(
  input: {
    suite: ValidSuite;
    outputs: Record<Side, CaseOutput[]>;
    grades: Record<Side, Grade[]>;
    cloudBaseline?: SideSummary | null;
  },
  t: VerdictThresholds = CONFIG.verdict,
): Report {
  const { suite, outputs, grades } = input;
  const nanoAllUnavailable = outputs.nano.length > 0 && outputs.nano.every((o) => o.status === 'unavailable');
  const nano = nanoAllUnavailable ? null : summarizeSide(outputs.nano, grades.nano);

  const cloudOwn = summarizeSide(outputs.cloud, grades.cloud);
  const cloud = input.cloudBaseline !== undefined ? input.cloudBaseline : cloudOwn.ran === 0 ? null : cloudOwn;

  const notPass = (g: Grade | undefined) => g === undefined || g.result !== 'pass';
  const failures: FailedCase[] = [];
  suite.cases.forEach((c, caseIndex) => {
    const nanoOut = outputs.nano[caseIndex];
    const cloudOut = outputs.cloud[caseIndex];
    const nanoGrade = grades.nano[caseIndex];
    const cloudGrade = grades.cloud[caseIndex];
    if (!nanoOut || !cloudOut) return;
    if (notPass(nanoGrade) || notPass(cloudGrade)) {
      failures.push({
        caseIndex,
        input: c.input,
        expected: c.expected,
        nano: { output: nanoOut, grade: nanoGrade ?? { result: 'fail' } },
        cloud: { output: cloudOut, grade: cloudGrade ?? { result: 'fail' } },
      });
    }
  });

  const gradingIncomplete = [...grades.nano, ...grades.cloud].some((g) => g.result === 'not-graded');
  return {
    nano,
    cloud,
    failures,
    gradingIncomplete,
    verdict: computeVerdict(nano, cloud, suite.cases.length, t, countNotGraded(outputs.nano, grades.nano), countNotGraded(outputs.cloud, grades.cloud)),
  };
}
