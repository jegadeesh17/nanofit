import Ajv from 'ajv';
import { CONFIG } from '../config';
import type { Case, JsonSchema, Suite, SuiteIssue, ValidSuite } from './types';
import type { CaseOutput } from '../models/types';

export function estimateTokens(prompt: string, schemaText: string, input: string): number {
  return Math.ceil((prompt.length + schemaText.length + input.length) / CONFIG.charsPerToken);
}

export function composePrompt(prompt: string, input: string): string {
  return `${prompt}\n\n${input}`;
}

export function isExactMatch(schema: JsonSchema | undefined, cases: Case[]): boolean {
  if (schema && Array.isArray(schema.enum)) return true;
  if (cases.length === 0) return false;
  return cases.every((c) => {
    const e = c.expected.trim();
    return e.length > 0 && e.length <= CONFIG.labelMaxChars && !/\s/.test(e);
  });
}

/** The value compared in exact-match grading. */
export function answerValue(output: CaseOutput): string {
  const p = output.parsed;
  if (typeof p === 'string') return p;
  if (p !== null && typeof p === 'object' && !Array.isArray(p)) {
    const values = Object.values(p as Record<string, unknown>);
    if (values.length === 1) {
      const only = values[0];
      if (['string', 'number', 'boolean'].includes(typeof only)) return String(only);
    }
  }
  return (output.text ?? '').trim();
}

const ajv = new Ajv({ strict: false, allErrors: false });

/** Returns the parsed schema, or the reason it cannot be used. Empty text means "no schema". */
export function parseSchema(
  schemaText: string,
): { ok: true; schema: JsonSchema | undefined } | { ok: false; detail: string } {
  if (schemaText.trim() === '') return { ok: true, schema: undefined };
  let parsed: unknown;
  try {
    parsed = JSON.parse(schemaText);
  } catch (e) {
    return { ok: false, detail: e instanceof Error ? e.message : 'not valid JSON' };
  }
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { ok: false, detail: 'a schema must be a JSON object' };
  }
  try {
    ajv.compile(parsed as JsonSchema);
  } catch (e) {
    return { ok: false, detail: e instanceof Error ? e.message : 'not a valid JSON Schema' };
  }
  return { ok: true, schema: parsed as JsonSchema };
}

/** Checks a parsed value against a schema. */
export function matchesSchema(schema: JsonSchema, value: unknown): boolean {
  return ajv.compile(schema)(value) === true;
}

export type ValidationResult =
  | { ok: true; suite: ValidSuite; maxTokenEstimate: number }
  | { ok: false; issues: SuiteIssue[]; maxTokenEstimate: number };

export function validateSuite(suite: Suite): ValidationResult {
  const issues: SuiteIssue[] = [];
  const maxTokenEstimate = suite.cases.reduce(
    (max, c) => Math.max(max, estimateTokens(suite.prompt, suite.schemaText, c.input)),
    0,
  );

  if (suite.prompt.trim() === '') issues.push({ code: 'prompt-required' });
  if (suite.cases.length === 0) issues.push({ code: 'case-required' });
  if (suite.cases.length > CONFIG.maxCases) issues.push({ code: 'too-many-cases', count: suite.cases.length });

  suite.cases.forEach((c, caseIndex) => {
    if (c.input.trim() === '' || c.expected.trim() === '') issues.push({ code: 'case-incomplete', caseIndex });
  });

  const schemaResult = parseSchema(suite.schemaText);
  if (!schemaResult.ok) issues.push({ code: 'schema-invalid', detail: schemaResult.detail });

  suite.cases.forEach((c, caseIndex) => {
    const estimate = estimateTokens(suite.prompt, suite.schemaText, c.input);
    if (estimate > CONFIG.tokenLimit) {
      issues.push({ code: 'token-limit', caseIndex, estimate, limit: CONFIG.tokenLimit });
    }
  });

  if (issues.length > 0 || !schemaResult.ok) return { ok: false, issues, maxTokenEstimate };
  const schema = schemaResult.schema;
  return {
    ok: true,
    maxTokenEstimate,
    suite: { ...suite, valid: true, schema, exactMatch: isExactMatch(schema, suite.cases) },
  };
}

/** Plain-words message for each Run-blocking issue. */
export function describeIssue(issue: SuiteIssue): string {
  switch (issue.code) {
    case 'prompt-required':
      return 'The prompt is required.';
    case 'case-required':
      return 'At least 1 case is required.';
    case 'too-many-cases':
      return `The maximum is ${CONFIG.maxCases} cases; this suite has ${issue.count}.`;
    case 'case-incomplete':
      return `Case ${issue.caseIndex + 1} needs both an input and an expected answer.`;
    case 'schema-invalid':
      return `The schema is invalid: ${issue.detail}`;
    case 'token-limit':
      return `Case ${issue.caseIndex + 1} is about ${issue.estimate.toLocaleString('en-US')} tokens, over the ${issue.limit.toLocaleString('en-US')} limit.`;
  }
}
