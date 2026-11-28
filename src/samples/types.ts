import type { Grade } from '../grade/types';
import type { CaseOutput, Side } from '../models/types';
import type { VerdictKind } from '../report/types';
import type { Suite } from '../suite/types';

export interface Recording {
  formatVersion: 1;
  suite: Suite;
  /** Present for runs measured on a real machine. */
  recordedOn?: { chromeVersion: string; date: string };
  /** Present for illustrative data that was never measured. Shown wherever the sample appears. */
  synthetic?: { note: string };
  /** One-time Nano warm-up in the recorded run, excluded from every latency. */
  warmupMs?: number;
  outputs: Record<Side, CaseOutput[]>;
  grades: Record<Side, Grade[]>;
  /** What the run showed when it was recorded. */
  verdict: VerdictKind;
}
