import { FIX_INTRO } from '../fix/fixer';
import { JUDGE_INTRO, parseJudgeItems } from '../grade/judgePrompt';
import type { HybridTransportRequest, TransportErrorKind, TransportRequest } from '../models/types';
import { listSamples, loadSample } from '../samples';
import type { JsonSchema, Suite } from '../suite/types';
import { composePrompt, parseSchema } from '../suite/validate';

export type FakeDeviceKind = 'ready' | 'downloadable' | 'unavailable' | 'no-api';

const FAKE_DEVICE_KINDS: readonly FakeDeviceKind[] = ['ready', 'downloadable', 'unavailable', 'no-api'];

export type FakeStep =
  | { text: string; delayMs: number }
  | { error: TransportErrorKind; delayMs: number; message?: string }
  /** Ignores abort and settles only after lingerMs, like a Nano call that keeps running. */
  | { hang: true; lingerMs: number };

export type FakeScript = (req: TransportRequest) => FakeStep;

/** A hybrid answer: the same steps as a plain call, and a text step also names the source the SDK reports (null: none). */
export type FakeHybridStep =
  | { text: string; delayMs: number; source: 'on_device' | 'in_cloud' | null }
  | { error: TransportErrorKind; delayMs: number; message?: string }
  | { hang: true; lingerMs: number };

export type FakeHybridScript = (req: HybridTransportRequest) => FakeHybridStep;

/** What the scripted SDK knows about the browser when it picks a hybrid source. */
export interface FakeHybridEnvironment {
  device: FakeDeviceKind;
  online: boolean;
}

export interface ScenarioInfo {
  name: string;
  summary: string;
  device: FakeDeviceKind;
  online: boolean;
  /** Sample opened when the URL names none; some scenarios only show up on a judged suite. */
  defaultSample?: string;
}

/** Shortens recorded delays so a simulated run takes seconds, not minutes. */
export const FAKE_TIMING = {
  timeScale: 0.6,
  minDelayMs: 250,
  warmUpMs: 3000,
  nanoTimeoutMs: 3000,
  cloudTimeoutMs: 8000,
  judgeTimeoutMs: 8000,
  hybridMarginMs: 500,
  hangLingerMs: 4500,
  downloadStepMs: 450,
} as const;

export const SCENARIOS: ScenarioInfo[] = [
  { name: 'mixed', summary: 'Replays the recorded answers: Nano misses two cases, cloud misses one.', device: 'ready', online: true },
  { name: 'all-pass', summary: 'Every case passes on both sides.', device: 'ready', online: true },
  { name: 'nano-unavailable', summary: 'Nano is not available; recorded Nano results stay visible in replay.', device: 'unavailable', online: true },
  { name: 'timeouts', summary: 'Nano hangs on some cases and times out.', device: 'ready', online: true },
  { name: 'invalid-output', summary: 'Nano returns text that is not valid JSON, and JSON that breaks the schema.', device: 'ready', online: true },
  { name: 'quota', summary: 'The cloud answers 429 on case 3; later cloud cells are skipped.', device: 'ready', online: true },
  { name: 'offline', summary: 'The browser is offline: Nano runs, every cloud cell says Offline.', device: 'ready', online: false },
  { name: 'fix-improves', summary: 'The suggested prompt makes Nano pass every case.', device: 'ready', online: true },
  { name: 'fix-quota', summary: 'The cloud answers 429 when asked for a fix.', device: 'ready', online: true },
  { name: 'judge-invalid', summary: 'The grading call returns text that is not JSON (judged suite).', device: 'ready', online: true, defaultSample: 'receipt-extract' },
  { name: 'judge-missing', summary: 'The grading call omits one answer (judged suite).', device: 'ready', online: true, defaultSample: 'receipt-extract' },
  { name: 'judge-quota', summary: 'The grading call answers 429 (judged suite).', device: 'ready', online: true, defaultSample: 'receipt-extract' },
  { name: 'hybrid-fallback', summary: 'Hybrid mode: every third case (3, 6, 9) is answered by the other side.', device: 'ready', online: true },
  { name: 'hybrid-unknown', summary: 'Hybrid mode: case 2 reports no source.', device: 'ready', online: true },
  { name: 'hybrid-quota', summary: 'Hybrid mode: case 3 answers 429; later cases make no call.', device: 'ready', online: true },
  { name: 'hybrid-timeout', summary: 'Hybrid mode: case 2 hangs and times out.', device: 'ready', online: true },
  { name: 'hybrid-invalid', summary: 'Hybrid mode: case 2 returns text that is not valid JSON (schema sample).', device: 'ready', online: true, defaultSample: 'receipt-extract' },
];

export function scenarioInfo(name: string | null | undefined): ScenarioInfo {
  return SCENARIOS.find((s) => s.name === name) ?? (SCENARIOS[0] as ScenarioInfo);
}

/** The device kind the prototype uses: the `device` URL parameter, else the scenario's. */
export function effectiveDeviceKind(params: URLSearchParams): FakeDeviceKind {
  const asked = params.get('device');
  return FAKE_DEVICE_KINDS.find((k) => k === asked) ?? scenarioInfo(params.get('scenario')).device;
}

