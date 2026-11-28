import { CONFIG } from '../config';
import type { CaseOutput, ModelClient, Side } from '../models/types';
import { answerValue } from '../suite/validate';
import type { ValidSuite } from '../suite/types';
import { buildJudgePrompt, JUDGE_SCHEMA, type JudgeItem } from './judgePrompt';
import type { Grade, NotGradedWhy } from './types';

export type JudgeOutcome = 'not-needed' | 'ok' | 'incomplete' | 'quota' | 'offline' | 'error';

export interface GradeResult {
  grades: Partial<Record<Side, Grade[]>>;
  method: 'exact' | 'judge';
  judge: JudgeOutcome;
}

const norm = (s: string) => s.trim().toLowerCase();

function gradeExact(suite: ValidSuite, outputs: CaseOutput[]): Grade[] {
  return outputs.map((o, i) => {
    if (o.status !== 'ok') return { result: 'fail' };
    return norm(answerValue(o)) === norm(suite.cases[i]?.expected ?? '') ? { result: 'pass' } : { result: 'fail' };
  });
}

/**
 * Exact-match suites are graded locally. Otherwise one batched cloud call
 * grades every answer that produced output. Answers that did not produce
 * valid output are failures and are never sent to the judge.
 */
export async function grade(
  input: { suite: ValidSuite; outputs: Partial<Record<Side, CaseOutput[]>> },
  deps: { client: ModelClient },
): Promise<GradeResult> {
  const { suite, outputs } = input;
  const sides = (Object.keys(outputs) as Side[]).filter((s) => outputs[s] !== undefined);

  if (suite.exactMatch) {
    const grades: Partial<Record<Side, Grade[]>> = {};
    for (const side of sides) grades[side] = gradeExact(suite, outputs[side] ?? []);
    return { grades, method: 'exact', judge: 'not-needed' };
  }

  // Start every answer as a fail; send only the ones with output to the judge.
  const grades: Partial<Record<Side, Grade[]>> = {};
  const items: JudgeItem[] = [];
  const idToSlot = new Map<string, { side: Side; index: number }>();
  for (const side of sides) {
    const list = outputs[side] ?? [];
    grades[side] = list.map((): Grade => ({ result: 'fail' }));
    list.forEach((o, index) => {
      if (o.status !== 'ok') return;
      const id = `a${items.length + 1}`;
      items.push({ id, input: suite.cases[index]?.input ?? '', expected: suite.cases[index]?.expected ?? '', answer: (o.text ?? '').trim() });
      idToSlot.set(id, { side, index });
    });
  }
  if (items.length === 0) return { grades, method: 'judge', judge: 'ok' };

  const markAll = (why: NotGradedWhy) => {
    for (const { side, index } of idToSlot.values()) (grades[side] as Grade[])[index] = { result: 'not-graded', why };
  };

  const reply = await deps.client.generate({
    side: 'cloud',
    purpose: 'judge',
    text: buildJudgePrompt(suite.prompt, items),
    schema: JUDGE_SCHEMA,
    timeoutMs: CONFIG.judgeTimeoutMs,
  });

  if (reply.status === 'quota') {
    markAll('quota');
    return { grades, method: 'judge', judge: 'quota' };
  }
  if (reply.status === 'offline') {
    markAll('offline');
    return { grades, method: 'judge', judge: 'offline' };
  }
  if (reply.status !== 'ok') {
    markAll('judge-invalid');
    return { grades, method: 'judge', judge: reply.status === 'invalid' ? 'incomplete' : 'error' };
  }

  const returned = new Map<string, boolean>();
  const list = (reply.parsed as { grades?: { id: string; pass: boolean }[] } | undefined)?.grades ?? [];
  for (const g of list) returned.set(g.id, g.pass);

  let missing = false;
  for (const [id, slot] of idToSlot) {
    const pass = returned.get(id);
    if (pass === undefined) {
      (grades[slot.side] as Grade[])[slot.index] = { result: 'not-graded', why: 'judge-missing' };
      missing = true;
    } else {
      (grades[slot.side] as Grade[])[slot.index] = { result: pass ? 'pass' : 'fail' };
    }
  }
  return { grades, method: 'judge', judge: missing ? 'incomplete' : 'ok' };
}
