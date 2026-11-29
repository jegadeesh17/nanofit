import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Grade } from '../grade/types';
import type { CaseOutput, Side } from '../models/types';
import { buildReport } from '../report/report';
import { initialRunState, runReducer, type RunAction, type RunState } from '../run/reducer';
import { validateSuite } from '../suite/validate';
import { DEFAULT_SAMPLE_ID, loadSample, provenanceLabel } from './index';
import { detectChromeVersion, downloadRecording, exportRecording, todayIso } from './record';
import type { Recording } from './types';

const META = { chromeVersion: '158', date: '2026-11-28' };

function answer(text: string, latencyMs: number, side: Side): CaseOutput {
  return {
    status: 'ok',
    text,
    parsed: undefined,
    latencyMs,
    source: side === 'nano' ? 'on_device' : 'in_cloud',
  };
}

function validSuite() {
  const v = validateSuite({
    id: 'my-suite',
    name: 'My suite',
    prompt: 'Classify the ticket.',
    schemaText: '',
    cases: [
      { id: 'c1', input: 'a', expected: 'x' },
      { id: 'c2', input: 'b', expected: 'y' },
      { id: 'c3', input: 'c', expected: 'z' },
      { id: 'c4', input: 'd', expected: 'w' },
    ],
  });
  if (!v.ok) throw new Error('fixture suite is invalid');
  return v.suite;
}

/** Drives the real reducer through a live run so the state has the same shape the app produces. */
function gradedLiveRun(): RunState {
  const suite = validSuite();
  const actions: RunAction[] = [{ type: 'run-start', suite, warming: true }, { type: 'warmup-done', ms: 1200 }];
  suite.cases.forEach((_, caseIndex) => {
    for (const side of ['nano', 'cloud'] as const) {
      actions.push({ type: 'event', event: { type: 'call-start', caseIndex, side } });
      actions.push({
        type: 'event',
        event: { type: 'call-end', caseIndex, side, output: answer(`${side}-${caseIndex}`, 100 + caseIndex * 10, side) },
      });
    }
  });
  actions.push(
    { type: 'grading-start' },
    {
      type: 'graded',
      grades: {
        nano: [{ result: 'pass' }, { result: 'pass' }, { result: 'pass' }, { result: 'fail' }],
        cloud: [{ result: 'pass' }, { result: 'pass' }, { result: 'pass' }, { result: 'pass' }],
      },
      judge: 'ok',
    },
  );
  return actions.reduce(runReducer, initialRunState);
}

const outputsOf = (s: RunState) => ({
  nano: s.cells.nano.map((c) => c.output as CaseOutput),
  cloud: s.cells.cloud.map((c) => c.output as CaseOutput),
});

