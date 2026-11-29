import { describe, expect, it } from 'vitest';
import type { Suite } from '../suite/types';
import { matchesSchema, parseSchema, validateSuite } from '../suite/validate';
import { CATALOG } from './catalog';
import arithmetic from './suites/arithmetic-word-problems.json';
import contact from './suites/contact-to-json.json';
import intent from './suites/intent-routing.json';
import summary from './suites/one-sentence-summary.json';
import pii from './suites/pii-redaction.json';
import sentiment from './suites/sentiment.json';
import reasoning from './suites/two-step-reasoning.json';

// The suite files are only read here; they are never bundled into the app.
const SUITES: Record<string, Suite> = {
  sentiment,
  'intent-routing': intent,
  'contact-to-json': contact,
  'one-sentence-summary': summary,
  'pii-redaction': pii,
  'arithmetic-word-problems': arithmetic,
  'two-step-reasoning': reasoning,
};

const RESERVED_EMAIL_DOMAINS = ['example.com', 'example.org', 'example.net'];
const EMAIL = /[A-Za-z0-9._%+-]+@([A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*)/g;
const PHONE_LIKE = /(?:\+\d{1,3}[\s.-]?)?(?:\(?\d{3}\)?[\s.-]?)?\d{3}[\s.-]\d{4}\b|\+\d[\d\s]{8,}\d/g;
const FICTION_PHONE = /^(?:(?:\+1[\s.-]?)?(?:\(?\d{3}\)?[\s.-]?)?555[\s.-]?01\d\d|\+44\s?7700\s?900\d{3})$/;

/** Every email and phone-like number in the text that is not in a range reserved for fiction. */
function realLookingContacts(text: string): string[] {
  const bad: string[] = [];
  for (const m of text.matchAll(EMAIL)) {
    if (!RESERVED_EMAIL_DOMAINS.includes((m[1] ?? '').toLowerCase())) bad.push(m[0]);
  }
  for (const m of text.matchAll(PHONE_LIKE)) {
    if (!FICTION_PHONE.test(m[0].trim())) bad.push(m[0]);
  }
  return bad;
}

function suiteText(s: Suite): string[] {
  return [s.prompt, s.schemaText, ...s.cases.flatMap((c) => [c.input, c.expected])];
}

function labelsOf(s: Suite): string[] {
  const parsed = parseSchema(s.schemaText);
  if (!parsed.ok || !parsed.schema) throw new Error(`no usable schema in ${s.id}`);
  const props = parsed.schema.properties as Record<string, { enum?: string[] }>;
  const found = Object.values(props).find((p) => Array.isArray(p.enum));
  if (!found?.enum) throw new Error(`no label enum in ${s.id}`);
  return found.enum;
}

describe('new sample suites: shape', () => {
  it('the suite files cover exactly the catalog entries that came after the first three samples', () => {
    expect(Object.keys(SUITES).sort()).toEqual(
      CATALOG.slice(3)
        .map((c) => c.id)
        .sort(),
    );
  });

  for (const [id, suite] of Object.entries(SUITES)) {
    describe(id, () => {
      it('AC-84: has the catalog id and exactly 8 cases with unique ids', () => {
        expect(suite.id).toBe(id);
        expect(suite.name.trim()).not.toBe('');
        expect(suite.cases).toHaveLength(8);
        expect(new Set(suite.cases.map((c) => c.id)).size).toBe(8);
      });

      it('passes validateSuite (token limit, case limit, schema)', () => {
        const result = validateSuite(suite);
        expect(result.ok).toBe(true);
      });

      it('AC-95: every email uses a reserved domain and every phone number is in a fiction range', () => {
        expect(suiteText(suite).flatMap(realLookingContacts)).toEqual([]);
      });
    });
  }

  it('AC-95: the scanner flags real-looking contact details', () => {
    expect(realLookingContacts('write to ann@gmail.com')).toEqual(['ann@gmail.com']);
    expect(realLookingContacts('call 415-555-2671')).toEqual(['415-555-2671']);
    expect(realLookingContacts('call +44 7911 123456')).toEqual(['+44 7911 123456']);
    expect(realLookingContacts('ann@example.org, (415) 555-0138, 555-0172, +44 7700 900123')).toEqual([]);
  });
});

describe('label suites (AC-90)', () => {
  for (const suite of [sentiment, intent] as Suite[]) {
    describe(suite.id, () => {
      const labels = labelsOf(suite);

      it('AC-90: the prompt lists the fixed label set', () => {
        expect(labels.length).toBeGreaterThanOrEqual(3);
        for (const label of labels) expect(suite.prompt).toContain(label);
      });

      it('AC-90: every expected answer is one label from the set', () => {
        for (const c of suite.cases) expect(labels).toContain(c.expected);
      });

      it('AC-90: the suite is exact-match', () => {
        const result = validateSuite(suite);
        expect(result.ok && result.suite.exactMatch).toBe(true);
      });

      it('AC-90: no two cases share an input, and every label is used', () => {
        expect(new Set(suite.cases.map((c) => c.input.trim().toLowerCase())).size).toBe(suite.cases.length);
        expect(new Set(suite.cases.map((c) => c.expected))).toEqual(new Set(labels));
      });
    });
  }
});

describe('arithmetic-word-problems (AC-91)', () => {
  it('AC-91: every expected answer is a whole number written with digits only', () => {
    for (const c of (arithmetic as Suite).cases) expect(c.expected).toMatch(/^[0-9]+$/);
  });

  it('AC-91: the suite is exact-match and asks for the number only', () => {
    const result = validateSuite(arithmetic as Suite);
    expect(result.ok && result.suite.exactMatch).toBe(true);
    expect((arithmetic as Suite).prompt).toMatch(/whole number/i);
  });

  it('AC-91: no two cases share an input', () => {
    const inputs = (arithmetic as Suite).cases.map((c) => c.input);
    expect(new Set(inputs).size).toBe(inputs.length);
  });
});

describe('contact-to-json (AC-92)', () => {
  const suite = contact as Suite;

  it('AC-92: the schema is valid and asks for name, email and phone', () => {
    const parsed = parseSchema(suite.schemaText);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok || !parsed.schema) return;
    expect(parsed.schema.required).toEqual(['name', 'email', 'phone']);
  });

  it('AC-92: every expected answer is valid JSON that matches the schema', () => {
    const parsed = parseSchema(suite.schemaText);
    if (!parsed.ok || !parsed.schema) throw new Error('schema should be valid');
    for (const c of suite.cases) {
      const value: unknown = JSON.parse(c.expected);
      expect(matchesSchema(parsed.schema, value)).toBe(true);
    }
  });

  it('AC-92: each expected value is copied from its input', () => {
    for (const c of suite.cases) {
      const value = JSON.parse(c.expected) as Record<string, string>;
      for (const field of Object.values(value)) expect(c.input).toContain(field);
    }
  });

  it('AC-92: an answer missing a field does not match the schema', () => {
    const parsed = parseSchema(suite.schemaText);
    if (!parsed.ok || !parsed.schema) throw new Error('schema should be valid');
    expect(matchesSchema(parsed.schema, { name: 'A', email: 'a@example.com' })).toBe(false);
  });
});

