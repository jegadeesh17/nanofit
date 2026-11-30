import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { CONFIG } from './config';
import type { DeviceProbe } from './device/types';
import { UNAVAILABLE_REASONS } from './device/types';
import { useDevice } from './device/useDevice';
import type { ModelServices } from './models';
import { parseScreen, screenUrl } from './nav/screens';
import { useScreen } from './nav/useScreen';
import { DEFAULT_SAMPLE_ID, hasSample, listSamples, loadSample, provenanceLabel } from './samples';
import { fitMapGroups } from './samples/fitMap';
import { detectChromeVersion, downloadRecording, exportRecording, todayIso } from './samples/record';
import { FitMapScreen } from './screens/FitMapScreen';
import { FixScreen } from './screens/FixScreen';
import { ResultsScreen } from './screens/ResultsScreen';
import { RunScreen } from './screens/RunScreen';
import { SetupScreen, type SuiteOption } from './screens/SetupScreen';
import { UseScreen } from './screens/UseScreen';
import { WelcomeScreen } from './screens/WelcomeScreen';
import { buildSnippet, recommendedMode } from './snippet';
import { saveDraft } from './storage';
import { blankSuite, isBlank, newId, useSuiteDraft } from './storage/useSuiteDraft';
import { describeIssue, validateSuite } from './suite/validate';
import type { Suite } from './suite/types';
import { hybridModeFor, suiteSignature } from './run/hybrid';
import { DEFAULT_RUN_OPTIONS } from './run/runner';
import { currentStage, STAGES, stageIndex } from './run/stage';
import { useHybridTest } from './run/useHybridTest';
import { useRun } from './run/useRun';
import { caseChanges, caseRows, cloudSetupProblem, coverageOf, FAILING, hybridSummary, hybridTag, MARK_LABEL, missSummary, type MarkKind } from './run/view';
import type { HelpLink } from './ui/CaseRow';
import { FixPanel } from './ui/FixPanel';
import { Gauge } from './ui/Gauge';
import type { HybridRow } from './ui/HybridPanel';
import { GaugePair } from './ui/GaugePair';
import { Measured } from './ui/Measured';
import { Notices, type Notice } from './ui/Notices';
import { StageBar } from './ui/StageBar';
import { SuiteEditor } from './ui/SuiteEditor';
import { TopBar } from './ui/TopBar';
import { VERDICT_TEXT } from './ui/VerdictBlock';
import styles from './App.module.css';

export interface AppProps {
  services: ModelServices;
  probe: DeviceProbe;
  params: URLSearchParams;
}

const DRAFT = 'draft';
const NO_CELLS = { nano: [], cloud: [] };
const NO_GRADES = { nano: null, cloud: null };

const signature = (s: Pick<Suite, 'prompt' | 'schemaText' | 'cases'>) =>
  JSON.stringify([s.prompt, s.schemaText, s.cases.map((c) => [c.input, c.expected])]);

function initialSampleId(params: URLSearchParams, fallback: string | undefined): string {
  const asked = params.get('sample');
  if (asked && hasSample(asked)) return asked;
  return fallback && hasSample(fallback) ? fallback : DEFAULT_SAMPLE_ID;
}

/** True when the saved suite holds nothing the user wrote: empty, or an unedited copy of a sample. */
const isDisposable = (saved: Suite) => isBlank(saved) || listSamples().some((s) => signature(loadSample(s.id).suite) === signature(saved));

/**
 * The suite on screen at load. The user's saved suite opens by default, unless the address asks for something
 * else: a named sample, an automatic run, or a step that shows results of the sample.
 */
function initialSelection(params: URLSearchParams, autorun: boolean, saved: Suite | null, exampleId: string): string {
  const screen = parseScreen(params.get('step'));
  const addressed = params.has('sample') || autorun || (screen !== 'welcome' && screen !== 'setup' && screen !== 'fitmap');
  return !addressed && saved && !isDisposable(saved) ? DRAFT : exampleId;
}