describe('exportRecording', () => {
  it('AC-41: sets formatVersion 1 and recordedOn from the metadata, and never synthetic', () => {
    const rec = exportRecording(gradedLiveRun(), META);
    expect(rec.formatVersion).toBe(1);
    expect(rec.recordedOn).toEqual({ chromeVersion: '158', date: '2026-11-28' });
    expect('synthetic' in rec).toBe(false);
    expect(provenanceLabel(rec)).toBe('Recorded on Chrome 158 · 28 Nov 2026');
  });

  it('writes a plain suite without the validation fields', () => {
    const rec = exportRecording(gradedLiveRun(), META);
    expect(Object.keys(rec.suite).sort()).toEqual(['cases', 'id', 'name', 'prompt', 'schemaText']);
    expect(validateSuite(rec.suite).ok).toBe(true);
  });

  it('keeps the one-time warm-up and omits it when there was none', () => {
    expect(exportRecording(gradedLiveRun(), META).warmupMs).toBe(1200);
    const noWarmup = { ...gradedLiveRun(), warmupMs: null };
    expect('warmupMs' in exportRecording(noWarmup, META)).toBe(false);
  });

  it('AC-40: replaying the export shows the same answers, grades, scores and verdict as the live run', () => {
    const live = gradedLiveRun();
    const rec = exportRecording(live, META);
    // The path a bundled sample takes: JSON, the same suite validation, then open-recording.
    const parsed = JSON.parse(JSON.stringify(rec)) as Recording;
    const valid = validateSuite(parsed.suite);
    if (!valid.ok) throw new Error('exported suite is invalid');
    const replay = runReducer(initialRunState, { type: 'open-recording', recording: parsed, suite: valid.suite });

    expect(replay.mode).toBe('replay');
    expect(replay.recording?.recordedOn).toEqual(META);
    expect(replay.cells).toEqual(live.cells);
    expect(replay.grades).toEqual(live.grades);

    const liveReport = buildReport({ suite: live.suite!, outputs: outputsOf(live), grades: live.grades! });
    const replayReport = buildReport({ suite: valid.suite, outputs: outputsOf(replay), grades: replay.grades! });
    expect(replayReport.nano?.score).toBe(75);
    expect(replayReport.cloud?.score).toBe(100);
    expect(replayReport.nano).toEqual(liveReport.nano);
    expect(replayReport.cloud).toEqual(liveReport.cloud);
    expect(replayReport.verdict.kind).toBe(liveReport.verdict.kind);
    expect(rec.verdict).toBe(replayReport.verdict.kind);
    expect(rec.verdict).toBe('BORDERLINE');
  });

  it('has the same top-level fields as a bundled recording', () => {
    const bundled = Object.keys(loadSample(DEFAULT_SAMPLE_ID)).sort();
    const exported = Object.keys(exportRecording(gradedLiveRun(), META)).sort();
    expect(exported).toEqual(bundled);
  });

  it('rejects a run that is not graded yet', () => {
    const running = runReducer(initialRunState, { type: 'run-start', suite: validSuite(), warming: false });
    expect(() => exportRecording(running, META)).toThrow(/not graded/);
    expect(() => exportRecording(initialRunState, META)).toThrow(/not graded/);
  });

  it('rejects a replay, which was not measured in this browser', () => {
    const rec = exportRecording(gradedLiveRun(), META);
    const replay = runReducer(initialRunState, { type: 'open-recording', recording: rec, suite: validSuite() });
    expect(() => exportRecording(replay, META)).toThrow(/replay/);
  });

  it('rejects a run whose prompt was replaced by a kept fix', () => {
    const proposed = runReducer(gradedLiveRun(), { type: 'fix-proposed', prompt: 'New prompt' });
    const kept = runReducer(proposed, { type: 'fix-keep' });
    expect(() => exportRecording(kept, META)).toThrow(/kept fix/);
  });

  it('rejects a cell without a final answer', () => {
    const live = gradedLiveRun();
    const broken: RunState = {
      ...live,
      cells: { ...live.cells, nano: live.cells.nano.map((c, i) => (i === 1 ? { status: 'queued' as const, output: null } : c)) },
    };
    expect(() => exportRecording(broken, META)).toThrow(/nano case 2/);
  });

  const withOutput = (live: RunState, side: Side, index: number, output: CaseOutput): RunState => ({
    ...live,
    cells: {
      ...live.cells,
      [side]: live.cells[side].map((c, i) => (i === index ? { status: 'final' as const, output } : c)),
    },
  });

  it('refuses a run whose cloud answers include a quota cell, naming the side, case and status', () => {
    const quota: CaseOutput = { status: 'quota', text: null, parsed: undefined, latencyMs: null, source: null, message: 'Limit reached' };
    const run = withOutput(gradedLiveRun(), 'cloud', 2, quota);
    expect(() => exportRecording(run, META)).toThrow(/Cannot export: cloud case 3 is "quota"/);
  });

  it('refuses a run with an offline cell on either side', () => {
    const offline: CaseOutput = { status: 'offline', text: null, parsed: undefined, latencyMs: null, source: null };
    expect(() => exportRecording(withOutput(gradedLiveRun(), 'cloud', 0, offline), META)).toThrow(/cloud case 1 is "offline"/);
    expect(() => exportRecording(withOutput(gradedLiveRun(), 'nano', 3, offline), META)).toThrow(/nano case 4 is "offline"/);
  });

  it.each(['unavailable', 'error'] as const)('refuses a %s cell, which is an environment failure', (status) => {
    const failed: CaseOutput = { status, text: null, parsed: undefined, latencyMs: null, source: null };
    expect(() => exportRecording(withOutput(gradedLiveRun(), 'nano', 0, failed), META)).toThrow(new RegExp(`is "${status}"`));
  });

  it.each(['invalid', 'timeout'] as const)('still exports a %s cell, which is the model’s own behavior', (status) => {
    const miss: CaseOutput = { status, text: null, parsed: undefined, latencyMs: status === 'invalid' ? 90 : null, source: 'on_device' };
    const rec = exportRecording(withOutput(gradedLiveRun(), 'nano', 1, miss), META);
    expect(rec.outputs.nano[1]?.status).toBe(status);
  });

  it('refuses a judged run where one grade is not-graded, naming the side and case', () => {
    const live = gradedLiveRun();
    const grades = { nano: live.grades!.nano, cloud: live.grades!.cloud.map((g, i): Grade => (i === 1 ? { result: 'not-graded', why: 'quota' } : g)) };
    expect(() => exportRecording({ ...live, grades }, META)).toThrow(/Cannot export: cloud case 2 is not graded/);
  });

  it.each(['incomplete', 'quota', 'offline', 'error'] as const)('refuses a run whose judge ended as %s', (judge) => {
    expect(() => exportRecording({ ...gradedLiveRun(), judge }, META)).toThrow(new RegExp(`Cannot export: grading did not finish \\(judge: ${judge}\\)`));
  });

  it('refuses a run with no judge outcome recorded', () => {
    expect(() => exportRecording({ ...gradedLiveRun(), judge: null }, META)).toThrow(/grading did not finish/);
  });

  it('exports a run whose judge was not needed', () => {
    expect(exportRecording({ ...gradedLiveRun(), judge: 'not-needed' }, META).verdict).toBe('BORDERLINE');
  });

  it('rounds a fractional warm-up to a whole number of milliseconds', () => {
    const rec = exportRecording({ ...gradedLiveRun(), warmupMs: 1234.567 }, META);
    expect(rec.warmupMs).toBe(1235);
    expect(Number.isInteger(rec.warmupMs)).toBe(true);
  });

  it('rejects malformed metadata', () => {
    const live = gradedLiveRun();
    expect(() => exportRecording(live, { chromeVersion: '', date: '2026-11-28' })).toThrow(/Chrome version/);
    expect(() => exportRecording(live, { chromeVersion: '158.0.1', date: '2026-11-28' })).toThrow(/Chrome version/);
    expect(() => exportRecording(live, { chromeVersion: '158', date: '28/11/2026' })).toThrow(/YYYY-MM-DD/);
  });
});

