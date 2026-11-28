import { describe, expect, it } from 'vitest';
import type { Suite } from './types';
import { answerValue, describeIssue, estimateTokens, isExactMatch, validateSuite } from './validate';

const base = (over: Partial<Suite> = {}): Suite => ({
  id: 's1',
  name: 'Test',
  prompt: 'Classify the ticket.',
  schemaText: '',
  cases: [{ id: 'c1', input: 'I was charged twice', expected: 'billing' }],
  ...over,
});

const issues = (s: Suite) => {
  const r = validateSuite(s);
  return r.ok ? [] : r.issues;
};

describe('validateSuite', () => {
  it('accepts a complete suite', () => {
    expect(validateSuite(base()).ok).toBe(true);
  });

  it('AC-50: blocks an empty or whitespace prompt', () => {
    expect(issues(base({ prompt: '   ' })).map((i) => i.code)).toContain('prompt-required');
    expect(describeIssue({ code: 'prompt-required' })).toMatch(/prompt is required/i);
  });

  it('AC-51: blocks a suite with no cases', () => {
    expect(issues(base({ cases: [] })).map((i) => i.code)).toContain('case-required');
  });

  it('AC-52: blocks more than 10 cases without truncating them', () => {
    const cases = Array.from({ length: 12 }, (_, i) => ({ id: `c${i}`, input: 'x', expected: 'y' }));
    const found = issues(base({ cases }));
    expect(found).toContainEqual({ code: 'too-many-cases', count: 12 });
    expect(describeIssue({ code: 'too-many-cases', count: 12 })).toMatch(/maximum is 10 cases/i);
  });

  it('AC-53: names the case with an empty input or expected answer', () => {
    const found = issues(
      base({ cases: [{ id: 'a', input: 'ok', expected: 'ok' }, { id: 'b', input: 'text', expected: ' ' }] }),
    );
    expect(found).toContainEqual({ code: 'case-incomplete', caseIndex: 1 });
    expect(describeIssue({ code: 'case-incomplete', caseIndex: 1 })).toMatch(/Case 2/);
  });

  it('AC-54: blocks a case above 9,216 tokens and shows the estimate', () => {
    const input = 'a'.repeat(9217 * 4 - 1);
    const found = issues(base({ prompt: 'P', cases: [{ id: 'a', input, expected: 'x' }] }));
    const hit = found.find((i) => i.code === 'token-limit');
    expect(hit).toMatchObject({ caseIndex: 0, estimate: 9217, limit: 9216 });
    expect(describeIssue(hit!)).toMatch(/9,217.*9,216/);
  });

  it('AC-55: a case at exactly 9,216 tokens is allowed', () => {
    const input = 'a'.repeat(9216 * 4 - 1);
    const suite = base({ prompt: 'P', cases: [{ id: 'a', input, expected: 'x' }] });
    expect(estimateTokens('P', '', input)).toBe(9216);
    expect(validateSuite(suite).ok).toBe(true);
  });

  it('AC-56: rejects schema text that is not JSON or not a JSON Schema', () => {
    expect(issues(base({ schemaText: '{not json' })).map((i) => i.code)).toContain('schema-invalid');
    expect(issues(base({ schemaText: '{"type": "no-such-type"}' })).map((i) => i.code)).toContain('schema-invalid');
    expect(issues(base({ schemaText: '[1,2]' })).map((i) => i.code)).toContain('schema-invalid');
  });

  it('AC-57: an empty schema does not block Run', () => {
    expect(validateSuite(base({ schemaText: '' })).ok).toBe(true);
    expect(validateSuite(base({ schemaText: '  \n ' })).ok).toBe(true);
  });

  it('AC-10: reports the largest per-case token estimate', () => {
    const r = validateSuite(
      base({ prompt: '', cases: [{ id: 'a', input: 'abcd', expected: 'x' }, { id: 'b', input: 'abcdefgh', expected: 'x' }] }),
    );
    expect(r.maxTokenEstimate).toBe(2);
  });
});

describe('exact-match detection', () => {
  it('is true for an enum schema', () => {
    expect(isExactMatch({ enum: ['a', 'b'] }, [{ id: '1', input: 'i', expected: 'free text here' }])).toBe(true);
  });
  it('is true when every expected answer is one short token', () => {
    expect(isExactMatch(undefined, [{ id: '1', input: 'i', expected: 'billing' }])).toBe(true);
  });
  it('is false for whitespace, over 32 characters, or no cases', () => {
    expect(isExactMatch(undefined, [{ id: '1', input: 'i', expected: 'two words' }])).toBe(false);
    expect(isExactMatch(undefined, [{ id: '1', input: 'i', expected: 'x'.repeat(33) }])).toBe(false);
    expect(isExactMatch(undefined, [])).toBe(false);
  });
});

describe('answerValue', () => {
  const out = (text: string, parsed?: unknown) => ({
    status: 'ok' as const,
    text,
    parsed,
    latencyMs: 1,
    source: 'on_device' as const,
  });
  it('reads the single scalar property of an object', () => {
    expect(answerValue(out('{"category":"bug"}', { category: 'bug' }))).toBe('bug');
  });
  it('reads a parsed string and falls back to trimmed raw text', () => {
    expect(answerValue(out('"x"', 'x'))).toBe('x');
    expect(answerValue(out('  billing \n'))).toBe('billing');
  });
});
