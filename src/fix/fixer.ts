import { CONFIG } from '../config';
import { answerValue, validateSuite } from '../suite/validate';
import type { CaseOutput, ModelClient } from '../models/types';
import type { FailedCase } from '../report/types';
import type { JsonSchema, ValidSuite } from '../suite/types';

/** First line of every fix request; the scripted model keys on it. */
export const FIX_INTRO = 'You improve prompts for a small on-device language model.';

export const FIX_SCHEMA: JsonSchema = {
  type: 'object',
  properties: { prompt: { type: 'string' } },
  required: ['prompt'],
};

export type FixResult =
  | { status: 'ok'; prompt: string }
  | { status: 'quota' | 'offline' | 'invalid' | 'error'; message: string };

function shown(o: CaseOutput): string {
  return o.status === 'ok' || o.status === 'invalid' ? answerValue(o) : `(${o.status})`;
}

/** A case the small model already answers correctly. */
export interface PassingCase {
  input: string;
  expected: string;
}

export function buildFixPrompt(suite: ValidSuite, nanoFailures: FailedCase[], nanoPasses: PassingCase[]): string {
  const examples = nanoFailures.map((f) => ({ input: f.input, expected: f.expected, nano_answer: shown(f.nano.output) }));
  const kept = nanoPasses.map((p) => ({ input: p.input, expected: p.expected }));
  return [
    FIX_INTRO,
    'Rewrite the prompt below so the small model answers the failed examples correctly. Keep the task, the output format and the schema unchanged. Keep the prompt short and put the decision rules first. Do not change behaviour on the correct examples. Add explicit rules that separate easily confused answers.',
    `Prompt:\n${suite.prompt}`,
    `Failed examples:\n${JSON.stringify(examples, null, 1)}`,
    ...(kept.length > 0
      ? [`Examples the small model already answers correctly (these must stay correct):\n${JSON.stringify(kept, null, 1)}`]
      : []),
    'Return JSON: {"prompt": "<the rewritten prompt>"}.',
  ].join('\n\n');
}

/** One cloud call that rewrites the prompt from the Nano failures, keeping the Nano passes correct. */
export async function suggestFix(
  input: { suite: ValidSuite; nanoFailures: FailedCase[]; nanoPasses: PassingCase[] },
  deps: { client: ModelClient },
): Promise<FixResult> {
  const reply = await deps.client.generate({
    side: 'cloud',
    purpose: 'fix',
    text: buildFixPrompt(input.suite, input.nanoFailures, input.nanoPasses),
    schema: FIX_SCHEMA,
    timeoutMs: CONFIG.fixTimeoutMs,
  });
  if (reply.status === 'quota') return { status: 'quota', message: reply.message ?? 'Cloud limit reached' };
  if (reply.status === 'offline') return { status: 'offline', message: 'Needs a connection' };
  if (reply.status !== 'ok') return { status: reply.status === 'invalid' ? 'invalid' : 'error', message: reply.message ?? 'The fix request failed' };

  const rewritten = (reply.parsed as { prompt?: unknown } | undefined)?.prompt;
  if (typeof rewritten !== 'string' || rewritten.trim() === '') {
    return { status: 'invalid', message: 'The cloud model returned an empty prompt' };
  }
  const { id, name, schemaText, cases } = input.suite;
  if (!validateSuite({ id, name, prompt: rewritten, schemaText, cases }).ok) {
    return { status: 'invalid', message: 'The rewritten prompt makes the suite invalid' };
  }
  return { status: 'ok', prompt: rewritten };
}
