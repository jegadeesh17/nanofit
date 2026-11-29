import { describe, expect, it } from 'vitest';
import type { CaseOutput, GenerateRequest, ModelClient } from '../models/types';
import { validateSuite } from '../suite/validate';
import { grade } from './grader';

const mk = (schemaText: string, expected: string[]) => {
  const r = validateSuite({
    id: 's',
    name: 's',
    prompt: 'p',
    schemaText,
    cases: expected.map((e, i) => ({ id: `c${i}`, input: `in${i}`, expected: e })),
  });
  if (!r.ok) throw new Error('fixture');
  return r.suite;
};

const out = (text: string, status: CaseOutput['status'] = 'ok'): CaseOutput => ({
  status,
  text,
  parsed: undefined,
  latencyMs: 5,
  source: 'on_device',
});

function judgeClient(reply: CaseOutput) {
  const requests: GenerateRequest[] = [];
  const client: ModelClient = {
    async generate(req) {
      requests.push(req);
      return reply;
    },
    async generateHybrid() {
      throw new Error('not used by grading');
    },
    async idle() {},
    counts: () => ({ nano: 0, cloud: 0 }),
    hybridCalls: () => 0,
  };
  return { client, requests };
}

describe('grade', () => {
  it('AC-15: an exact-match suite is graded locally, trimmed and case-insensitive, with no cloud call', async () => {
    const suite = mk('', ['Billing', 'bug']);
    const { client, requests } = judgeClient(out(''));
    const res = await grade(
      { suite, outputs: { nano: [out('  billing\n'), out('billing')], cloud: [out('BILLING'), out('bug')] } },
      { client },
    );
    expect(res.method).toBe('exact');
    expect(requests).toHaveLength(0);
    expect(res.grades.nano?.map((g) => g.result)).toEqual(['pass', 'fail']);
    expect(res.grades.cloud?.map((g) => g.result)).toEqual(['pass', 'pass']);
  });

  const judged = mk('', ['Please send the report today.', 'Thank you for your patience.']);
  const both = { nano: [out('Send the report today, please.'), out('Thanks for waiting.')], cloud: [out('x'), out('y')] };

  it('AC-16 and AC-17: a judged suite makes exactly one cloud call covering every answer, and shows each grade', async () => {
    const reply: CaseOutput = {
      status: 'ok',
      text: '',
      parsed: { grades: [1, 2, 3, 4].map((n) => ({ id: `a${n}`, pass: n !== 2 })) },
      latencyMs: 5,
      source: 'in_cloud',
    };
    const { client, requests } = judgeClient(reply);
    const res = await grade({ suite: judged, outputs: both }, { client });
    expect(requests).toHaveLength(1);
    expect(requests[0]?.side).toBe('cloud');
    expect(res.judge).toBe('ok');
    expect(res.grades.nano?.map((g) => g.result)).toEqual(['pass', 'fail']);
    expect(res.grades.cloud?.map((g) => g.result)).toEqual(['pass', 'pass']);
  });

  it('does not tell the judge which model wrote an answer', async () => {
    const { client, requests } = judgeClient({ status: 'ok', text: '', parsed: { grades: [] }, latencyMs: 1, source: 'in_cloud' });
    await grade({ suite: judged, outputs: both }, { client });
    expect(requests[0]?.text).not.toMatch(/nano|cloud|on-device/i);
  });

  it('AC-18: invalid judge output leaves answers not graded, counted as fails', async () => {
    const { client } = judgeClient({ status: 'invalid', text: 'nope', parsed: undefined, latencyMs: 1, source: 'in_cloud' });
    const res = await grade({ suite: judged, outputs: both }, { client });
    expect(res.judge).toBe('incomplete');
    expect(res.grades.nano?.every((g) => g.result === 'not-graded')).toBe(true);
  });

  it('AC-18: an omitted answer is not graded while the others keep their grade', async () => {
    const reply: CaseOutput = {
      status: 'ok',
      text: '',
      parsed: { grades: [{ id: 'a1', pass: true }, { id: 'a2', pass: true }, { id: 'a3', pass: true }] },
      latencyMs: 1,
      source: 'in_cloud',
    };
    const { client } = judgeClient(reply);
    const res = await grade({ suite: judged, outputs: both }, { client });
    expect(res.judge).toBe('incomplete');
    expect(res.grades.cloud?.[1]).toEqual({ result: 'not-graded', why: 'judge-missing' });
    expect(res.grades.nano?.[0]).toEqual({ result: 'pass' });
  });

  it('AC-59: a 429 on the judge call marks answers not graded (quota) so the user can retry', async () => {
    const { client } = judgeClient({ status: 'quota', text: null, parsed: undefined, latencyMs: null, source: null });
    const res = await grade({ suite: judged, outputs: both }, { client });
    expect(res.judge).toBe('quota');
    expect(res.grades.nano?.[0]).toEqual({ result: 'not-graded', why: 'quota' });
  });

  it('AC-61: offline, Nano answers on a judged suite are Not graded (offline)', async () => {
    const { client } = judgeClient({ status: 'offline', text: null, parsed: undefined, latencyMs: null, source: null });
    const res = await grade({ suite: judged, outputs: { nano: both.nano } }, { client });
    expect(res.grades.nano?.[0]).toEqual({ result: 'not-graded', why: 'offline' });
  });

  it('AC-48 and AC-49: answers without valid output are fails and are never sent to the judge', async () => {
    const reply: CaseOutput = {
      status: 'ok',
      text: '',
      parsed: { grades: [{ id: 'a1', pass: true }] },
      latencyMs: 1,
      source: 'in_cloud',
    };
    const { client, requests } = judgeClient(reply);
    const res = await grade(
      { suite: judged, outputs: { nano: [out('ok answer'), out('{bad', 'invalid')] } },
      { client },
    );
    expect(requests[0]?.text).not.toContain('{bad');
    expect(res.grades.nano?.map((g) => g.result)).toEqual(['pass', 'fail']);
  });
});
