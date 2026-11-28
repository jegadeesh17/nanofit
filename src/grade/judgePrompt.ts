import type { JsonSchema } from '../suite/types';

/** First line of every judge request; the scripted model keys on it. */
export const JUDGE_INTRO = 'You grade answers to a task. For each item, decide whether the answer satisfies the expected answer.';

export const JUDGE_SCHEMA: JsonSchema = {
  type: 'object',
  properties: {
    grades: {
      type: 'array',
      items: {
        type: 'object',
        properties: { id: { type: 'string' }, pass: { type: 'boolean' } },
        required: ['id', 'pass'],
      },
    },
  },
  required: ['grades'],
};

export interface JudgeItem {
  id: string;
  input: string;
  expected: string;
  answer: string;
}

/** Items carry opaque ids and never say which model wrote the answer. */
export function buildJudgePrompt(taskPrompt: string, items: JudgeItem[]): string {
  return [
    JUDGE_INTRO,
    'Pass means the answer carries the same facts and meets the same requirements as the expected answer. A different wording alone is not a fail.',
    'Return JSON: {"grades": [{"id": "<id>", "pass": true or false}]} with one entry for every id.',
    `Task given to the model:\n${taskPrompt}`,
    `Items:\n${JSON.stringify(items, null, 1)}`,
  ].join('\n\n');
}

export function parseJudgeItems(judgeText: string): JudgeItem[] {
  const start = judgeText.indexOf('Items:\n');
  if (start < 0) return [];
  try {
    const parsed: unknown = JSON.parse(judgeText.slice(start + 'Items:\n'.length));
    return Array.isArray(parsed) ? (parsed as JudgeItem[]) : [];
  } catch {
    return [];
  }
}