describe('detectChromeVersion', () => {
  const nav = (o: object) => o as Navigator;

  it('reads the major version from userAgentData', () => {
    const n = nav({
      userAgent: 'x',
      userAgentData: { brands: [{ brand: 'Not.A/Brand', version: '99' }, { brand: 'Google Chrome', version: '158' }] },
    });
    expect(detectChromeVersion(n)).toBe('158');
  });

  it('falls back to the UA string', () => {
    const ua = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.7000.1 Safari/537.36';
    expect(detectChromeVersion(nav({ userAgent: ua }))).toBe('158');
  });

  it('returns null when the browser is not Chrome', () => {
    expect(detectChromeVersion(nav({ userAgent: 'Mozilla/5.0 Firefox/130.0' }))).toBeNull();
  });
});

describe('todayIso', () => {
  it('formats a local date as YYYY-MM-DD', () => {
    expect(todayIso(new Date(2026, 10, 8))).toBe('2026-11-08');
  });
});

describe('downloadRecording', () => {
  afterEach(() => vi.restoreAllMocks());

  it('downloads the recording as pretty JSON named after the suite', async () => {
    const rec = exportRecording(gradedLiveRun(), META);
    let blob: Blob | null = null;
    URL.createObjectURL = vi.fn((b: Blob | MediaSource) => {
      blob = b as Blob;
      return 'blob:fake';
    });
    URL.revokeObjectURL = vi.fn();
    let name = '';
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      name = this.download;
    });

    downloadRecording(rec);

    expect(name).toBe('my-suite.json');
    expect(URL.revokeObjectURL).not.toHaveBeenCalled();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:fake');
    expect(document.querySelector('a[download]')).toBeNull();
    expect(JSON.parse(await (blob as unknown as Blob).text())).toEqual(JSON.parse(JSON.stringify(rec)));
  });
});
