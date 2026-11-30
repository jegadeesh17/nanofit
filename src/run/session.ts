import type { Dispatch } from 'react';
import { grade } from '../grade/grader';
import { suggestFix } from '../fix/fixer';
import type { CaseOutput, ModelClient, Side } from '../models/types';
import { buildReport, summarizeSide } from '../report/report';
import type { Recording } from '../samples/types';
import type { Suite, ValidSuite } from '../suite/types';
import type { RunAction, RunState } from './reducer';
import { runCases, type RunOptions } from './runner';

/** Everything a session step needs; each step dispatches reducer actions and returns when the state is final. */
export interface SessionDeps {
  client: ModelClient;
  dispatch: Dispatch<RunAction>;
  getState: () => RunState;
  /** Untimed first Nano call; resolves with how long it took. */
  warmUp: () => Promise<number>;
  /** True once Nano has been warmed up in this page session. */
  isWarm: () => boolean;
  nanoReady: boolean;
  options: RunOptions;
  /** Shortest time the grading phase stays visible, so an instant local grade is still seen. */
  minGradingMs?: number;
  /** Lets the scripted model see an authored suite before a run. */
  prepare?: (suite: Suite) => void;
  signal?: AbortSignal;
}

const pause = (ms = 0) => (ms > 0 ? new Promise<void>((r) => setTimeout(r, ms)) : Promise.resolve());

function outputsOf(state: RunState): Record<Side, CaseOutput[]> {
  const pick = (side: Side) => state.cells[side].map((c) => c.output as CaseOutput);
  return { nano: pick('nano'), cloud: pick('cloud') };
}

export function openRecording(rec: Recording, suite: ValidSuite, dispatch: Dispatch<RunAction>): void {
  dispatch({ type: 'open-recording', recording: rec, suite });
}

/** Run, then grade, then report. */
export async function startLiveRun(suite: ValidSuite, deps: SessionDeps): Promise<void> {
  const { dispatch, client } = deps;
  deps.prepare?.(suite);
  const warming = deps.nanoReady && !deps.isWarm();
  dispatch({ type: 'run-start', suite, warming });

  if (warming) {
    try {
      dispatch({ type: 'warmup-done', ms: await deps.warmUp() });
    } catch {
      // A failed warm-up shows up on the first Nano call, with its own status.
      dispatch({ type: 'warmup-done', ms: 0 });
    }
  }

  const outputs = await runCases(suite, { client, nanoReady: deps.nanoReady }, {
    ...deps.options,
    sides: ['nano', 'cloud'],
    onEvent: (event) => dispatch({ type: 'event', event }),
    signal: deps.signal,
  });
  if (deps.signal?.aborted) return;

  dispatch({ type: 'grading-start' });
  const [result] = await Promise.all([grade({ suite, outputs }, { client }), pause(deps.minGradingMs)]);
  if (deps.signal?.aborted) return;
  dispatch({ type: 'graded', grades: result.grades, judge: result.judge });
}

/** Grade the outputs already on screen again, after a failed grading call. */
export async function retryGrading(deps: SessionDeps): Promise<void> {
  const state = deps.getState();
  if (!state.suite) return;
  deps.dispatch({ type: 'grading-start' });
  const result = await grade({ suite: state.suite, outputs: outputsOf(state) }, { client: deps.client });
  if (deps.signal?.aborted) return;
  deps.dispatch({ type: 'graded', grades: result.grades, judge: result.judge });
}

function currentReport(state: RunState) {
  if (!state.suite || !state.grades) return null;
  return buildReport({ suite: state.suite, outputs: outputsOf(state), grades: state.grades });
}

/** One cloud call that rewrites the prompt from the Nano failures. */
export async function requestFix(deps: SessionDeps): Promise<void> {
  const state = deps.getState();
  const report = currentReport(state);
  if (!state.suite || !report) return;
  const nanoFailures = report.failures.filter((f) => f.nano.grade.result !== 'pass');
  const nanoPasses = state.suite.cases
    .filter((_, i) => state.grades?.nano?.[i]?.result === 'pass')
    .map(({ input, expected }) => ({ input, expected }));
  deps.dispatch({ type: 'fix-requesting' });
  const result = await suggestFix({ suite: state.suite, nanoFailures, nanoPasses }, { client: deps.client });
  if (deps.signal?.aborted) return;
  if (result.status === 'ok') deps.dispatch({ type: 'fix-proposed', prompt: result.prompt });
  else if (result.status === 'quota' || result.status === 'offline') {
    deps.dispatch({ type: 'fix-failed', status: result.status, message: result.message });
  } else deps.dispatch({ type: 'fix-failed', status: 'error', message: result.message });
}

/** Runs only Nano, on the same cases, with the rewritten prompt; then grades only the Nano answers. */
export async function rerunNano(deps: SessionDeps): Promise<void> {
  const state = deps.getState();
  const prompt = state.fix.prompt;
  if (!state.suite || !state.grades || prompt === null) return;
  const nanoBefore = summarizeSide(outputsOf(state).nano, state.grades.nano);

  const warming = deps.nanoReady && !deps.isWarm();
  deps.dispatch({ type: 'rerun-start', nanoBefore, warming });
  if (warming) {
    try {
      await deps.warmUp();
    } catch {
      // See startLiveRun.
    }
    deps.dispatch({ type: 'rerun-warmed' });
  }

  const outputs = await runCases(state.suite, { client: deps.client, nanoReady: deps.nanoReady }, {
    ...deps.options,
    sides: ['nano'],
    prompt,
    onEvent: (event) => deps.dispatch({ type: 'rerun-event', event }),
    signal: deps.signal,
  });
  if (deps.signal?.aborted) return;

  deps.dispatch({ type: 'rerun-grading' });
  const [result] = await Promise.all([
    grade({ suite: state.suite, outputs: { nano: outputs.nano } }, { client: deps.client }),
    pause(deps.minGradingMs),
  ]);
  if (deps.signal?.aborted) return;
  deps.dispatch({
    type: 'rerun-graded',
    grades: result.grades.nano ?? [],
    judge: result.judge,
  });
}