const REWRITES: Record<string, string> = {
  'support-triage':
    '\n\nDecide by the main thing the customer needs fixed:\n- billing: payments, refunds, invoices, plan charges\n- bug: the product or an export misbehaves\n- account: login, email, password, access\n- feature_request: asks for something new\nIf a payment problem causes a lock-out, answer billing.',
  'receipt-extract': ' Use the amount labelled total or paid, never a subtotal. Use ISO currency codes such as EUR or GBP and write decimals with a dot.',
  'polite-rewrite': ' Keep it to two sentences at most.',
};
const GENERIC_REWRITE = '\n\nAnswer with the value only, in exactly the format of the expected answers.';

export function rewrittenPrompt(suite: Pick<Suite, 'id' | 'prompt'>): string {
  return suite.prompt + (REWRITES[suite.id] ?? GENERIC_REWRITE);
}

function scaled(ms: number): number {
  return Math.max(FAKE_TIMING.minDelayMs, Math.round(ms * FAKE_TIMING.timeScale));
}

/** The fake hybrid timeout is the Nano one, so a slow recorded answer is capped to settle just inside it. */
function hybridScaled(ms: number): number {
  return Math.min(scaled(ms), FAKE_TIMING.nanoTimeoutMs - FAKE_TIMING.hybridMarginMs);
}

function singleKey(schema: JsonSchema | undefined): { key: string; options: string[] } | null {
  const props = schema?.properties as Record<string, { enum?: unknown[] }> | undefined;
  if (!props) return null;
  const keys = Object.keys(props);
  if (keys.length !== 1) return null;
  const key = keys[0] as string;
  const options = (props[key]?.enum ?? []).filter((o): o is string => typeof o === 'string');
  return { key, options };
}

/** A well-formed answer for a case, so scripted passes and fails look like real model output. */
function answerFor(suite: Suite, expected: string, wrong: boolean): string {
  const schema = parseSchema(suite.schemaText);
  const spec = schema.ok ? singleKey(schema.schema) : null;
  if (spec) {
    const value = wrong ? (spec.options.find((o) => o !== expected) ?? 'unsure') : expected;
    return JSON.stringify({ [spec.key]: value });
  }
  if (schema.ok && schema.schema) return wrong ? '{}' : expected;
  return wrong ? 'I am not sure how to answer that.' : expected;
}

const norm = (s: string) => s.trim().toLowerCase();

function sameAnswer(a: string, b: string): boolean {
  if (norm(a) === norm(b)) return true;
  try {
    return JSON.stringify(JSON.parse(a)) === JSON.stringify(JSON.parse(b));
  } catch {
    return false;
  }
}

export interface FakeBackend {
  script: FakeScript;
  /** Answers for the hybrid modes (ADR-0014). */
  hybrid: FakeHybridScript;
  /** Lets the scripted model answer an authored suite it has never seen. */
  prepare(suite: Suite): void;
}

