import path from 'node:path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import type { VerdictKind } from '../report/types';
import { buildSnippet } from './snippet';

// The test wrapper starts Vitest from the project root, so `firebase/*` resolves from its node_modules.
const ROOT = process.cwd();
// A virtual file inside the project: imports resolve like real code, but nothing is written to disk.
const VIRTUAL_FILE = path.join(ROOT, '__snippet_check__.ts');

// The snippet leaves these for the reader to supply; declare them so only real type errors remain.
const CONTEXT = '\ndeclare const firebaseConfig: import("firebase/app").FirebaseOptions;\ndeclare const userInput: string;\n';

const OPTIONS: ts.CompilerOptions = {
  target: ts.ScriptTarget.ES2022,
  lib: ['lib.es2023.d.ts', 'lib.dom.d.ts'],
  module: ts.ModuleKind.ESNext,
  moduleResolution: ts.ModuleResolutionKind.Bundler,
  strict: true,
  skipLibCheck: true,
  noEmit: true,
  types: [],
};

function typeCheck(source: string): string[] {
  const host = ts.createCompilerHost(OPTIONS);
  const normalized = path.normalize(VIRTUAL_FILE);
  const isVirtual = (name: string) => path.normalize(name) === normalized;
  const { getSourceFile, fileExists, readFile } = host;
  host.getSourceFile = (name, languageVersion, onError, shouldCreate) =>
    isVirtual(name) ? ts.createSourceFile(name, source, languageVersion, true) : getSourceFile.call(host, name, languageVersion, onError, shouldCreate);
  host.fileExists = (name) => isVirtual(name) || fileExists.call(host, name);
  host.readFile = (name) => (isVirtual(name) ? source : readFile.call(host, name));

  const program = ts.createProgram([VIRTUAL_FILE], OPTIONS, host);
  return ts
    .getPreEmitDiagnostics(program)
    .map((d) => `TS${d.code}: ${ts.flattenDiagnosticMessageText(d.messageText, '\n')}`);
}

const VERDICTS: VerdictKind[] = ['PREFER_ON_DEVICE', 'PREFER_IN_CLOUD', 'BORDERLINE', 'CANT_MEASURE'];
const SCHEMA = { type: 'object', properties: { category: { type: 'string' } }, required: ['category'] };
const PROMPT = 'Classify "this" ticket.\nAnswer with one word.';

describe('generated snippet type-checks against the installed firebase types', () => {
  it('reports a diagnostic for code that does not type-check', () => {
    expect(typeCheck('const n: number = "text";\nexport {};')).not.toEqual([]);
  });

  it('reports a diagnostic for an inference mode the installed firebase types do not have', () => {
    const source = "import { InferenceMode } from 'firebase/ai';\nexport const mode = InferenceMode.NOT_A_MODE;";
    expect(typeCheck(source).join('\n')).toContain('NOT_A_MODE');
  });

  for (const verdict of VERDICTS) {
    for (const withSchema of [false, true]) {
      it(`AC-37, AC-38: ${verdict} ${withSchema ? 'with' : 'without'} a schema has no diagnostics`, () => {
        const snippet = buildSnippet({ verdict, prompt: PROMPT, ...(withSchema ? { schema: SCHEMA } : {}) });
        expect(typeCheck(snippet + CONTEXT)).toEqual([]);
      });
    }
  }
});
