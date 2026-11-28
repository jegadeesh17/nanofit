import { CONFIG } from '../config';
import type { CaseOutput, ModelClient, Side } from '../models/types';
import { composePrompt } from '../suite/validate';
import type { ValidSuite } from '../suite/types';

export interface RunOptions {
  nanoTimeoutMs: number;
  cloudTimeoutMs: number;
  abandonedCallPolicy: 'continue' | 'wait-for-settle';
  settleCapMs: number;
}

export type RunEvent =
  | { type: 'call-start'; caseIndex: number; side: Side }
  | { type: 'call-end'; caseIndex: number; side: Side; output: CaseOutput }
  | { type: 'quota-hit' };

export const DEFAULT_RUN_OPTIONS: RunOptions = {
  nanoTimeoutMs: CONFIG.nanoTimeoutMs,
  cloudTimeoutMs: CONFIG.cloudTimeoutMs,
  abandonedCallPolicy: CONFIG.abandonedCallPolicy,
  settleCapMs: CONFIG.settleCapMs,
};

const skipped = (status: CaseOutput['status'], message: string): CaseOutput => ({
  status,
  text: null,
  parsed: undefined,
  latencyMs: null,
  source: null,
  message,
});

/**
 * Runs the cases in strict order: Nano case 1, cloud case 1, Nano case 2, and
 * so on. Each call is awaited before the next starts. A failed call never
 * stops the run; after the first cloud quota error the remaining cloud cells
 * are skipped without a call and Nano keeps going.
 */
export async function runCases(
  suite: ValidSuite,
  deps: { client: ModelClient; nanoReady: boolean },
  opts: RunOptions & { sides: Side[]; onEvent: (e: RunEvent) => void; signal?: AbortSignal; prompt?: string },
): Promise<Record<Side, CaseOutput[]>> {
  const outputs: Record<Side, CaseOutput[]> = { nano: [], cloud: [] };
  let cloudQuotaHit = false;
  const prompt = opts.prompt ?? suite.prompt;

  for (let caseIndex = 0; caseIndex < suite.cases.length; caseIndex++) {
    const input = (suite.cases[caseIndex] as { input: string }).input;
    for (const side of opts.sides) {
      if (opts.signal?.aborted) {
        outputs[side].push(skipped('error', 'Cancelled'));
        continue;
      }
      opts.onEvent({ type: 'call-start', caseIndex, side });

      let output: CaseOutput;
      if (side === 'nano' && !deps.nanoReady) {
        output = skipped('unavailable', 'Not available');
      } else if (side === 'cloud' && cloudQuotaHit) {
        output = skipped('quota', 'Limit reached');
      } else {
        if (opts.abandonedCallPolicy === 'wait-for-settle') await deps.client.idle(opts.settleCapMs);
        output = await deps.client.generate({
          side,
          purpose: 'case',
          text: composePrompt(prompt, input),
          schema: suite.schema,
          timeoutMs: side === 'nano' ? opts.nanoTimeoutMs : opts.cloudTimeoutMs,
          signal: opts.signal,
        });
        if (side === 'cloud' && output.status === 'quota' && !cloudQuotaHit) {
          cloudQuotaHit = true;
          opts.onEvent({ type: 'quota-hit' });
        }
      }
      outputs[side].push(output);
      opts.onEvent({ type: 'call-end', caseIndex, side, output });
    }
  }
  return outputs;
}
