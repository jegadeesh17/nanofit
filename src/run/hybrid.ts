import type { CaseOutput, HybridMode, ModelClient } from '../models/types';
import type { VerdictKind } from '../report/types';
import type { Suite, ValidSuite } from '../suite/types';
import { composePrompt } from '../suite/validate';

export type { HybridMode } from '../models/types';

export interface HybridCell {
  status: 'queued' | 'running' | 'final';
  output: CaseOutput | null;
}

export interface HybridState {
  status: 'idle' | 'running' | 'done';
  mode: HybridMode | null;
  /** Signature (prompt, schema, cases) of the suite that was tested. */
  suiteKey: string | null;
  /** One per case, in case order. */
  cells: HybridCell[];
  /** Shows "Cloud limit reached, try again in a minute". */
  quotaHit: boolean;
}

export type SourceTag = 'On-device' | 'Cloud' | 'Cloud fallback' | 'Source unknown';

export type HybridEvent =
  | { type: 'call-start'; caseIndex: number }
  | { type: 'call-end'; caseIndex: number; output: CaseOutput }
  | { type: 'quota-hit' };

export type HybridAction =
  | { type: 'start'; mode: HybridMode; suiteKey: string; caseCount: number }
  | HybridEvent
  | { type: 'clear' };

export const initialHybridState: HybridState = { status: 'idle', mode: null, suiteKey: null, cells: [], quotaHit: false };

/** Identifies a suite by what a run depends on, so a test can be matched to the suite on screen. */
export const suiteSignature = (s: Pick<Suite, 'prompt' | 'schemaText' | 'cases'>): string =>
  JSON.stringify([s.prompt, s.schemaText, s.cases.map((c) => [c.input, c.expected])]);

/** `PREFER_ON_DEVICE` tries the device first; every other verdict, including no verdict, tries the cloud first. */
export function hybridModeFor(verdict: VerdictKind): HybridMode {
  return verdict === 'PREFER_ON_DEVICE' ? 'prefer_on_device' : 'prefer_in_cloud';
}

export function hybridReducer(state: HybridState, action: HybridAction): HybridState {
  if (action.type === 'start') {
    return {
      status: 'running',
      mode: action.mode,
      suiteKey: action.suiteKey,
      cells: Array.from({ length: action.caseCount }, () => ({ status: 'queued', output: null })),
      quotaHit: false,
    };
  }
  if (action.type === 'clear') return initialHybridState;
  // Events from a test that was cleared must not bring it back.
  if (state.status === 'idle') return state;
  if (action.type === 'quota-hit') return { ...state, quotaHit: true };

  const cells = state.cells.map((cell, i): HybridCell => {
    if (i !== action.caseIndex) return cell;
    return action.type === 'call-start' ? { status: 'running', output: null } : { status: 'final', output: action.output };
  });
  const finished = cells.length > 0 && cells.every((c) => c.status === 'final');
  return { ...state, cells, status: finished ? 'done' : 'running' };
}

export interface HybridRunOptions {
  mode: HybridMode;
  timeoutMs: number;
  abandonedCallPolicy: 'continue' | 'wait-for-settle';
  settleCapMs: number;
  signal?: AbortSignal;
  onEvent: (e: HybridEvent) => void;
}

const quotaSkipped = (): CaseOutput => ({
  status: 'quota',
  text: null,
  parsed: undefined,
  latencyMs: null,
  source: null,
  message: 'Limit reached',
});

/**
 * One hybrid call per case, in case order, each awaited before the next starts. Pacing belongs to the client.
 * After the first quota answer the remaining cases get a quota output with no call. An abort stops the test and
 * leaves the cases not yet reached queued. Returns the outputs of the cases that were reached.
 */
export async function runHybrid(
  suite: ValidSuite,
  deps: { client: ModelClient; nanoReady: boolean },
  opts: HybridRunOptions,
): Promise<CaseOutput[]> {
  const outputs: CaseOutput[] = [];
  let quotaHit = false;

  for (let caseIndex = 0; caseIndex < suite.cases.length; caseIndex++) {
    if (opts.signal?.aborted) break;
    const input = (suite.cases[caseIndex] as { input: string }).input;
    opts.onEvent({ type: 'call-start', caseIndex });

    let output: CaseOutput;
    if (quotaHit) {
      output = quotaSkipped();
    } else {
      if (opts.abandonedCallPolicy === 'wait-for-settle') await deps.client.idle(opts.settleCapMs);
      output = await deps.client.generateHybrid({
        mode: opts.mode,
        text: composePrompt(suite.prompt, input),
        schema: suite.schema,
        nanoReady: deps.nanoReady,
        timeoutMs: opts.timeoutMs,
        signal: opts.signal,
      });
      if (output.status === 'quota') {
        quotaHit = true;
        opts.onEvent({ type: 'quota-hit' });
      }
    }
    outputs.push(output);
    opts.onEvent({ type: 'call-end', caseIndex, output });
  }
  return outputs;
}
