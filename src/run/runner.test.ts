import { describe, expect, it } from 'vitest';
import type { CaseOutput, ModelClient, GenerateRequest } from '../models/types';
import { validateSuite } from '../suite/validate';
import { DEFAULT_RUN_OPTIONS, runCases, type RunEvent } from './runner';

const suite = (() => {
  const r = validateSuite({
    id: 's',
    name: 's',
    prompt: 'p',
    schemaText: '',
    cases: [1, 2, 3].map((n) => ({ id: `c${n}`, input: `in${n}`, expected: 'a' })),
  });
  if (!r.ok) throw new Error('fixture');
  return r.suite;
})();

const okOut = (side: 'nano' | 'cloud'): CaseOutput => ({
  status: 'ok',
  text: 'a',
  parsed: undefined,
  latencyMs: 10,
  source: side === 'nano' ? 'on_device' : 'in_cloud',
});

function recordingClient(respond?: (req: GenerateRequest, n: number) => CaseOutput) {
  const calls: { side: string; text: string }[] = [];
  let inFlight = 0;
  let maxInFlight = 0;
  const client: ModelClient = {
    async generate(req) {
      inFlight++;
      maxInFlight = Math.max(maxInFlight, inFlight);
      calls.push({ side: req.side, text: req.text });
      await Promise.resolve();
      inFlight--;
      return respond ? respond(req, calls.length) : okOut(req.side);
    },
    async generateHybrid() {
      throw new Error('not used by a run');
    },
    async idle() {},
    hybridCalls: () => 0,
    counts: () => ({ nano: calls.filter((c) => c.side === 'nano').length, cloud: calls.filter((c) => c.side === 'cloud').length }),
  };
  return { client, calls, maxInFlight: () => maxInFlight };
}

const opts = (events: RunEvent[]) => ({
  ...DEFAULT_RUN_OPTIONS,
  sides: ['nano' as const, 'cloud' as const],
  onEvent: (e: RunEvent) => events.push(e),
});

describe('runCases', () => {
  it('AC-11: calls Nano case 1, cloud case 1, Nano case 2, ... with no two calls in flight', async () => {
    const { client, calls, maxInFlight } = recordingClient();
    await runCases(suite, { client, nanoReady: true }, opts([]));
    expect(calls.map((c) => `${c.side}:${c.text.split('\n\n')[1]}`)).toEqual([
      'nano:in1', 'cloud:in1', 'nano:in2', 'cloud:in2', 'nano:in3', 'cloud:in3',
    ]);
    expect(maxInFlight()).toBe(1);
  });

  it('AC-12: each cell goes running, then a final status', async () => {
    const { client } = recordingClient();
    const events: RunEvent[] = [];
    await runCases(suite, { client, nanoReady: true }, opts(events));
    expect(events.slice(0, 2).map((e) => e.type)).toEqual(['call-start', 'call-end']);
  });

  it('AC-58: after the first cloud 429 the remaining cloud cells are skipped without calls and Nano keeps running', async () => {
    const { client, calls } = recordingClient((req, n) =>
      req.side === 'cloud' && n === 4
        ? { status: 'quota', text: null, parsed: undefined, latencyMs: null, source: null, message: 'Cloud limit reached, try again in a minute' }
        : okOut(req.side),
    );
    const events: RunEvent[] = [];
    const out = await runCases(suite, { client, nanoReady: true }, opts(events));
    expect(out.cloud.map((o) => o.status)).toEqual(['ok', 'quota', 'quota']);
    expect(out.nano.map((o) => o.status)).toEqual(['ok', 'ok', 'ok']);
    expect(calls.filter((c) => c.side === 'cloud')).toHaveLength(2);
    expect(events.filter((e) => e.type === 'quota-hit')).toHaveLength(1);
  });

  it('AC-45: when Nano is not ready, Nano cells are unavailable with no Nano call', async () => {
    const { client, calls } = recordingClient();
    const out = await runCases(suite, { client, nanoReady: false }, opts([]));
    expect(out.nano.every((o) => o.status === 'unavailable')).toBe(true);
    expect(calls.some((c) => c.side === 'nano')).toBe(false);
    expect(out.cloud).toHaveLength(3);
  });

  it('AC-33: a re-run with sides [nano] makes only Nano calls, using the rewritten prompt', async () => {
    const { client, calls } = recordingClient();
    await runCases(suite, { client, nanoReady: true }, { ...opts([]), sides: ['nano'], prompt: 'rewritten' });
    expect(calls.every((c) => c.side === 'nano' && c.text.startsWith('rewritten'))).toBe(true);
    expect(calls).toHaveLength(3);
  });
});
