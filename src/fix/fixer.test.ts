import { describe, expect, it } from 'vitest';
import type { CaseOutput } from '../models/types';
import type { FailedCase } from '../report/types';
import type { ValidSuite } from '../suite/types';
import { buildFixPrompt, FIX_INTRO } from './fixer';

const suite: ValidSuite = {
  id: 's1',
  name: 'Test',
  prompt: 'Classify the ticket.',
  schemaText: '',
  cases: [
    { id: 'c1', input: 'I was charged twice', expected: 'billing' },
    { id: 'c2', input: 'The app crashes on start', expected: 'bug' },
  ],
  valid: true,
  schema: undefined,
  exactMatch: true,
};

const output = (text: string): CaseOutput => ({ status: 'ok', text, parsed: undefined, latencyMs: 10, source: 'on_device' });

const failed: FailedCase = {
  caseIndex: 1,
  input: 'The app crashes on start',
  expected: 'bug',
  nano: { output: output('billing'), grade: { result: 'fail' } },
  cloud: { output: output('bug'), grade: { result: 'pass' } },
};

describe('buildFixPrompt', () => {
  it('lists the cases Nano already answers correctly under a must-stay-correct block, beside the failed ones', () => {
    const text = buildFixPrompt(suite, [failed], [{ input: 'I was charged twice', expected: 'billing' }]);
    const failedBlock = text.slice(text.indexOf('Failed examples:'), text.indexOf('already answers correctly'));
    const keptBlock = text.slice(text.indexOf('already answers correctly'));

    expect(text.startsWith(FIX_INTRO)).toBe(true);
    expect(failedBlock).toContain('"nano_answer": "billing"');
    expect(failedBlock).toContain('The app crashes on start');
    expect(keptBlock).toContain('these must stay correct');
    expect(keptBlock).toContain('I was charged twice');
    expect(keptBlock).not.toContain('nano_answer');
    expect(text).toContain('Do not change behaviour on the correct examples.');
  });

  it('omits the must-stay-correct block when Nano answers no case correctly', () => {
    const text = buildFixPrompt(suite, [failed], []);
    expect(text).not.toContain('must stay correct');
    expect(text).toContain('Failed examples:');
  });
});