describe('judged suites (AC-93)', () => {
  for (const suite of [summary, pii, reasoning] as Suite[]) {
    describe(suite.id, () => {
      it('AC-93: each expected answer is one reference answer, not a list', () => {
        for (const c of suite.cases) {
          expect(c.expected.trim()).not.toBe('');
          expect(c.expected).not.toMatch(/\n/);
          expect(c.expected).not.toMatch(/^\s*(?:[-*]|\d+[.)])\s/);
          expect(c.expected.trim().startsWith('[') && c.expected.trim().endsWith(']')).toBe(false);
        }
      });

      it('AC-93: the prompt states the grading rule', () => {
        expect(suite.prompt).toMatch(/grading:/i);
      });

      it('AC-93: the suite is judged, not exact-match', () => {
        const result = validateSuite(suite);
        expect(result.ok && result.suite.exactMatch).toBe(false);
      });

      it('AC-93: no two cases share an input', () => {
        expect(new Set(suite.cases.map((c) => c.input)).size).toBe(suite.cases.length);
      });
    });
  }

  it('AC-93: the redaction prompt names the details replaced and the exact placeholders', () => {
    for (const placeholder of ['[NAME]', '[EMAIL]', '[PHONE]']) expect((pii as Suite).prompt).toContain(placeholder);
    expect((pii as Suite).prompt).toMatch(/name/i);
    expect((pii as Suite).prompt).toMatch(/email/i);
    expect((pii as Suite).prompt).toMatch(/phone/i);
  });

  it('AC-93: redaction references leave no email or phone number and keep non-personal words', () => {
    for (const c of (pii as Suite).cases) {
      expect(c.expected).not.toMatch(/@/);
      expect(c.expected.match(PHONE_LIKE)).toBeNull();
    }
    // One case has nothing to redact, so over-redaction is caught.
    expect((pii as Suite).cases.filter((c) => c.input === c.expected)).toHaveLength(1);
  });

  it('AC-93: the summary prompt states a length rule', () => {
    expect((summary as Suite).prompt).toMatch(/one sentence/i);
  });
});
