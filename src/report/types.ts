import type { Grade } from '../grade/types';
import type { CaseOutput } from '../models/types';

export interface SideSummary {
  /** Math.round(100 * passed / total), whole number. */
  score: number;
  passed: number;
  total: number;
  /** Cases that produced output (ok or invalid). */
  ran: number;
  medianLatencyMs: number | null;
  latencyCount: number;
}

export type VerdictKind = 'PREFER_ON_DEVICE' | 'BORDERLINE' | 'PREFER_IN_CLOUD' | 'CANT_MEASURE';

export interface Verdict {
  kind: VerdictKind;
  reason: string;
  caveat: string;
  highlightFix: boolean;
}

export interface FailedCase {
  caseIndex: number;
  input: string;
  expected: string;
  nano: { output: CaseOutput; grade: Grade };
  cloud: { output: CaseOutput; grade: Grade };
}

export interface Report {
  /** Null when every Nano cell is 'unavailable'. */
  nano: SideSummary | null;
  /** Null when no cloud cell produced output (all offline or quota). */
  cloud: SideSummary | null;
  failures: FailedCase[];
  /** AC-18 message. */
  gradingIncomplete: boolean;
  verdict: Verdict;
}