/** `env` defaults to the scenario's own device and online flag. */
export function createFakeBackend(scenarioName: string, env: Partial<FakeHybridEnvironment> = {}): FakeBackend {
  const info = scenarioInfo(scenarioName);
  const device = env.device ?? info.device;
  const online = env.online ?? info.online;
  const recordings = new Map(listSamples().map((s) => [s.id, loadSample(s.id)]));
  const authored = new Map<string, Suite>();
  const allSuites = (): Suite[] => [...[...recordings.values()].map((r) => r.suite), ...authored.values()];

  const prepare = (suite: Suite) => {
    if (!recordings.has(suite.id)) authored.set(suite.id, suite);
  };

  function locate(text: string): { suite: Suite; index: number; rerun: boolean } | null {
    for (const suite of allSuites()) {
      for (let index = 0; index < suite.cases.length; index++) {
        const input = (suite.cases[index] as Suite['cases'][number]).input;
        if (text === composePrompt(suite.prompt, input)) return { suite, index, rerun: false };
        if (text === composePrompt(rewrittenPrompt(suite), input)) return { suite, index, rerun: true };
      }
    }
    return null;
  }

  const script: FakeScript = (req) => {
    if (req.text.startsWith(JUDGE_INTRO)) return judgeStep(req.text);
    if (req.text.startsWith(FIX_INTRO)) return fixStep(req.text);
    return caseStep(req);
  };

  function caseStep(req: TransportRequest): FakeStep {
    const hit = locate(req.text);
    if (!hit) return { error: 'other', delayMs: 300, message: 'The scripted model has no answer for this request' };
    const { suite, index, rerun } = hit;
    const c = suite.cases[index] as Suite['cases'][number];
    const rec = recordings.get(suite.id);
    const recorded = rec?.outputs[req.side][index];
    const recordedMs = recorded?.latencyMs ?? (req.side === 'nano' ? 800 + (index % 4) * 90 : 1200 + (index % 4) * 110);

    if (req.side === 'cloud') {
      if (scenarioName === 'quota' && index === 2) return { error: 'quota', delayMs: 300, message: 'HTTP 429' };
      const text = recorded?.text ?? answerFor(suite, c.expected, false);
      return { text: scenarioName === 'all-pass' ? answerFor(suite, c.expected, false) : text, delayMs: scaled(recordedMs) };
    }

    // Nano
    if (rerun) {
      const nanoWasWrong = rec ? rec.grades.nano[index]?.result !== 'pass' : index % 3 === 2;
      const cloudWasRight = rec ? rec.grades.cloud[index]?.result === 'pass' : true;
      const fixed = scenarioName === 'fix-improves' || (nanoWasWrong && cloudWasRight);
      const text = fixed || !recorded ? answerFor(suite, c.expected, false) : (recorded.text ?? '');
      return { text, delayMs: scaled(recordedMs) };
    }
    if (scenarioName === 'timeouts' && index % 3 === 2) return { hang: true, lingerMs: FAKE_TIMING.hangLingerMs };
    if (scenarioName === 'invalid-output') {
      if (index === 1) return { text: 'This ticket looks like a bug to me.', delayMs: scaled(recordedMs) };
      if (index === 5) return { text: '{"label": 4}', delayMs: scaled(recordedMs) };
    }
    if (scenarioName === 'all-pass') return { text: answerFor(suite, c.expected, false), delayMs: scaled(recordedMs) };
    if (recorded?.text != null) return { text: recorded.text, delayMs: scaled(recordedMs) };
    return { text: answerFor(suite, c.expected, index % 3 === 2), delayMs: scaled(recordedMs) };
  }

  function judgeStep(text: string): FakeStep {
    const delayMs = scaled(1800);
    if (scenarioName === 'judge-quota') return { error: 'quota', delayMs: 300, message: 'HTTP 429' };
    if (scenarioName === 'judge-invalid') return { text: 'I could not grade these answers.', delayMs };
    const items = parseJudgeItems(text);
    const known = new Map<string, boolean>();
    for (const rec of recordings.values()) {
      rec.suite.cases.forEach((c, i) => {
        for (const side of ['nano', 'cloud'] as const) {
          const answer = (rec.outputs[side][i]?.text ?? '').trim();
          const grade = rec.grades[side][i];
          if (grade) known.set(`${c.input}||${answer}`, grade.result === 'pass');
        }
      });
    }
    const kept = scenarioName === 'judge-missing' ? items.slice(0, -1) : items;
    const grades = kept.map((item) => ({
      id: item.id,
      pass: known.get(`${item.input}||${item.answer}`) ?? sameAnswer(item.answer, item.expected),
    }));
    return { text: JSON.stringify({ grades }), delayMs };
  }

  function fixStep(text: string): FakeStep {
    if (scenarioName === 'fix-quota') return { error: 'quota', delayMs: 300, message: 'HTTP 429' };
    const suite = allSuites().find((s) => text.includes(`Prompt:\n${s.prompt}`));
    const prompt = suite ? rewrittenPrompt(suite) : 'Answer with the value only.';
    return { text: JSON.stringify({ prompt }), delayMs: scaled(2200) };
  }

  // Case numbers below count from 1 and the indexes from 0, as in the plain scenarios ("quota" fails case 3, index 2).
  const hybrid: FakeHybridScript = (req) => {
    const hit = locate(req.text);
    if (!hit) return { error: 'other', delayMs: 300, message: 'The scripted model has no answer for this request' };
    const { suite, index } = hit;
    const c = suite.cases[index] as Suite['cases'][number];
    const rec = recordings.get(suite.id);

    // What the SDK would pick for this mode, device and network.
    let source: 'on_device' | 'in_cloud';
    if (req.mode === 'prefer_on_device') source = device === 'ready' ? 'on_device' : 'in_cloud';
    else if (online) source = 'in_cloud';
    else if (device === 'ready') source = 'on_device';
    else return { error: 'offline', delayMs: 300, message: 'You are offline and the device model is not ready' };

    if (scenarioName === 'hybrid-quota' && index === 2) return { error: 'quota', delayMs: 300, message: 'HTTP 429' };
    if (scenarioName === 'hybrid-timeout' && index === 1) return { hang: true, lingerMs: FAKE_TIMING.hangLingerMs };

    let reported: 'on_device' | 'in_cloud' | null = source;
    if (scenarioName === 'hybrid-fallback' && index % 3 === 2) {
      source = source === 'on_device' ? 'in_cloud' : 'on_device';
      reported = source;
    }
    if (scenarioName === 'hybrid-unknown' && index === 1) reported = null;

    const side = source === 'on_device' ? 'nano' : 'cloud';
    const recorded = rec?.outputs[side][index];
    const recordedMs = recorded?.latencyMs ?? (side === 'nano' ? 800 + (index % 4) * 90 : 1200 + (index % 4) * 110);
    let text = recorded?.text ?? answerFor(suite, c.expected, side === 'nano' && index % 3 === 2);
    if (scenarioName === 'hybrid-invalid' && index === 1) text = 'This ticket looks like a bug to me.';
    return { text, delayMs: hybridScaled(recordedMs), source: reported };
  };

  return { script, hybrid, prepare };
}
