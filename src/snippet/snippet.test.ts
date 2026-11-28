import { describe, expect, it } from 'vitest';
import { buildSnippet } from './snippet';

const schema = { type: 'object', properties: { category: { type: 'string' } } };

describe('buildSnippet', () => {
  it('AC-37: uses the recommended mode, the cloud model, the prompt and the schema', () => {
    const s = buildSnippet({ verdict: 'PREFER_ON_DEVICE', prompt: 'Classify "this".', schema });
    expect(s).toContain('InferenceMode.PREFER_ON_DEVICE');
    expect(s).toContain("model: 'gemini-3.5-flash-lite'");
    expect(s).toContain('"Classify \\"this\\"."');
    expect(s).toContain('responseJsonSchema: SCHEMA');
    expect(s).toContain('responseConstraint: SCHEMA');
  });

  it('AC-37: omits the schema when the suite has none', () => {
    const s = buildSnippet({ verdict: 'PREFER_IN_CLOUD', prompt: 'x' });
    expect(s).toContain('InferenceMode.PREFER_IN_CLOUD');
    expect(s).not.toContain('SCHEMA');
  });

  it('AC-38: Borderline and Cant measure use PREFER_IN_CLOUD with a comment explaining why', () => {
    const b = buildSnippet({ verdict: 'BORDERLINE', prompt: 'x' });
    expect(b).toContain('InferenceMode.PREFER_IN_CLOUD');
    expect(b).toMatch(/\/\/ On-device accuracy was borderline/);
    const c = buildSnippet({ verdict: 'CANT_MEASURE', prompt: 'x' });
    expect(c).toContain('InferenceMode.PREFER_IN_CLOUD');
    expect(c).toMatch(/\/\/ Nano could not be measured/);
  });

  it('sends the same composed prompt the runs measured: prompt, blank line, input', () => {
    expect(buildSnippet({ verdict: 'PREFER_IN_CLOUD', prompt: 'x' })).toContain('`${PROMPT}\\n\\n${userInput}`');
  });
});
