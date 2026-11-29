import type { FixStatus, RunPhase } from './reducer';

export type StageId = 'setup' | 'run' | 'results' | 'fix' | 'use';

export const STAGES: { id: StageId; label: string }[] = [
  { id: 'setup', label: 'Set up' },
  { id: 'run', label: 'Run' },
  { id: 'results', label: 'Results' },
  { id: 'fix', label: 'Fix' },
  { id: 'use', label: 'Use it' },
];

export const stageIndex = (id: StageId) => STAGES.findIndex((s) => s.id === id);

export interface StageInput {
  phase: RunPhase;
  /** The results on screen belong to an earlier version of the suite. */
  stale: boolean;
  fix: FixStatus;
}

/**
 * The stage the visitor is in, derived from what the app is doing.
 * An unedited recorded replay is a finished result, so Results is reachable without a run (AC-40);
 * an edited suite is set-up work again, and the live run moves the bar on by itself.
 */
export function currentStage({ phase, stale, fix }: StageInput): StageId {
  if (fix !== 'idle') return fix === 'kept' ? 'use' : 'fix';
  if (phase === 'warming' || phase === 'running') return 'run';
  if (phase === 'grading') return 'results';
  if (phase === 'done' && !stale) return 'results';
  return 'setup';
}
