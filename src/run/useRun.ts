import { useCallback, useEffect, useLayoutEffect, useMemo, useReducer, useRef } from 'react';
import type { DeviceProbe } from '../device/types';
import type { CaseOutput, ModelClient, Side } from '../models/types';
import { buildReport } from '../report/report';
import type { Report } from '../report/types';
import type { Recording } from '../samples/types';
import type { Suite, ValidSuite } from '../suite/types';
import { initialRunState, runReducer, type Cell, type RunState } from './reducer';
import type { RunOptions } from './runner';
import { openRecording, requestFix, rerunNano, retryGrading, startLiveRun, type SessionDeps } from './session';

export interface RunEnv {
  client: ModelClient;
  probe: Pick<DeviceProbe, 'warmUp'>;
  nanoReady: boolean;
  options: RunOptions;
  minGradingMs?: number;
  prepare?: (suite: Suite) => void;
}

export interface RunView {
  /** What the gauges show: the re-run replaces the Nano side while a re-run exists. */
  cells: Record<Side, Cell[]>;
  grades: Record<Side, import('../grade/types').Grade[] | null>;
  /** The report of the original run. */
  report: Report | null;
  /** The report after a Nano re-run was graded, with the original cloud score. */
  reportAfter: Report | null;
  /** What the verdict shows. */
  shown: Report | null;
}

function outputs(cells: Cell[]): CaseOutput[] {
  return cells.map((c) => c.output as CaseOutput);
}

/** The single owner of run state. Components read `state` and `view` and call `actions`. */
export function useRun(env: RunEnv) {
  const [state, dispatch] = useReducer(runReducer, initialRunState);
  const stateRef = useRef<RunState>(state);
  const envRef = useRef(env);
  const warmRef = useRef(false);
  const abortRef = useRef<AbortController | null>(null);

  // Layout effect: the refs must be current before any click handler can run.
  useLayoutEffect(() => {
    stateRef.current = state;
    envRef.current = env;
  });
  useEffect(() => () => abortRef.current?.abort(), []);

  const deps = useCallback((): SessionDeps => {
    const e = envRef.current;
    abortRef.current = new AbortController();
    return {
      client: e.client,
      dispatch,
      getState: () => stateRef.current,
      warmUp: async () => {
        const ms = await e.probe.warmUp();
        warmRef.current = true;
        return ms;
      },
      isWarm: () => warmRef.current,
      nanoReady: e.nanoReady,
      options: e.options,
      minGradingMs: e.minGradingMs,
      prepare: e.prepare,
      signal: abortRef.current.signal,
    };
  }, []);

  const actions = useMemo(
    () => ({
      run: (suite: ValidSuite) => startLiveRun(suite, deps()),
      openRecording: (rec: Recording, suite: ValidSuite) => openRecording(rec, suite, dispatch),
      retryGrading: () => retryGrading(deps()),
      suggestFix: () => requestFix(deps()),
      rerunNano: () => rerunNano(deps()),
      keepFix: () => dispatch({ type: 'fix-keep' }),
      discardFix: () => dispatch({ type: 'fix-discard' }),
      reset: () => {
        abortRef.current?.abort();
        dispatch({ type: 'reset' });
      },
    }),
    [deps],
  );

  const view = useMemo<RunView>(() => {
    const { suite, grades, fix } = state;
    const rerunActive = fix.rerun !== null && ['warming', 'rerunning', 'grading', 'done', 'kept'].includes(fix.status);
    const cells: Record<Side, Cell[]> = { nano: rerunActive && fix.rerun ? fix.rerun.cells : state.cells.nano, cloud: state.cells.cloud };

    const report =
      suite && grades && state.phase === 'done'
        ? buildReport({ suite, outputs: { nano: outputs(state.cells.nano), cloud: outputs(state.cells.cloud) }, grades })
        : null;

    const reRunGrades = fix.rerun?.grades ?? null;
    const reportAfter =
      suite && report && grades && fix.rerun && reRunGrades && (fix.status === 'done' || fix.status === 'kept')
        ? buildReport({
            suite,
            outputs: { nano: outputs(fix.rerun.cells), cloud: outputs(state.cells.cloud) },
            grades: { nano: reRunGrades, cloud: grades.cloud },
            cloudBaseline: report.cloud,
          })
        : null;

    return {
      cells,
      grades: { nano: rerunActive ? reRunGrades : (grades?.nano ?? null), cloud: grades?.cloud ?? null },
      report,
      reportAfter,
      shown: reportAfter ?? report,
    };
  }, [state]);

  return { state, view, actions };
}
