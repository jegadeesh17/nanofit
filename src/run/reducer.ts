import type { Grade } from '../grade/types';
import type { JudgeOutcome } from '../grade/grader';
import type { CaseOutput, Side } from '../models/types';
import type { SideSummary } from '../report/types';
import type { Recording } from '../samples/types';
import type { ValidSuite } from '../suite/types';
import type { RunEvent } from './runner';

export interface Cell {
  status: 'queued' | 'running' | 'final';
  output: CaseOutput | null;
}

export type RunPhase = 'idle' | 'warming' | 'running' | 'grading' | 'done';

export type FixStatus =
  | 'idle'
  | 'requesting'
  | 'proposed'
  | 'warming'
  | 'rerunning'
  | 'grading'
  | 'done'
  | 'kept'
  | 'quota'
  | 'offline'
  | 'error';

export interface FixState {
  status: FixStatus;
  /** The rewritten prompt. */
  prompt: string | null;
  message: string | null;
  rerun: { cells: Cell[]; grades: Grade[] | null; judge: JudgeOutcome | null } | null;
  /** Nano summary from before the re-run. */
  nanoBefore: SideSummary | null;
}

export interface RunState {
  mode: 'live' | 'replay';
  phase: RunPhase;
  /** The suite the displayed results belong to. */
  suite: ValidSuite | null;
  cells: Record<Side, Cell[]>;
  grades: Record<Side, Grade[]> | null;
  quotaHit: boolean;
  judge: JudgeOutcome | null;
  /** Untimed Nano warm-up, when one ran or was recorded. */
  warmupMs: number | null;
  /** Provenance of replayed data. */
  recording: Pick<Recording, 'recordedOn' | 'synthetic'> | null;
  fix: FixState;
}

export const IDLE_FIX: FixState = { status: 'idle', prompt: null, message: null, rerun: null, nanoBefore: null };

export const initialRunState: RunState = {
  mode: 'live',
  phase: 'idle',
  suite: null,
  cells: { nano: [], cloud: [] },
  grades: null,
  quotaHit: false,
  judge: null,
  warmupMs: null,
  recording: null,
  fix: IDLE_FIX,
};

export type RunAction =
  | { type: 'reset' }
  | { type: 'open-recording'; recording: Recording; suite: ValidSuite }
  | { type: 'run-start'; suite: ValidSuite; warming: boolean }
  | { type: 'warmup-done'; ms: number }
  | { type: 'event'; event: RunEvent }
  | { type: 'grading-start' }
  | { type: 'graded'; grades: Partial<Record<Side, Grade[]>>; judge: JudgeOutcome }
  | { type: 'fix-requesting' }
  | { type: 'fix-proposed'; prompt: string }
  | { type: 'fix-failed'; status: 'quota' | 'offline' | 'error'; message: string }
  | { type: 'rerun-start'; nanoBefore: SideSummary; warming: boolean }
  | { type: 'rerun-warmed' }
  | { type: 'rerun-event'; event: RunEvent }
  | { type: 'rerun-grading' }
  | { type: 'rerun-graded'; grades: Grade[]; judge: JudgeOutcome }
  | { type: 'fix-keep' }
  | { type: 'fix-discard' };

const queued = (n: number): Cell[] => Array.from({ length: n }, () => ({ status: 'queued', output: null }));
const finals = (outputs: CaseOutput[]): Cell[] => outputs.map((output) => ({ status: 'final', output }));

function applyEvent(cells: Cell[], event: RunEvent): Cell[] {
  if (event.type === 'quota-hit') return cells;
  return cells.map((cell, i) => {
    if (i !== event.caseIndex) return cell;
    return event.type === 'call-start'
      ? { status: 'running', output: null }
      : { status: 'final', output: event.output };
  });
}

export function runReducer(state: RunState, action: RunAction): RunState {
  switch (action.type) {
    case 'reset':
      return initialRunState;

    case 'open-recording': {
      const { recording, suite } = action;
      return {
        ...initialRunState,
        mode: 'replay',
        phase: 'done',
        suite,
        cells: { nano: finals(recording.outputs.nano), cloud: finals(recording.outputs.cloud) },
        grades: recording.grades,
        judge: suite.exactMatch ? 'not-needed' : 'ok',
        warmupMs: recording.warmupMs ?? null,
        recording: { recordedOn: recording.recordedOn, synthetic: recording.synthetic },
      };
    }

    case 'run-start': {
      const n = action.suite.cases.length;
      return {
        ...initialRunState,
        mode: 'live',
        phase: action.warming ? 'warming' : 'running',
        suite: action.suite,
        cells: { nano: queued(n), cloud: queued(n) },
      };
    }

    case 'warmup-done':
      return { ...state, phase: 'running', warmupMs: action.ms };

    case 'event': {
      const { event } = action;
      if (event.type === 'quota-hit') return { ...state, quotaHit: true };
      const side = event.side;
      return { ...state, cells: { ...state.cells, [side]: applyEvent(state.cells[side], event) } };
    }

    case 'grading-start':
      return { ...state, phase: 'grading' };

    case 'graded': {
      if (!state.suite) return state;
      const fill = (side: Side): Grade[] =>
        action.grades[side] ?? state.grades?.[side] ?? state.cells[side].map((): Grade => ({ result: 'fail' }));
      return {
        ...state,
        phase: 'done',
        grades: { nano: fill('nano'), cloud: fill('cloud') },
        judge: action.judge,
      };
    }

    case 'fix-requesting':
      return { ...state, fix: { ...IDLE_FIX, status: 'requesting' } };

    case 'fix-proposed':
      return { ...state, fix: { ...IDLE_FIX, status: 'proposed', prompt: action.prompt } };

    case 'fix-failed':
      return { ...state, fix: { ...IDLE_FIX, status: action.status, message: action.message } };

    case 'rerun-start': {
      const n = state.suite?.cases.length ?? 0;
      return {
        ...state,
        fix: {
          ...state.fix,
          status: action.warming ? 'warming' : 'rerunning',
          message: null,
          nanoBefore: action.nanoBefore,
          rerun: { cells: queued(n), grades: null, judge: null },
        },
      };
    }

    case 'rerun-warmed':
      return { ...state, fix: { ...state.fix, status: 'rerunning' } };

    case 'rerun-event': {
      const rerun = state.fix.rerun;
      if (!rerun || action.event.type === 'quota-hit') return state;
      return { ...state, fix: { ...state.fix, rerun: { ...rerun, cells: applyEvent(rerun.cells, action.event) } } };
    }

    case 'rerun-grading':
      return { ...state, fix: { ...state.fix, status: 'grading' } };

    case 'rerun-graded': {
      const rerun = state.fix.rerun;
      if (!rerun) return state;
      return {
        ...state,
        fix: { ...state.fix, status: 'done', rerun: { ...rerun, grades: action.grades, judge: action.judge } },
      };
    }

    case 'fix-keep':
      return {
        ...state,
        suite: state.suite && state.fix.prompt !== null ? { ...state.suite, prompt: state.fix.prompt } : state.suite,
        fix: { ...state.fix, status: 'kept' },
      };

    case 'fix-discard':
      return { ...state, fix: IDLE_FIX };
  }
}