const HYBRID_WAIT = 'Wait for the hybrid-mode test to finish.';

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export default function App({ services, probe, params }: AppProps) {
  const device = useDevice(probe);
  // A link may start a run on load only in the fake build, so a shared link can never spend the cloud quota.
  const autorun = services.simulated && params.get('autorun') === '1';
  const drafts = useSuiteDraft();
  const nav = useScreen(params);
  const exampleId = useMemo(() => initialSampleId(params, services.defaultSample), [params, services.defaultSample]);
  const [selected, setSelected] = useState<string>(() => initialSelection(params, autorun, drafts.draft, exampleId));
  // The sample whose recorded results are still on screen after its suite was kept as the user's copy.
  const [resultsFrom, setResultsFrom] = useState<string | null>(null);
  // Set after a kept fix was saved as a copy of a sample, and after Keep was declined.
  const [keptCopyOf, setKeptCopyOf] = useState<{ prompt: string; name: string } | null>(null);
  const [declinedKeep, setDeclinedKeep] = useState<string | null>(null);
  const [editorOpen, setEditorOpen] = useState(false);
  const [editorNotice, setEditorNotice] = useState<{ text: string; sampleId?: string } | null>(null);
  const opener = useRef<HTMLElement | null>(null);
  const autorunDone = useRef(false);
  const baseTitle = useRef(document.title);
  // Which screen opened the fit map, so Back returns there. Kept in memory only: after a reload Back goes to the welcome screen.
  const [fitMapFrom, setFitMapFrom] = useState<'welcome' | 'setup' | null>(null);

  const nanoReady = device.status?.kind === 'ready';

  const run = useRun({
    client: services.client,
    probe,
    nanoReady,
    options: { ...DEFAULT_RUN_OPTIONS, nanoTimeoutMs: services.timeouts.nanoMs, cloudTimeoutMs: services.timeouts.cloudMs },
    minGradingMs: 700,
    prepare: services.prepare,
  });
  const { state, view, actions } = run;

  // One client for the runs and the hybrid-mode test, so pacing, counters and abandoned calls are shared.
  const hybrid = useHybridTest({
    client: services.client,
    nanoReady,
    timeoutMs: services.timeouts.hybridMs,
    settleCapMs: CONFIG.settleCapMs,
    abandonedCallPolicy: CONFIG.abandonedCallPolicy,
  });
  const clearHybrid = hybrid.clear;

  // The suite on screen: a bundled sample (read-only) or the authored draft.
  const sampleId = selected === DRAFT ? null : selected;
  const recordingId = sampleId ?? resultsFrom;
  const recording = useMemo(() => (recordingId && hasSample(recordingId) ? loadSample(recordingId) : null), [recordingId]);
  const baseSuite: Suite = useMemo(() => {
    if (selected === DRAFT) return drafts.draft ?? blankSuite();
    return (recording ?? loadSample(DEFAULT_SAMPLE_ID)).suite;
  }, [selected, drafts.draft, recording]);
  const suite = baseSuite;
  const validation = useMemo(() => validateSuite(suite), [suite]);

  // Every screen that shows results can be opened by address, so the recorded sample is loaded without a click.
  useEffect(() => {
    if (recording) {
      const v = validateSuite(recording.suite);
      if (v.ok) actions.openRecording(recording, v.suite);
    }
    // Runs once for the suite selected on load; later switches go through selectSuite.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const hybridRunning = hybrid.running;
  const startRun = useCallback(() => {
    if (!validation.ok || hybridRunning) return;
    clearHybrid();
    void actions.run(validation.suite);
  }, [validation, actions, hybridRunning, clearHybrid]);

  // A fix request or a Nano re-run starts a model call of its own, so the hybrid rows go and none can overlap.
  const suggestFix = () => {
    if (hybridRunning) return;
    clearHybrid();
    void actions.suggestFix();
  };
  const rerunNano = () => {
    if (hybridRunning) return;
    clearHybrid();
    void actions.rerunNano();
  };
  const discardFix = () => {
    clearHybrid();
    actions.discardFix();
  };

  const { go } = nav;
  useEffect(() => {
    if (autorun && device.status && !autorunDone.current && validation.ok) {
      autorunDone.current = true;
      startRun();
      if (nav.screen === 'welcome' || nav.screen === 'setup') go('run');
    }
  }, [autorun, device.status, validation, startRun, nav.screen, go]);

  // The screen's name in the tab title, and the top of the page for each new screen.
  useEffect(() => {
    if (nav.screen === 'welcome') document.title = baseTitle.current;
    else if (nav.screen === 'fitmap') document.title = 'Fit map · NanoFit';
    else document.title = `${STAGES.find((s) => s.id === nav.screen)?.label ?? ''} · NanoFit`;
    if (nav.navigated) document.documentElement.scrollTop = 0;
  }, [nav.screen, nav.navigated]);

  function openRecordingFor(id: string) {
    const rec = loadSample(id);
    const v = validateSuite(rec.suite);
    clearHybrid();
    actions.reset();
    if (v.ok) actions.openRecording(rec, v.suite);
  }

  // Only an explicit activation of the "New suite…" button gets here; arrow keys through the sample list never do.
  const startNewSuite = () => {
    if (drafts.draft && !isBlank(drafts.draft) && !window.confirm('Start a new suite? Your saved suite will be replaced.')) return;
    drafts.setDraft(blankSuite());
    setSelected(DRAFT);
    setEditorNotice(null);
    setResultsFrom(null);
    clearHybrid();
    actions.reset();
    openEditor();
  };

  const selectSuite = (value: string) => {
    setSelected(value);
    setEditorNotice(null);
    setResultsFrom(null);
    if (value === DRAFT) {
      clearHybrid();
      actions.reset();
    }
    else if (hasSample(value)) openRecordingFor(value);
  };

  function openEditor() {
    opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setEditorOpen(true);
  }

  function closeEditor() {
    setEditorOpen(false);
    queueMicrotask(() => opener.current?.focus());
  }

  const copyOf = (sample: Suite): Suite => ({ ...sample, id: newId(), name: `${sample.name} (copy)`, cases: sample.cases.map((c) => ({ ...c, id: newId() })) });

  function copyIntoDraft(sample: Suite, note: string) {
    drafts.setDraft(copyOf(sample));
    setEditorNotice({ text: note });
  }

  function keepFix() {
    const prompt = state.fix.prompt;
    if (prompt === null) return;
    setDeclinedKeep(null);
    if (selected === DRAFT) {
      drafts.update({ prompt });
      setKeptCopyOf(null);
      clearHybrid();
      actions.keepFix();
      return;
    }
    // A sample is read-only, so the kept prompt is saved as the user's own copy of it.
    const saved = drafts.draft;
    if (saved && !isDisposable(saved) && !window.confirm(`Save the suggested prompt as your suite? This replaces your saved suite, “${saved.name}”, with a copy of “${baseSuite.name}”.`)) {
      setDeclinedKeep(prompt);
      return;
    }
    const copy = copyOf({ ...baseSuite, prompt });
    saveDraft(copy);
    drafts.setDraft(copy);
    setEditorNotice({ text: `You are editing a copy of “${baseSuite.name}”. The sample stays unchanged.` });
    setKeptCopyOf({ prompt, name: baseSuite.name });
    setResultsFrom(selected);
    setSelected(DRAFT);
    clearHybrid();
    actions.keepFix();
  }

  function loadSampleIntoEditor(id: string) {
    if (!hasSample(id)) return;
    const sample = loadSample(id);
    const current = drafts.draft;
    const untouched = !current || isDisposable(current);
    if (!untouched && !window.confirm('Replace what is in the editor with this sample?')) return;
    copyIntoDraft(sample.suite, `You are editing a copy of “${sample.suite.name}”. The sample stays unchanged.`);
    setResultsFrom(null);
    setSelected(DRAFT);
    clearHybrid();
  }

  function onEdit() {
    if (selected !== DRAFT) {
      clearHybrid();
      if (drafts.draft && !isBlank(drafts.draft)) {
        setEditorNotice({
          text: 'Sample suites are read-only. Your saved suite is open instead.',
          sampleId: baseSuite.id,
        });
      } else {
        copyIntoDraft(baseSuite, `You are editing a copy of “${baseSuite.name}”. The sample stays unchanged.`);
      }
      setSelected(DRAFT);
    }
    openEditor();
  }

  /** Opens a sample's finished recorded run on the Results step, with no model call. */
  function showSample(id: string) {
    setSelected(id);
    setEditorNotice(null);
    setResultsFrom(null);
    openRecordingFor(id);
    go('results');
  }

  /** The welcome screen's first choice: the example sample, straight to its results. */
  const showExample = () => showSample(exampleId);

  function openFitMap(from: 'welcome' | 'setup') {
    setFitMapFrom(from);
    go('fitmap');
  }

  function startOver() {
    setSelected(exampleId);
    setEditorNotice(null);
    setResultsFrom(null);
    openRecordingFor(exampleId);
    go('welcome', { restart: true });
  }

  const issues = validation.ok ? [] : validation.issues;
  const maxTokens = validation.maxTokenEstimate;

  // Results on screen versus the suite as it is now.
  const resultsSuite = state.suite;
  const hasResults = resultsSuite !== null && (state.phase === 'done' || state.phase === 'grading' || state.phase === 'running' || state.phase === 'warming');
  const stale = resultsSuite !== null && state.phase === 'done' && signature(resultsSuite) !== signature(suite);
  const running = state.phase === 'warming' || state.phase === 'running' || state.phase === 'grading';
  const fixBusy = ['requesting', 'warming', 'rerunning', 'grading'].includes(state.fix.status);
  const runBusy = running || fixBusy;
  const busy = runBusy || hybridRunning;

  // Which steps the bar lets the visitor open: those already visited, plus any the work itself has reached.
  const reached = Math.max(nav.furthest, stageIndex(currentStage({ phase: state.phase, stale, fix: state.fix.status })));

  const rowsSuite = hasResults && resultsSuite ? resultsSuite : suite;
  const rows = useMemo(
    () => caseRows(rowsSuite, hasResults ? view.cells : NO_CELLS, hasResults ? view.grades : NO_GRADES),
    [rowsSuite, hasResults, view.cells, view.grades],
  );

  // The Run screen shows only a live run; a recording or an edited suite shows an empty run.
  const liveRun = state.mode === 'live' && state.phase !== 'idle' && state.suite !== null;
  const runRows = useMemo(
    () => caseRows(liveRun && state.suite ? state.suite : suite, liveRun ? state.cells : NO_CELLS, liveRun ? (state.grades ?? NO_GRADES) : NO_GRADES),
    [liveRun, state.suite, state.cells, state.grades, suite],
  );
  const runDone = liveRun && state.phase === 'done' && !stale;

  const originalNanoGrades = state.grades?.nano ?? null;
  const rerunGrades = state.fix.rerun?.grades ?? null;
  const fixChanges = useMemo(() => (originalNanoGrades && rerunGrades ? caseChanges(originalNanoGrades, rerunGrades) : null), [originalNanoGrades, rerunGrades]);

  const shown = view.shown;
  const nanoHelp: HelpLink | null = useMemo(() => {
    const s = device.status;
    if (!s || s.kind === 'ready') return null;
    if (s.kind === 'unavailable') return { reason: UNAVAILABLE_REASONS[s.reason], url: s.helpUrl };
    if (s.kind === 'needs-download') return { reason: 'The on-device model is not downloaded yet. Use “Download model” at the top.' };
    return { reason: 'The on-device model is still downloading.' };
  }, [device.status]);

  // Suggest a fix: enabled with at least one Nano fail, Nano ready, a connection and a live result (AC-31, AC-62).
  // A replay is last, so a missing Nano or connection is named first; before and after must come from the same device.
  const nanoFails = rows.filter((r) => FAILING.has(r.nano.mark));
  const hasNanoFail = nanoFails.length > 0;
  const online = services.isOnline();
  // The same reason stops the re-run, which calls Nano only.
  const nanoNotReadyReason = nanoReady ? null : device.status?.kind === 'needs-download' ? 'Download the Nano model first.' : 'Nano is not available on this device.';
  let fixDisabledReason: string | null = null;
  if (hybridRunning) fixDisabledReason = HYBRID_WAIT;
  else if (!hasNanoFail) fixDisabledReason = 'Nano passed every case, so there is nothing to fix.';
  else if (nanoNotReadyReason) fixDisabledReason = nanoNotReadyReason;
  else if (!online) fixDisabledReason = 'Needs a connection.';
  else if (state.mode === 'replay') fixDisabledReason = 'Run live first, so before and after are measured on this device.';

  // Where the numbers on the results screen came from.
  const label = recording && state.mode === 'replay' ? provenanceLabel(recording) : null;
  const meta: ReactNode[] = [];
  if (state.mode === 'replay' && recording && !stale) {
    meta.push(
      recording.recordedOn ? (
        <time dateTime={recording.recordedOn.date}>{label}</time>
      ) : (
        <span>{label}</span>
      ),
    );
  } else if (state.phase === 'idle' || stale) {
    meta.push(stale ? 'Edited since the last run' : 'Not run yet');
  } else {
    meta.push(services.simulated ? 'Live run · simulated answers' : 'Live run on this device');
  }
  meta.push(plural(suite.cases.length, 'case', 'cases'));
  if (state.mode === 'replay' && !stale && state.phase === 'done') meta.push('replay');

  const currentCase = (() => {
    const side = state.cells.nano.some((c) => c.status === 'running') ? 'on-device' : 'cloud';
    const cells = side === 'on-device' ? state.cells.nano : state.cells.cloud;
    const i = cells.findIndex((c) => c.status === 'running');
    return i >= 0 ? { n: i + 1, side } : null;
  })();

  let status = 'Not started yet.';
  if (liveRun) {
    if (state.phase === 'warming') status = 'Warming up Nano · not timed';
    else if (state.phase === 'running') status = currentCase ? `Running case ${currentCase.n} of ${runRows.length} on ${currentCase.side === 'on-device' ? 'Nano' : 'the cloud'}` : 'Running';
    else if (state.phase === 'grading') status = resultsSuite?.exactMatch ? 'Grading answers by exact match' : 'Grading answers with one cloud call';
    else status = fixBusy ? '' : 'Run finished.';
  }

  // Gauges.
  const nanoWarming = state.phase === 'warming' || state.fix.status === 'warming';
  const marksOf = (list: typeof rows, side: 'nano' | 'cloud'): MarkKind[] => list.map((r) => r[side].mark);
  const nanoUnavailable = (shown !== null && shown.nano === null) || (state.mode === 'live' && state.phase !== 'idle' && !nanoReady);

  // With no cloud score, the gauge says what its cells say ("Offline", "Limit reached"); it only falls back to a general line when the cloud ran cases that could not be scored.
  const cloudCoverage = coverageOf(marksOf(rows, 'cloud'), rows.length);
  const cloudEmptyReason = cloudCoverage.kind === 'none' ? cloudCoverage.word : 'No cloud result';

  // During and after a Nano-only re-run the cloud side is the original run's, so its gauge says so (the same condition useRun uses for rerunActive).
  const cloudUnchanged = state.fix.rerun !== null && ['warming', 'rerunning', 'grading', 'done', 'kept'].includes(state.fix.status);

  const resultsGauges = (
    <GaugePair>
      <Gauge
        side="nano"
        title="ON-DEVICE"
        engine="Gemini Nano"
        marks={marksOf(rows, 'nano')}
        caseCount={rows.length}
        summary={hasResults && !stale ? (shown?.nano ?? null) : null}
        pending={state.phase !== 'done' || ['warming', 'rerunning', 'grading'].includes(state.fix.status)}
        sweeping={state.phase === 'grading' || state.fix.status === 'grading'}
        before={state.fix.nanoBefore && view.reportAfter ? state.fix.nanoBefore.score : null}
        centerNote={nanoWarming ? { primary: 'Warming up Nano', secondary: 'not timed' } : undefined}
        emptyReason={nanoUnavailable ? 'Not available' : undefined}
      />
      <Gauge
        side="cloud"
        title="CLOUD"
        engine="Cloud Gemini"
        marks={marksOf(rows, 'cloud')}
        caseCount={rows.length}
        summary={hasResults && !stale ? (shown?.cloud ?? null) : null}
        pending={state.phase !== 'done'}
        sweeping={state.phase === 'grading'}
        emptyReason={shown !== null && shown.cloud === null ? cloudEmptyReason : undefined}
        unchangedNote={cloudUnchanged ? 'Cloud answers unchanged' : undefined}
      />
    </GaugePair>
  );

  const runReport = runDone ? view.report : null;
  const runGauges = (
    <GaugePair>
      <Gauge
        side="nano"
        title="ON-DEVICE"
        engine="Gemini Nano"
        marks={marksOf(runRows, 'nano')}
        caseCount={runRows.length}
        summary={runReport?.nano ?? null}
        pending={!runDone}
        sweeping={state.phase === 'grading'}
        centerNote={state.phase === 'warming' ? { primary: 'Warming up Nano', secondary: 'not timed' } : undefined}
        emptyReason={liveRun && !nanoReady ? 'Not available' : undefined}
      />
      <Gauge
        side="cloud"
        title="CLOUD"
        engine="Cloud Gemini"
        marks={marksOf(runRows, 'cloud')}
        caseCount={runRows.length}
        summary={runReport?.cloud ?? null}
        pending={!runDone}
        sweeping={state.phase === 'grading'}
      />
    </GaugePair>
  );

  // Notices.
  const notices: Notice[] = [];
  if (recording?.synthetic && state.mode === 'replay' && !stale) {
    notices.push({ id: 'synthetic', text: recording.synthetic.note });
  }
  if (device.status?.kind === 'unavailable' && state.mode === 'replay' && !stale && state.phase === 'done') {
    notices.push({ id: 'nano-recorded', text: 'Nano is not available here. The on-device results below are the recorded ones, so you can still compare.' });
  }
  if (state.quotaHit) {
    notices.push({ id: 'quota', text: 'Cloud limit reached, try again in a minute', role: 'alert' });
  }
  const setupProblem = cloudSetupProblem(state.cells.cloud);
  if (setupProblem) {
    notices.push({
      id: 'setup',
      text: `App Check or API setup problem: the cloud model rejected at least one call. ${setupProblem.detail ? `${setupProblem.detail} ` : ''}Check the App Check and Firebase setup, then run again.`,
      role: 'alert',
    });
  }
  const gradeFailed = state.judge === 'quota' || state.judge === 'offline' || state.judge === 'error' || state.judge === 'incomplete';
  const offlineSeen = state.cells.cloud.some((c) => c.output?.status === 'offline');
  if (offlineSeen) {
    notices.push({ id: 'offline', text: 'You are offline. Nano still ran; every cloud cell says Offline. Reconnect and run again to compare.' });
  }
  if (state.phase === 'done' && gradeFailed) {
    const text =
      state.judge === 'quota'
        ? 'Cloud limit reached, try again in a minute. The answers are kept; grading did not run.'
        : state.judge === 'offline'
          ? 'Grading needs a connection, so these answers are not graded and count as fails.'
          : 'Grading was incomplete. Answers marked Not graded count as fails.';
    notices.push({
      id: 'grading',
      text,
      role: state.judge === 'quota' ? 'alert' : 'status',
      action: state.judge === 'offline' && !online ? undefined : { label: 'Retry grading', run: () => void actions.retryGrading() },
    });
  }
  const runNotices = notices.filter((n) => ['quota', 'setup', 'offline', 'grading'].includes(n.id));

  // The cases Nano got wrong come first; every other case sits behind Details.
  const cloudOnlyMissRows = rows.filter((r) => !FAILING.has(r.nano.mark) && FAILING.has(r.cloud.mark));
  const passed = rows.filter((r) => !FAILING.has(r.nano.mark));
  const done = state.phase === 'done' && shown !== null;
  const resultsReady = done && !stale;

  // Dev builds on the real services can save a graded live run as a sample recording. A kept fix replaced the prompt the
  // answers were measured with, so the button goes away then. Production builds drop this branch entirely.
  const saveRecording =
    import.meta.env.DEV && !services.simulated && state.mode === 'live' && resultsReady && state.fix.status !== 'kept'
      ? () => {
          const chromeVersion = detectChromeVersion();
          if (chromeVersion === null) throw new Error('Chrome did not report its version, so the recording cannot be dated.');
          downloadRecording(exportRecording(state, { chromeVersion, date: todayIso() }));
        }
      : undefined;

  const verdictKind = shown?.verdict.kind;
  const snippet = shown
    ? buildSnippet({ verdict: shown.verdict.kind, prompt: suite.prompt, schema: validation.ok ? validation.suite.schema : undefined })
    : '';
  const modeNote =
    shown && (shown.verdict.kind === 'BORDERLINE' || shown.verdict.kind === 'CANT_MEASURE')
      ? 'Borderline and unmeasured results default to the cloud, with a comment in the code saying why.'
      : shown
        ? `Configured for ${VERDICT_TEXT[shown.verdict.kind]}, with this suite’s prompt${validation.ok && validation.suite.schema ? ' and schema' : ''}.`
        : '';

  const options: SuiteOption[] = [
    ...listSamples().map((s) => ({
      value: s.id,
      label: s.synthetic ? `${s.name} (synthetic)` : s.name,
      taskType: s.taskType,
      verdict: VERDICT_TEXT[s.verdict],
    })),
    ...(drafts.draft ? [{ value: DRAFT, label: drafts.draft.name.trim() || 'My suite' }] : []),
  ];

  const runBlockedReason = issues.length > 0 ? describeIssue(issues[0] as (typeof issues)[number]) : null;

  // The hybrid-mode test: rows are shown only for the suite and mode it was started with. The first matching reason wins.
  const hybridMode = verdictKind ? hybridModeFor(verdictKind) : null;
  const hybridShown = hybridMode !== null && hybrid.state.status !== 'idle' && hybrid.state.mode === hybridMode && hybrid.state.suiteKey === suiteSignature(suite);
  let hybridDisabledReason: string | null = runBlockedReason;
  if (running) hybridDisabledReason = 'Wait for the run to finish.';
  else if (fixBusy) hybridDisabledReason = 'Wait for the fix to finish.';
  else if (hybridRunning) hybridDisabledReason = 'The hybrid-mode test is running.';
  const hybridRows: HybridRow[] =
    hybridShown && hybridMode
      ? suite.cases.map((c, i) => {
          const cell = hybrid.state.cells[i];
          const output = cell?.output ?? null;
          if (!cell || cell.status === 'queued') return { input: c.input, answer: null, tag: null, word: MARK_LABEL.queued };
          if (cell.status === 'running' || !output) return { input: c.input, answer: null, tag: null, word: MARK_LABEL.running };
          const answer = output.text !== null && output.text.trim() !== '' ? output.text.trim() : null;
          return { input: c.input, answer, tag: hybridTag(output, hybridMode), word: output.status === 'ok' ? null : MARK_LABEL[output.status] };
        })
      : [];
  const startHybrid = () => {
    if (hybridMode === null || hybridDisabledReason !== null || !validation.ok) return;
    hybrid.start(validation.suite, hybridMode);
  };
  const emptyText = stale
    ? 'You changed the suite after the last run. Run it again to see results for the new version.'
    : 'Run the test first. It measures Nano and the cloud on your cases.';
  const shared = { direction: nav.direction, focusOnEnter: nav.navigated };
  // The ten rows are derived from the recordings only when the fit map is shown, never at module load.
  const fitMapView = useMemo(() => (nav.screen === 'fitmap' ? fitMapGroups() : null), [nav.screen]);
  const setupMeta = [plural(suite.cases.length, 'case', 'cases'), selected === DRAFT ? 'your suite' : 'recorded sample'].join(' · ');

  function renderScreen() {
    switch (nav.screen) {
      case 'welcome':
        return (
          <WelcomeScreen
            onExample={showExample}
            onOwn={() => go('setup')}
            fitMapHref={screenUrl(window.location, 'fitmap')}
            onFitMap={() => openFitMap('welcome')}
            {...shared}
          />
        );

      case 'fitmap':
        return <FitMapScreen groups={fitMapView ?? []} onOpen={showSample} onBack={() => go(fitMapFrom ?? 'welcome')} {...shared} />;

      case 'setup':
        return (
          <SetupScreen
            options={options}
            selected={selected}
            onSelect={selectSuite}
            onNewSuite={startNewSuite}
            fitMapHref={screenUrl(window.location, 'fitmap')}
            onFitMap={() => openFitMap('setup')}
            suiteName={suite.name}
            meta={setupMeta}
            prompt={suite.prompt}
            cases={suite.cases}
            syntheticNote={selected !== DRAFT && recording?.synthetic ? recording.synthetic.note : null}
            onEdit={onEdit}
            blockedReason={runBlockedReason}
            onBack={() => go('welcome')}
            onNext={() => go('run')}
            {...shared}
          />
        );

      case 'run':
        return (
          <RunScreen
            suiteName={suite.name}
            caseCount={suite.cases.length}
            gauges={runGauges}
            rows={runRows}
            status={status}
            notices={<Notices notices={runNotices} />}
            running={runBusy}
            done={runDone}
            resultsReady={resultsReady}
            checkingDevice={device.status === null}
            blockedReason={hybridRunning ? HYBRID_WAIT : runBlockedReason}
            onStart={startRun}
            onBack={() => go('setup')}
            onNext={() => go('results')}
            {...shared}
          />
        );

      case 'results':
        return (
          <ResultsScreen
            ready={resultsReady}
            emptyText={emptyText}
            suiteName={suite.name}
            meta={meta}
            notices={<Notices notices={notices} />}
            gauges={resultsGauges}
            verdict={shown?.verdict ?? null}
            wrongRows={nanoFails}
            wrongSummary={missSummary(marksOf(nanoFails, 'nano'), 'Nano', 'on-device')}
            passedRows={passed}
            passedSummary={missSummary(marksOf(cloudOnlyMissRows, 'cloud'), 'cloud', 'only in the cloud')}
            nanoHelp={nanoHelp}
            cloudModel={CONFIG.cloudModel}
            nanoSummary={shown?.nano ?? null}
            cloudSummary={shown?.cloud ?? null}
            measured={
              <Measured
                caseCount={rows.length}
                exactMatch={validation.ok ? validation.suite.exactMatch : null}
                warmupMs={state.warmupMs}
                nanoTimeoutSec={Math.round(CONFIG.nanoTimeoutMs / 1000)}
                cloudModel={CONFIG.cloudModel}
                verdictRule={CONFIG.verdict}
                recordedLabel={state.mode === 'replay' && recording?.recordedOn && !stale ? provenanceLabel(recording) : null}
                syntheticNote={state.mode === 'replay' && recording?.synthetic && !stale ? recording.synthetic.note : null}
                simulated={services.simulated}
              />
            }
            onBack={() => go('run')}
            onNext={() => go('fix')}
            onRun={() => go('run')}
            onExportRecording={saveRecording}
            {...shared}
          />
        );

      case 'fix':
        return (
          <FixScreen
            ready={resultsReady}
            emptyText={emptyText}
            idle={state.fix.status === 'idle'}
            kept={state.fix.status === 'kept'}
            nanoMisses={nanoFails.length}
            caseCount={rows.length}
            disabledReason={fixDisabledReason}
            busy={busy}
            panel={
              <FixPanel
                fix={state.fix}
                originalPrompt={suite.prompt}
                after={view.reportAfter?.nano ?? null}
                changes={fixChanges}
                rerunDone={state.fix.rerun?.cells.filter((c) => c.status === 'final').length ?? 0}
                caseCount={rows.length}
                savedCopyOf={keptCopyOf && keptCopyOf.prompt === state.fix.prompt ? keptCopyOf.name : null}
                notSaved={declinedKeep !== null && declinedKeep === state.fix.prompt}
                rerunDisabledReason={hybridRunning ? HYBRID_WAIT : nanoNotReadyReason}
                onRerun={rerunNano}
                onKeep={keepFix}
                onDiscard={discardFix}
                onRetry={suggestFix}
              />
            }
            note={state.mode === 'replay' && !stale && state.fix.status === 'proposed' ? 'The re-run uses Nano on this device. The recorded cloud results stay as they are.' : null}
            onSuggest={suggestFix}
            onBack={() => go('results')}
            onNext={() => go('use')}
            onRun={() => go('run')}
            {...shared}
          />
        );

      case 'use':
        return (
          <UseScreen
            ready={resultsReady && verdictKind !== undefined}
            emptyText={emptyText}
            mode={verdictKind ? recommendedMode(verdictKind) : ''}
            modeNote={modeNote}
            snippet={snippet}
            hybrid={{
              modeLabel: hybridMode ? hybridMode.toUpperCase() : '',
              disabledReason: hybridDisabledReason,
              running: hybridRunning,
              rows: hybridRows,
              summary: hybridShown && hybridMode ? hybridSummary(hybrid.state.cells, hybridMode) : null,
              quotaMessage: hybridShown && hybrid.state.quotaHit ? 'Cloud limit reached, try again in a minute' : null,
              onStart: startHybrid,
            }}
            onBack={() => go('fix')}
            onStartOver={startOver}
            onRun={() => go('run')}
            {...shared}
          />
        );
    }
  }

  return (
    <div className={styles.page}>
      <a className={styles.skip} href="#main">
        Skip to content
      </a>
      <div className={styles.shell}>
        <TopBar
          onHome={() => go('welcome')}
          deviceStatus={device.status}
          warming={nanoWarming}
          onDownload={() => void device.download()}
          unavailableReason={device.status?.kind === 'unavailable' ? UNAVAILABLE_REASONS[device.status.reason] : ''}
        />
        {nav.screen !== 'welcome' && nav.screen !== 'fitmap' && <StageBar current={nav.screen} reachable={reached} onGo={go} />}

        <main id="main" className={styles.main}>
          {renderScreen()}
        </main>

        <footer className={styles.footer}>
          <p>
            {services.simulated
              ? 'Preview build: live runs use scripted answers, not Gemini. Recordings are labelled where they appear.'
              : 'NanoFit measures Gemini Nano on this device against cloud Gemini through Firebase AI Logic.'}
          </p>
        </footer>
      </div>

      {editorOpen && (
        <SuiteEditor
          suite={drafts.draft ?? baseSuite}
          samples={listSamples()}
          onLoadSample={loadSampleIntoEditor}
          notice={
            editorNotice
              ? {
                  text: editorNotice.text,
                  action: editorNotice.sampleId
                    ? {
                        label: 'Replace with a copy of the sample',
                        run: () => {
                          const sample = loadSample(editorNotice.sampleId as string);
                          copyIntoDraft(sample.suite, `You are editing a copy of “${sample.suite.name}”. The sample stays unchanged.`);
                        },
                      }
                    : undefined,
                }
              : null
          }
          issues={issues}
          maxTokenEstimate={maxTokens}
          onChange={drafts.update}
          onAddCase={drafts.addCase}
          onRemoveCase={drafts.removeCase}
          onUpdateCase={drafts.updateCase}
          onClose={closeEditor}
          onRun={() => {
            setEditorOpen(false);
            go('run');
            startRun();
          }}
        />
      )}
    </div>
  );
}
