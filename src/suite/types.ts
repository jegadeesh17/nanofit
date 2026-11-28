export type JsonSchema = Record<string, unknown>;

export interface Case {
  id: string;
  input: string;
  expected: string;
}

export interface Suite {
  id: string;
  name: string;
  prompt: string;
  /** Raw editor text. Empty or whitespace means "no schema". */
  schemaText: string;
  cases: Case[];
}

/** Produced only by validateSuite; the runner accepts nothing else. */
export interface ValidSuite extends Suite {
  readonly valid: true;
  schema: JsonSchema | undefined;
  exactMatch: boolean;
}

export type SuiteIssue =
  | { code: 'prompt-required' }
  | { code: 'case-required' }
  | { code: 'too-many-cases'; count: number }
  | { code: 'case-incomplete'; caseIndex: number }
  | { code: 'schema-invalid'; detail: string }
  | { code: 'token-limit'; caseIndex: number; estimate: number; limit: number };
