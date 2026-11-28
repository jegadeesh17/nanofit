import { CONFIG } from '../config';
import type { VerdictKind } from '../report/types';
import type { JsonSchema } from '../suite/types';

const BORDERLINE_NOTE =
  '// On-device accuracy was borderline for this prompt, so this defaults to the cloud.\n// Switch to PREFER_ON_DEVICE after the prompt passes at 90% or more on your own cases.\n';
const CANT_MEASURE_NOTE =
  '// Nano could not be measured on this device, so this defaults to the cloud.\n// Re-run the suite in Chrome with the on-device model available before choosing PREFER_ON_DEVICE.\n';

/** The inference mode the code uses for a verdict: only a clear on-device pass ships on-device. */
export function recommendedMode(verdict: VerdictKind): 'PREFER_ON_DEVICE' | 'PREFER_IN_CLOUD' {
  return verdict === 'PREFER_ON_DEVICE' ? 'PREFER_ON_DEVICE' : 'PREFER_IN_CLOUD';
}

/** The `getGenerativeModel` call for the recommended mode. Same prompt rule as the measured runs: prompt, blank line, input. */
export function buildSnippet(input: { verdict: VerdictKind; prompt: string; schema?: JsonSchema }): string {
  const mode = recommendedMode(input.verdict);
  const note = input.verdict === 'BORDERLINE' ? BORDERLINE_NOTE : input.verdict === 'CANT_MEASURE' ? CANT_MEASURE_NOTE : '';
  const hasSchema = input.schema !== undefined;
  const schemaJson = hasSchema ? JSON.stringify(input.schema, null, 2) : '';

  const lines: string[] = [
    "import { initializeApp } from 'firebase/app';",
    "import { getAI, getGenerativeModel, GoogleAIBackend, InferenceMode } from 'firebase/ai';",
    '',
    'const app = initializeApp(firebaseConfig);',
    'const ai = getAI(app, { backend: new GoogleAIBackend() });',
    '',
    `const PROMPT = ${JSON.stringify(input.prompt)};`,
  ];
  if (hasSchema) lines.push(`const SCHEMA = ${schemaJson};`);
  lines.push('');
  if (note) lines.push(note.trimEnd());
  lines.push('const model = getGenerativeModel(ai, {');
  lines.push(`  mode: InferenceMode.${mode},`);
  if (hasSchema) {
    lines.push('  onDeviceParams: { promptOptions: { responseConstraint: SCHEMA } },');
    lines.push(`  inCloudParams: {`);
    lines.push(`    model: '${CONFIG.cloudModel}',`);
    lines.push("    generationConfig: { responseMimeType: 'application/json', responseJsonSchema: SCHEMA },");
    lines.push('  },');
  } else {
    lines.push(`  inCloudParams: { model: '${CONFIG.cloudModel}' },`);
  }
  lines.push('});');
  lines.push('');
  lines.push('const result = await model.generateContent(`${PROMPT}\\n\\n${userInput}`);');
  lines.push('console.log(result.response.text());');
  return lines.join('\n');
}
