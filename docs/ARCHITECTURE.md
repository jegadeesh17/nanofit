# NanoFit architecture

Status: FROZEN (2026-11-28)
Amended 2026-11-28 by [ADR-0011](DECISIONS.md#adr-0011-develop-on-a-temporary-hackathon-project-deploy-on-the-owners-project) , [ADR-0012](DECISIONS.md#adr-0012-a-stuck-on-device-call-is-abandoned-after-a-settle-cap) and [ADR-0013](DECISIONS.md#adr-0013-app-check-uses-the-recaptcha-enterprise-provider). Amended 2026-11-29 by [ADR-0014](DECISIONS.md#adr-0014-a-hybrid-mode-test-through-its-own-transport-call-and-ten-recorded-samples) (hybrid-mode test, ten samples) and [ADR-0015](DECISIONS.md#adr-0015-an-in-app-fit-map-view-separate-from-the-set-up-picker) (in-app fit map).

How NanoFit is built: modules, the model seam, screens and navigation, data and state flow, error handling, quota, layout, setup and test commands. Changes after the freeze go through a superseding ADR in [DECISIONS.md](DECISIONS.md).

## Overview

NanoFit is a browser-only single-page app for desktop Chrome. A developer gives it a prompt, an optional JSON schema and 1-10 test cases ([spec](SPEC.md)). The interface is a welcome screen followed by five step screens (Set up, Run, Results, Fix, Use it), and the current step is kept in the page address ([ADR-0009](DECISIONS.md#adr-0009-one-screen-per-step-with-the-step-in-the-page-address)). NanoFit runs each case on Gemini Nano in Chrome (`InferenceMode.ONLY_ON_DEVICE`) and on `gemini-3.5-flash-lite` (`InferenceMode.ONLY_IN_CLOUD`) through the Firebase AI Logic JS SDK, grades the answers (locally, or with one batched cloud judge call), and shows scores, latency, failures, a recommended `InferenceMode`, a prompt fix and a code snippet. On the Use it step a "Try it in hybrid mode" test sends each case once with the recommended hybrid mode (`PREFER_ON_DEVICE` or `PREFER_IN_CLOUD`) and shows where each answer ran, without grading it ([Hybrid-mode test](#run-hybrid-mode-test)). Ten bundled samples, each a recorded live run, form a small fit map of where Nano is good enough, shown in the README and on a read-only fit map screen ([Fit map](#fit-map-rows-screen-and-address)). It talks to exactly two things: the Chrome on-device model (through the SDK and the Chrome `LanguageModel` global) and the Firebase AI Logic cloud endpoint, protected by App Check. There is no backend, no database and no login. Static hosting is Firebase Hosting on the Spark plan. Every model call goes through one seam, so automated tests and the clickable prototype run on a fake model. Decisions and their reasons are in [DECISIONS.md](DECISIONS.md).

## Technology stack

| Concern | Choice |
|---|---|
| Language | TypeScript, `strict: true`, `noUncheckedIndexedAccess: true` |
| UI | React 19, function components and hooks, plain CSS modules |
| Build and dev server | Vite (latest stable at scaffold time, locked in `package-lock.json`) |
| AI | `firebase` 13.4.0, pinned exactly: `firebase/app`, `firebase/app-check`, `firebase/ai` ([ADR-0002](DECISIONS.md#adr-0002-firebase-ai-logic-sdk-1340-with-the-gemini-developer-api)) |
| JSON Schema validation | Ajv ([ADR-0005](DECISIONS.md#adr-0005-ajv-for-json-schema-validation)) |
| Unit and component tests | Vitest, jsdom, React Testing Library, `@testing-library/user-event` |
| End-to-end tests | Playwright, Chromium only, against the app in fake mode |
| Lint | ESLint (flat config) with `typescript-eslint` and `eslint-plugin-react-hooks` |
| Hosting | Firebase Hosting, Spark plan, deployed with `npx firebase-tools` |

## Test commands

- **Fast:** `npm test`. Runs `eslint .`, `tsc --noEmit`, then `node scripts/vitest.mjs run` (every unit and component test except files named `*.slow.test.ts(x)`). Target: under 15 seconds.
- **Full:** `npm run test:all`. Runs lint, typecheck, `node scripts/vitest.mjs run --mode full` (includes `*.slow.test.*`), `playwright test`, `vite build`, then `node scripts/check-dist.mjs`.
- **One file:** `node scripts/vitest.mjs run src/report/report.test.ts` for a unit test; `npx playwright test e2e/run.spec.ts` for an end-to-end test.

Rules:
- `scripts/vitest.mjs` starts Vitest from the canonical working directory. On Windows a lower-case drive letter in the shell's directory makes Vitest load two copies of its runner, so call Vitest through the wrapper, not `npx vitest`.
- The "slow" marker is the file name: `*.slow.test.ts(x)`. `vitest.config.ts` excludes that pattern unless the Vitest mode is `full`. Anything that builds, starts a server, type-checks generated code, or takes more than one second is slow.
- All timing behaviour (the 20 s Nano timeout, AC-46 and AC-47) is tested with `vi.useFakeTimers()`, never with real waits.
- Playwright starts its own server with `npm run dev:fake -- --port 5174 --strictPort`; it never touches Firebase.
- `scripts/check-dist.mjs` fails the build if any file in `dist/` contains: the fake transport's marker string `__NANOFIT_FAKE__`; an assignment to `FIREBASE_APPCHECK_DEBUG_TOKEN` (the App Check SDK's own reads of that global are allowed); the setting name `VITE_APPCHECK_DEBUG_TOKEN`; or any non-empty value of that setting found in `.env`, `.env.production`, `.env.local` or `.env.production.local`. So neither the fake, the debug token path nor the token itself can ship. When `.env.lab` exists it also fails if `dist/` contains the temporary hackathon project's id ([Projects and Vite modes](#projects-and-vite-modes)). It never prints the values it searches for. Its `--dist`, `--env-dir` and `--lab-env` options exist so `src/build/checkDist.test.ts` can run it against fixture folders in the fast suite.
- `src/firebase/app.build.slow.test.ts` runs a real production `vite build` with placeholder values for every `VITE_` setting and checks that the bundle contains the public Firebase config but neither the debug token's value nor its setting name.
- The first scaffolding work configures ESLint and the typecheck so `npm test` passes on an empty app.

## Preview and screenshots

- **Preview (prototype, fake model):** `npm run dev:fake` (runs `vite --mode fake`), then open http://localhost:5173/?scenario=mixed. No `.env` and no Firebase project are needed.
- **Live (real Nano and cloud):** `npm run dev:lab` (temporary hackathon project, `.env.lab`) for day-to-day work, or `npm run dev` (the owner's project, `.env`) for the pre-deploy check; then open http://localhost:5173 in Chrome on a Nano-capable machine. See [Projects and Vite modes](#projects-and-vite-modes).
- **Screenshot command:** with the fake preview running, `npx playwright screenshot --browser=chromium --viewport-size="1440,900" --wait-for-timeout=2000 "http://localhost:5173/?scenario=mixed&sample=support-triage&step=results" .screenshots/results.png` (`.screenshots/` is git-ignored). Change `step` to capture another screen.

URL parameters in every build: `step` (`setup`, `run`, `results`, `fix`, `use`; absent or unknown means the welcome screen, see [nav](#nav-screens-and-usescreen)) and `sample` (open that sample suite in replay). Fake-mode only (ignored in live builds): `scenario` (see [Fake scenarios](#fake-scenarios)), `device` (`ready`, `downloadable`, `unavailable`, `no-api`) and `autorun=1` (start a live run on load; it is dropped from the address on the first navigation so a reload never starts a run again).

## Components

```mermaid
flowchart LR
  subgraph View[screens and ui: render props]
    Screens[Welcome / Setup / Run / Results / Fix / Use / Fit map screens]
    Bar[TopBar / StageBar]
    Editor[SuiteEditor drawer]
  end
  App[App: composition root] --> Screens
  App --> Bar
  App --> Editor
  App --> nav[useScreen]
  nav -- ?step= --> URL[(page address and history)]
  App --> Draft[useSuiteDraft]
  App --> useRun
  App --> useHybridTest
  useHybridTest --> hybrid[run/hybrid: runHybrid]
  hybrid --> client
  App --> samples
  Draft --> storage[(localStorage: one saved suite)]
  App --> suite
  useRun --> session
  samples --> session
  session --> runner
  session --> grader
  session --> fixer
  session --> report
  report --> snippet
  runner --> client[ModelClient]
  grader --> client
  fixer --> client
  client -- ModelTransport seam --> FT[firebaseTransport]
  client -- ModelTransport seam --> FK[fakeTransport]
  FT --> SDK[firebase/ai + App Check]
  SDK --> Nano[(Gemini Nano in Chrome)]
  SDK --> Cloud[(gemini-3.5-flash-lite)]
  App --> device
  device -- DeviceProbe seam --> CP[chromeProbe]
  device -- DeviceProbe seam --> FP[fakeProbe]
```

| Module | Responsibility (what it hides) |
|---|---|
| `suite` | Suite types, validation for every Run-blocking rule, token estimate, exact-match detection, prompt composition. |
| `models` | `ModelClient`: deadlines, latency, abandoned-call tracking, JSON parse and schema check, cloud rate pacing, call counters. The `ModelTransport` seam and its two adapters. |
| `App.tsx` | Composition root: owns which suite is on screen, the keep-fix rule, the default suite on load, and maps run state to screen props (see [App](#app-suite-selection-and-the-saved-suite)). The only module that combines `nav`, `storage`, `run` and `samples`. |
| `nav` | Which screen is shown (the welcome screen, the five steps or the fit map), kept in the `?step=` address parameter; Back and Forward move between screens; tracks the furthest step reached. |
| `device` | Nano availability, download and the untimed warm-up behind `DeviceProbe`. |
| `run` | `runner` (call order and failure policy), `session` (run, grade, report, fix, re-run steps), `reducer` and `useRun` (the single owner of run state), `stage` (the step the work has reached), `view` (case rows, pass/fail marks, hybrid source tags and summary for display), `hybrid` and `useHybridTest` (the ungraded hybrid-mode test and its own state, kept apart from run state). |
| `grade` | Exact-match grading and the single batched judge call. |
| `report` | Pure: scores, medians, failed cases, verdict. |
| `fix` | One cloud call that rewrites the prompt from Nano failures. |
| `snippet` | Pure: the `getGenerativeModel` code string. |
| `samples` | The ten bundled recordings, the catalog (display order and task type) and their loader; `fitMap` (the fit map's rows and groups, derived from the recordings); the reviewed suite files the recordings were made from; a dev-only exporter that records a live run. |
| `storage` | The single saved suite in `localStorage`, wrapped in `try/catch`; `useSuiteDraft` restores it and saves 300 ms after each change. |
| `screens` | One component per screen. Each shows one job, with Back/Next, and an empty state that points to Run when there are no results yet. |
| `ui` | Presentational components (gauges, case rows, verdict, fix panel, hybrid panel, sample list, fit map table, step bar, editor drawer). Like screens, they receive props and call callbacks; none of them call models, devices or storage. |
| `config` | Every tunable number in one object (see [Configuration](#configuration)). |

Import rules, enforced with ESLint `no-restricted-imports`: only `src/models/firebaseTransport.ts`, `src/device/chromeProbe.ts` and `src/firebase/app.ts` may import `firebase/*`; `src/ui/**` and `src/screens/**` may import only types from `models`, `device` and `storage`, and from `run` only types and the pure helpers in `run/view` and `run/stage`; nothing outside `src/fake/`, `src/models/fakeTransport.ts`, `src/device/fakeProbe.ts` and tests imports `src/fake/**`.

## Data models

### Suite and case

```ts
interface Case { id: string; input: string; expected: string }
interface Suite { id: string; name: string; prompt: string; schemaText: string; cases: Case[] }

// Produced only by validateSuite; the runner accepts nothing else.
interface ValidSuite extends Suite { readonly valid: true; schema: JsonSchema | undefined; exactMatch: boolean }
```

- `schemaText` is the raw editor text. Empty or whitespace means "no schema" (AC-57).
- `id`s are `crypto.randomUUID()`; case order is the array order.
- Restored or pasted data is never truncated: a stored suite with 12 cases loads with 12 cases so AC-52 can show its message.

### Model output

```ts
type Side = 'nano' | 'cloud';
type OutputStatus = 'ok' | 'invalid' | 'timeout' | 'error' | 'unavailable' | 'quota' | 'offline';

interface CaseOutput {
  status: OutputStatus;
  text: string | null;        // raw model text when any came back
  parsed: unknown;            // JSON value when the suite has a schema and status is 'ok'
  latencyMs: number | null;   // set for 'ok' and 'invalid' only
  source: 'on_device' | 'in_cloud' | null; // from response.inferenceSource
  message?: string;           // short human reason for non-ok statuses
}
```

UI labels: `ok` Done, `invalid` Invalid output, `timeout` Timed out, `error` Error, `unavailable` Not available, `quota` Limit reached, `offline` Offline. Run-time cell states add `queued` and `running`.

### Grades, report and verdict

```ts
type Grade =
  | { result: 'pass' | 'fail' }
  | { result: 'not-graded'; why: 'offline' | 'quota' | 'judge-invalid' | 'judge-missing' };

interface SideSummary {
  score: number;              // Math.round(100 * passed / total), whole number
  passed: number; total: number;
  ran: number;                // cases that produced output (ok or invalid)
  medianLatencyMs: number | null; latencyCount: number;
}

type VerdictKind = 'PREFER_ON_DEVICE' | 'BORDERLINE' | 'PREFER_IN_CLOUD' | 'CANT_MEASURE';
interface Verdict { kind: VerdictKind; reason: string; caveat: string; highlightFix: boolean }

interface Report {
  nano: SideSummary | null;   // null when every Nano cell is 'unavailable'
  cloud: SideSummary | null;  // null when no cloud cell produced output (all offline or quota)
  failures: FailedCase[];     // failed on either side; input, expected, both answers
  gradingIncomplete: boolean; // AC-18 message
  verdict: Verdict;
}
```

- A score's denominator is always the number of cases in the run. Every non-`pass` grade, including `not-graded`, is a fail (AC-18, AC-19).
- Median latency uses outputs with status `ok` or `invalid`; even counts take the mean of the two middle values, rounded to the millisecond (AC-20).
- Rounding cannot flip a verdict: with at most 10 cases no fraction falls within half a point below 60 or 90.

### Hybrid-mode test state

```ts
type HybridMode = 'prefer_on_device' | 'prefer_in_cloud'; // the SDK's InferenceMode string values
interface HybridCell { status: 'queued' | 'running' | 'final'; output: CaseOutput | null }
interface HybridState {
  status: 'idle' | 'running' | 'done';
  mode: HybridMode | null;
  suiteKey: string | null;   // signature (prompt, schema, cases) of the suite tested
  cells: HybridCell[];       // one per case, in case order
  quotaHit: boolean;         // shows "Cloud limit reached, try again in a minute"
}
type SourceTag = 'On-device' | 'Cloud' | 'Cloud fallback' | 'Source unknown';
```

- A hybrid answer is a plain `CaseOutput`: `source` is what the SDK reported, and `null` on an `ok` or `invalid` output means the SDK reported none (AC-72). No `Grade` is ever made for it.
- `hybridTag(output, mode): SourceTag | null` (in `run/view`): `on_device` gives "On-device"; `in_cloud` gives "Cloud" under `prefer_in_cloud` and "Cloud fallback" under `prefer_on_device`; `null` gives "Source unknown". Outputs that are not `ok` or `invalid` get no tag and show the usual cell word (Timed out, Limit reached, Offline, Error, Not available; AC-82, AC-83).
- `hybridSummary(cells, mode): string | null` (in `run/view`), only when every cell is final: "<k> of <n> answered on-device, <m> in the cloud", then ", <u> source unknown" and ", <e> not answered" when above 0. k counts "On-device", m counts "Cloud" and "Cloud fallback", u counts "Source unknown", e counts outputs that are not `ok` or `invalid` (AC-73, AC-79, AC-83).
- The state lives only in memory: a reload starts with `idle`.

### Recording (sample suites)

```ts
interface Recording {
  formatVersion: 1;
  suite: Suite;
  recordedOn?: { chromeVersion: string; date: string }; // measured runs only; date is YYYY-MM-DD
  synthetic?: { note: string };  // illustrative data never measured; the note is shown wherever the sample appears
  warmupMs?: number;             // one-time Nano warm-up, excluded from every latency
  outputs: Record<Side, CaseOutput[]>;
  grades: Record<Side, Grade[]>;
  verdict: VerdictKind;       // what the live run showed when recorded
}
```

Replay renders the report by running `buildReport` on the recorded outputs and grades, so replay and live runs share one code path. A unit test asserts that each bundled recording's recomputed verdict equals its stored `verdict`, which catches stale recordings after a rule change.

A recording has either `recordedOn` (shown as "Recorded on Chrome <version>, <YYYY-MM-DD>", AC-41) or `synthetic` (its note is shown instead).

#### Exporting a recording

Amended 2026-11-29: the exporter takes the recording metadata as an argument and refuses runs that would replay as partial or ungraded data.

`exportRecording(state: RunState, meta: { chromeVersion: string; date: string }): Recording` (in `src/samples/record.ts`, dev builds only) turns a graded live run into a measured recording with `formatVersion: 1` and `recordedOn` set from `meta`; it never writes `synthetic`. `downloadRecording(rec: Recording): void` saves it through a browser download as `<suite id>.json` (characters outside `A-Za-z0-9_-` become `-`), pretty-printed with two-space indentation. `detectChromeVersion()` and `todayIso()` supply the usual `meta` values.

The exporter throws, with a message naming the reason, when:

- `meta.chromeVersion` is not a whole number, or `meta.date` is not `YYYY-MM-DD`;
- the run is a replay (`mode` is not `live`);
- the run is not done or not graded (`phase` is not `done`, or there is no suite or no grades);
- a kept fix replaced the prompt, so the prompt no longer matches the recorded answers;
- the judge outcome is anything other than `ok` or `not-needed` (including no outcome);
- any cell is not final or has no output;
- any output status is not `ok`, `invalid` or `timeout`: `quota`, `offline`, `unavailable` and `error` come from the environment, not the model, and are refused;
- either side's outputs or grades do not cover every case, or any grade is `not-graded`.

The exported suite keeps only `id`, `name`, `prompt`, `schemaText` and each case's `id`, `input` and `expected`. `verdict` is computed with `buildReport` on the exported outputs and grades. `warmupMs` is included only when it is greater than 0, rounded to the millisecond.

The bundled measured recordings were made on 2026-11-29 on the owner's project with `npm run dev`, because the temporary project's App Check debug token was rejected. [ADR-0011](DECISIONS.md#adr-0011-develop-on-a-temporary-hackathon-project-deploy-on-the-owners-project) still describes the intended default: day-to-day live runs use the temporary project.

#### Bundled samples and the catalog

Ten samples ([ADR-0014](DECISIONS.md#adr-0014-a-hybrid-mode-test-through-its-own-transport-call-and-ten-recorded-samples)), in this display order. `src/samples/catalog.ts` holds the order and the task type shown in the chooser and the README; everything else comes from the recording. The recording format is unchanged (`formatVersion: 1`).

| id | Task type | Grading | Cases |
|---|---|---|---|
| `support-triage` | Ticket triage (label) | JSON schema, exact match | current count |
| `receipt-extract` | Receipt to JSON | JSON schema, judged | current count |
| `polite-rewrite` | Polite rewrite | judged | current count |
| `sentiment` | Sentiment (label) | exact match | 8 |
| `intent-routing` | Intent routing (label) | exact match | 8 |
| `contact-to-json` | Contact details to JSON | JSON schema, judged unless every expected answer is one token | 8 |
| `one-sentence-summary` | One-sentence summary | judged | 8 |
| `pii-redaction` | PII redaction | judged | 8 |
| `arithmetic-word-problems` | Arithmetic word problems (number) | exact match | 8 |
| `two-step-reasoning` | Two-step reasoning | judged | 8 |

- **Suite files.** Each new sample's prompt, schema and cases are written first as `src/samples/suites/<id>.json` (the `Suite` shape with that fixed `id`), reviewed by hand and by `src/samples/quality.test.ts` (AC-90 to AC-93 and AC-95 on prompts and cases) before any model call. A suite file is never bundled into the app.
- **Recordings come only from the exporter.** Each recording is `src/samples/recordings/<id>.json`, made by one live run of its suite file and downloaded with `exportRecording` (it refuses partial, ungraded or kept-fix runs). Recordings are never hand-written or edited, including to reach a verdict spread (AC-94); a refused or unusable run is recorded again live. A recording whose suite differs from its suite file fails `src/samples/samples.test.ts`.
- **Recording procedure** (owner's PC, Chrome with Nano, `npm run dev`): put the suite file into the saved-suite slot with its `id` unchanged (`localStorage.setItem('nanofit.draft.v1', <file contents>)` in the page console, which replaces any saved suite in that browser), reload, Run, then use the dev-only export. No app code is added for this. One run per suite: 56 case calls on the cloud plus up to 4 judge calls (about 60; budget 70 with one or two runs repeated); the 12-per-minute pacing spaces back-to-back runs, so the seven runs take at least five minutes.
- **Tests on the recordings** (`src/samples/samples.test.ts`, fast): exactly the ten catalog ids, in catalog order, each with a recording (AC-84); case counts; `recordedOn` set and no `synthetic`; recomputed verdict equals stored verdict and scores equal passed / cases (AC-86); at least one `PREFER_ON_DEVICE`, one `BORDERLINE` and one `PREFER_IN_CLOUD` (AC-94); AC-95 on prompts, cases and recorded answers.
- **README fit map** (AC-89). The "Where Gemini Nano is good enough" table in `README.md` is written by hand from the recordings: one row per catalog entry with sample name, task type, Nano score, cloud score (`buildReport` on the recording, as "<score>%") and verdict (the `VERDICT_TEXT` label), plus the caveat that each row is 4 to 8 cases on one PC and is a hint, not a benchmark. `src/docs/readme.test.ts` parses that table and fails if any row, value or the caveat differs from `fitMapRows()`, the same derivation the in-app fit map shows ([Fit map](#fit-map-rows-screen-and-address)).

### Saved suite

One suite per browser, the user's own ([ADR-0010](DECISIONS.md#adr-0010-one-saved-suite-and-keeping-a-fix-on-a-sample-saves-a-copy)): key `nanofit.draft.v1` in `localStorage`, value `JSON.stringify(Suite)`. A value that fails to parse or has the wrong shape is ignored. Samples are never stored; a copy of a sample gets new `id`s and the name `<sample name> (copy)`.

A saved suite is **disposable** when it is blank (no prompt, no schema, no cases) or identical in prompt, schema and cases to a bundled sample. A disposable saved suite may be replaced without asking and does not open by default on load; any other saved suite holds user work.

## Interfaces

### suite

```ts
validateSuite(suite: Suite): { ok: true; suite: ValidSuite; maxTokenEstimate: number }
                           | { ok: false; issues: SuiteIssue[]; maxTokenEstimate: number };
type SuiteIssue =
  | { code: 'prompt-required' } | { code: 'case-required' } | { code: 'too-many-cases'; count: number }
  | { code: 'case-incomplete'; caseIndex: number } | { code: 'schema-invalid'; detail: string }
  | { code: 'token-limit'; caseIndex: number; estimate: number; limit: 9216 };
estimateTokens(prompt: string, schemaText: string, input: string): number; // ceil(chars / 4)
isExactMatch(schema: JsonSchema | undefined, cases: Case[]): boolean;
composePrompt(prompt: string, input: string): string; // `${prompt}\n\n${input}`
answerValue(output: CaseOutput): string; // value compared in exact-match grading
```

- `token-limit` fires only when the estimate is greater than 9,216 (AC-54, AC-55).
- `isExactMatch` is true when the schema has a top-level `enum`, or every expected answer is one whitespace-free token of at most 32 characters.
- `answerValue`: a parsed JSON string gives that string; a parsed object with exactly one scalar property gives that value as a string; otherwise the trimmed raw text.
- The snippet uses the same `composePrompt` rule, so the code a developer copies sends what NanoFit measured.

### models: ModelClient (what callers use)

```ts
interface GenerateRequest {
  side: Side; purpose: 'case' | 'judge' | 'fix';
  text: string;                 // already composed
  schema?: JsonSchema;
  timeoutMs: number; signal?: AbortSignal;
}
interface HybridRequest {
  mode: HybridMode;
  text: string;                 // composePrompt(current prompt, case input)
  schema?: JsonSchema;
  nanoReady: boolean;           // device status is Ready; decides pacing and the offline rule
  timeoutMs: number; signal?: AbortSignal;
}
interface ModelClient {
  generate(req: GenerateRequest): Promise<CaseOutput>; // never rejects
  generateHybrid(req: HybridRequest): Promise<CaseOutput>; // never rejects; source may be null
  idle(capMs: number): Promise<void>; // resolves when every abandoned call has settled or used up its one cap of capMs
  counts(): Record<Side, number>;     // transport calls started, per side (AC-42)
  hybridCalls(): number;              // hybrid transport calls started (AC-69, AC-75, AC-78)
}
createModelClient(transport: ModelTransport, cfg: ModelConfig): ModelClient;
```

`generate` does, in order: refuse a cloud call when `navigator.onLine` is false (status `offline`, no transport call); wait for a cloud rate slot; start the timer; call the transport; on deadline, return `timeout`, abort the transport signal and keep the call in the abandoned set until it settles; map a `TransportError` to a status; check `source` (a Nano call that reports `in_cloud` becomes `error`, so a score is never silently a cloud score); when there is a schema, `JSON.parse` then Ajv-validate (`invalid` on either failure, AC-48, AC-49). Because this logic lives once in the client, the fake transport exercises the same parsing, timeout and mapping code as production.

`generateHybrid` shares that code (one private attempt function: timer, abort, abandoned set, error mapping, parse and schema check) and differs only in what happens before the call and in the source check:

1. **Offline rule.** When the browser is offline, the mode is `prefer_in_cloud` and `nanoReady` is false, it returns `offline` with no transport call (AC-81). Every other offline case still makes the call (AC-80, AC-81), and a network failure maps to `offline` as usual.
2. **Pacing rule.** The call is *expected on the device* when `nanoReady` is true and either the mode is `prefer_on_device` or the browser is offline. A call expected on the device starts at once, without taking a slot, while the rolling window has a free cloud slot, and waits for a slot like any other call when the window is full (AC-70); any other hybrid call first waits for a cloud slot, exactly as `generate` does for a cloud call. When a call that did not take a slot reports `in_cloud`, or ends with no reported source (a timeout or a cancel, which may still have reached the cloud), the client records that call in the rolling window after the fact (`limiter.note()`), so later cloud calls still see it. A call that took a slot but was answered on the device keeps its slot; this can only make a later call wait slightly longer, never exceed 12 per minute.
3. **No source check.** Any reported source is accepted; a missing one stays `null` ("Source unknown", AC-72).
4. **Counting.** It increments `hybridCalls()`, not `counts()`, so the AC-42 replay checks are unchanged.

A timed-out or cancelled hybrid call joins the same abandoned set as a run's calls, because a call that went to the device cannot be stopped ([ADR-0012](DECISIONS.md#adr-0012-a-stuck-on-device-call-is-abandoned-after-a-settle-cap)).

### models: ModelTransport (the seam)

```ts
interface TransportRequest { side: Side; text: string; schema?: JsonSchema }
interface TransportResult { text: string; source: 'on_device' | 'in_cloud' }
class TransportError extends Error {
  kind: 'quota' | 'offline' | 'unavailable' | 'blocked' | 'config' | 'other';
}
interface HybridTransportRequest { mode: HybridMode; text: string; schema?: JsonSchema }
interface HybridTransportResult { text: string; source: 'on_device' | 'in_cloud' | null } // null: SDK reported none
interface ModelTransport {
  call(req: TransportRequest, signal: AbortSignal): Promise<TransportResult>; // rejects only with TransportError
  callHybrid(req: HybridTransportRequest, signal: AbortSignal): Promise<HybridTransportResult>; // same rule
}
```

`call` and its types are unchanged; `callHybrid` is a second method so the run path and its Nano source check are not touched. Every object that implements `ModelTransport` (both adapters, the lazy wrapper in `src/models/index.ts`, test doubles) gains it.

Adapters:
- **`firebaseTransport`** builds models with `getGenerativeModel(ai, ...)`, cached per side and schema. Nano: `mode: InferenceMode.ONLY_ON_DEVICE`, `onDeviceParams: { createOptions: DEVICE_CREATE_OPTIONS, promptOptions: { responseConstraint: schema } }`. Cloud: `mode: InferenceMode.ONLY_IN_CLOUD`, `inCloudParams: { model: 'gemini-3.5-flash-lite', generationConfig: { responseMimeType: 'application/json', responseJsonSchema: schema } }` (both schema fields omitted when there is no schema). `ai = getAI(app, { backend: new GoogleAIBackend() })`. It passes the abort signal to the SDK, which stops a cloud request; the SDK does not pass it to an on-device prompt, so an aborted Nano call settles only when Chrome finishes it ([ADR-0012](DECISIONS.md#adr-0012-a-stuck-on-device-call-is-abandoned-after-a-settle-cap)). All SDK error translation lives here (see [Error mapping](#error-mapping)). `callHybrid` builds one model per mode and schema (cache key `hybrid:<mode>:<schema>`) with `mode: InferenceMode.PREFER_ON_DEVICE` or `InferenceMode.PREFER_IN_CLOUD` and *both* parameter blocks, `onDeviceParams` and `inCloudParams`, exactly as above, so either source answers with the same constraint and model. It returns `response.inferenceSource ?? null`: unlike `call`, a missing source is not turned into `in_cloud`.
- **`fakeTransport`** plays a `FakeScript`: per `(side, purpose, input)` a text, a delay, a `TransportError`, or `hang` (ignores abort, settles after `lingerMs`, to imitate a Nano call that keeps running). Delays use `setTimeout`, so fake timers control them. `callHybrid` plays a `FakeHybridScript` (per mode and input: the same step kinds, plus the `source` to report, which may be `null`; see [Fake scenarios](#fake-scenarios)). It is used by every automated test and by `npm run dev:fake`.

Adapter selection, in `src/models/index.ts`: `import.meta.env.MODE === 'fake'` loads the fake; any other mode dynamically imports `firebaseTransport`, so fake builds never initialise Firebase and live builds never include the fake ([ADR-0006](DECISIONS.md#adr-0006-fake-model-transport-for-tests-and-the-prototype)).

### Seam contract tests

`src/models/transport.contract.ts` exports `runTransportContract(name, makeTransport)`. It runs in the fast suite against the fake, and against `firebaseTransport` with `firebase/ai` replaced by `vi.mock`. Every adapter must:

1. Resolve `{ text, source }` with `source === 'on_device'` for Nano and `'in_cloud'` for cloud requests.
2. Reject only with `TransportError`, with the `kind` from the error mapping table, for: 429, network failure, device model not ready, safety block, 401 or 403, and an unknown error.
3. Settle (resolve or reject) after its signal aborts, or, for the fake `hang` case, after `lingerMs`.
4. For `firebaseTransport` only: Nano requests use `ONLY_ON_DEVICE`; cloud requests use `ONLY_IN_CLOUD` and model `gemini-3.5-flash-lite`; the schema appears as `responseConstraint` and as `responseJsonSchema` with `responseMimeType: 'application/json'` (AC-14).
5. `callHybrid` resolves with the reported source (`on_device`, `in_cloud`, or `null` when none is reported), rejects only with `TransportError` under the same mapping, and settles after abort. For `firebaseTransport`: `prefer_on_device` and `prefer_in_cloud` map to `PREFER_ON_DEVICE` and `PREFER_IN_CLOUD`, the cloud model is `gemini-3.5-flash-lite`, and the schema appears in both parameter blocks (AC-68).

`ModelClient` has its own tests on the fake: timeout at 20,000 ms but not at 19,900 ms, offline short-circuit, parse and schema failures, source mismatch, rate pacing, counters, and `idle()` with and without a lingering call, including that each abandoned call is waited for at most one cap, measured from the first wait (AC-63). Its `generateHybrid` tests cover the offline rule, the pacing rule (an expected-on-device call starts at once with a free slot and waits with a full window; any other call waits; an unpaced `in_cloud` answer, timeout or cancel is noted; no 60 s window holds more than 12 calls), a `null` source kept, the 20 s timeout and the counter. Real Nano and cloud behaviour is checked by hand in Chrome on a Nano-capable machine before each deploy.

### device: DeviceProbe

```ts
type DeviceStatus =
  | { kind: 'ready' } | { kind: 'needs-download' } | { kind: 'downloading'; progress: number } // 0..1
  | { kind: 'unavailable'; reason: 'no-api' | 'unsupported-device' | 'unknown'; helpUrl: string };
interface DeviceProbe {
  status(): Promise<DeviceStatus>;
  download(onProgress: (p: number) => void): Promise<DeviceStatus>; // call only from a click handler
  warmUp(): Promise<number>; // one untimed first Nano call; resolves with how long it took
}
```

- **`chromeProbe`**: no `LanguageModel` global gives `no-api` (AC-4). Otherwise it calls `LanguageModel.availability(DEVICE_CREATE_OPTIONS)`, passing the same options the transport uses, because availability depends on them: `available` maps to ready, `downloadable` to needs-download, `downloading` to downloading, `unavailable` to unavailable. `download` calls the SDK's `initializeDeviceModel(onProgress)` on a Nano model, then re-reads availability.
- **`fakeProbe`**: status from the `device` URL parameter or the test; scripted progress steps.
- A run treats any status other than `ready` as "Nano not available": Nano cells become `unavailable` without a call (AC-45), with the device status reason and help link shown in the top bar and on the case rows.
- The first live run or re-run of a page session calls `warmUp` once before the timed cases, so Nano's cold start is not counted against its latency; the time is shown as "not timed".

### run: runner

```ts
runCases(suite: ValidSuite, deps: { client: ModelClient; nanoReady: boolean },
         opts: RunOptions & { sides: Side[]; onEvent: (e: RunEvent) => void; signal?: AbortSignal })
  : Promise<Record<Side, CaseOutput[]>>;
interface RunOptions {
  nanoTimeoutMs: number; cloudTimeoutMs: number;
  abandonedCallPolicy: 'continue' | 'wait-for-settle'; settleCapMs: number;
}
type RunEvent =
  | { type: 'call-start'; caseIndex: number; side: Side }
  | { type: 'call-end'; caseIndex: number; side: Side; output: CaseOutput }
  | { type: 'quota-hit' };
```

Behaviour:
- Strict order: Nano case 1, cloud case 1, Nano case 2, ... Each call is awaited before the next starts (AC-11). The one exception is a Nano call abandoned after the settle cap, which may still be running when later calls start (AC-63, [ADR-0012](DECISIONS.md#adr-0012-a-stuck-on-device-call-is-abandoned-after-a-settle-cap)).
- A failed call never stops the run. After the first cloud `quota`, every remaining cloud cell is set to `quota` with no call, one `quota-hit` event is sent, and Nano calls continue (AC-58).
- A re-run passes `sides: ['nano']` (AC-33). When `nanoReady` is false, Nano cells get `unavailable` with no call.
- **Abandoned Nano calls** ([ADR-0012](DECISIONS.md#adr-0012-a-stuck-on-device-call-is-abandoned-after-a-settle-cap)). The SDK does not pass the abort signal to an on-device prompt, so a timed-out Nano call keeps running until Chrome finishes it, and `ModelClient` keeps it in its abandoned set until it settles. A call cancelled by the run signal joins the same set. `abandonedCallPolicy` is the single switch. The default, `wait-for-settle` with `settleCapMs: 20_000`, awaits `client.idle(settleCapMs)` before every transport call of either side. Each abandoned call is waited for at most one cap: its 20 s cap starts at the first `idle` that finds it (in a full run, just before the cloud call of the same case), a later `idle` during that cap waits only for what is left of it, and once the cap has elapsed the call no longer blocks any `idle`, even while it is still running. `idle` returns at once when no abandoned call is still inside its cap. After the cap the next call starts while the abandoned call may still be running, so AC-11 holds only up to the cap (the AC-63 exception). A second abandoned call gets its own single cap, so each stuck call adds at most 20 s to a run. The set belongs to the client, not the run, so a call abandoned at the end of a run whose cap has not started is waited for once by the first call of the next run or re-run. Cells skipped without a call (Nano unavailable, cloud quota reached) and judge and fix calls do not wait. An abandoned call's late answer is discarded; its cell stays `timeout`. `continue` starts the next call at once and overlaps even when Nano would settle quickly. Only `src/config.ts` changes if we switch.
- `signal` aborts the run on unmount or page hide; cells not yet run stay `queued`.

### run: session, reducer and useRun

```ts
// session: each step dispatches reducer actions and returns when the state is final
startLiveRun(suite: ValidSuite, deps: SessionDeps): Promise<void>;   // run -> grade -> report
retryGrading(deps: SessionDeps): Promise<void>;                      // after judge 429 (AC-59)
requestFix(deps: SessionDeps): Promise<void>;                        // AC-32
rerunNano(deps: SessionDeps): Promise<void>;                         // AC-33..35
openRecording(rec: Recording, suite: ValidSuite, dispatch: Dispatch<RunAction>): void; // AC-40..42, zero calls
```

`useRun(env)` returns `{ state, view, actions }`. `RunState` holds `mode` (`live` or `replay`), `phase` (`idle`, `warming`, `running`, `grading`, `done`), the suite the results belong to, per-side cell arrays, grades, the judge outcome, the quota banner flag, the warm-up time, the recording's provenance, and `fix` (`idle`, `requesting`, `proposed`, `warming`, `rerunning`, `grading`, `done`, `kept`, `quota`, `offline`, `error`; with the rewritten prompt, the re-run cells and grades, and the Nano summary before). `view` is derived, never stored: the original `report`, `reportAfter` (re-run Nano with the original cloud baseline) and `shown` (what the verdict displays). `actions` are `run`, `openRecording`, `retryGrading`, `suggestFix`, `rerunNano`, `keepFix`, `discardFix` and `reset` (aborts any run in progress). The reducer is a pure function with its own tests. Run is disabled while a run or fix step is in progress (AC-13). A live run started from a replayed sample clears the replay label when it reaches `done` (AC-43).

`stage.currentStage({ phase, stale, fix })` returns the step the work has reached (a live run moves to Run, then Results; a finished, unedited result, recorded or live, counts as Results, so choosing a recorded sample in the Set up list opens its result without a run (AC-40); a fix moves to Fix, a kept fix to Use it). Results are **stale** when the suite on screen differs from the suite the results belong to; stale screens show an empty state asking for a new run.

### run: hybrid-mode test

```ts
hybridModeFor(verdict: VerdictKind): HybridMode; // PREFER_ON_DEVICE -> prefer_on_device; every other verdict -> prefer_in_cloud (AC-68)
runHybrid(suite: ValidSuite, deps: { client: ModelClient; nanoReady: boolean },
          opts: { mode: HybridMode; timeoutMs: number; abandonedCallPolicy: 'continue' | 'wait-for-settle'; settleCapMs: number;
                  signal?: AbortSignal; onEvent: (e: HybridEvent) => void }): Promise<CaseOutput[]>;
type HybridEvent =
  | { type: 'call-start'; caseIndex: number }
  | { type: 'call-end'; caseIndex: number; output: CaseOutput }
  | { type: 'quota-hit' };
hybridReducer(state: HybridState, action: HybridAction): HybridState; // pure: start, call-start, call-end, quota-hit, clear
useHybridTest(env: { client: ModelClient; nanoReady: boolean; timeoutMs: number; settleCapMs: number;
                     abandonedCallPolicy: 'continue' | 'wait-for-settle' })
  : { state: HybridState; running: boolean; start(suite: ValidSuite, mode: HybridMode): void; clear(): void };
```

`runHybrid` (in `src/run/hybrid.ts`):
- One `client.generateHybrid` per case, in case order, each awaited before the next starts, with `composePrompt(suite.prompt, input)` and `suite.schema`, so it sends exactly what the snippet shows (AC-69). No warm-up, grading, judge or retry call is made, so one click costs at most N transport calls; a cold first on-device answer can therefore hit the timeout.
- With `wait-for-settle` it awaits `client.idle(settleCapMs)` before every call, so a call abandoned by a run, or by an earlier case of this test, is waited for once under the settle cap (AC-82, [ADR-0012](DECISIONS.md#adr-0012-a-stuck-on-device-call-is-abandoned-after-a-settle-cap)). `timeoutMs` is `CONFIG.hybridTimeoutMs` (20,000); a timed-out case is not called again.
- After the first `quota` output it sends one `quota-hit`, and every remaining case gets `quota` ("Limit reached") with no call (AC-79).
- `signal` aborts on `clear()`, unmount and page hide; cases not yet called stay `queued`.

**State ownership.** `useHybridTest` owns `HybridState` through `hybridReducer`; it is not part of `RunState`, so nothing the report, verdict, snippet, recording exporter or replay reads can change (AC-74), and `autorun=1` (which calls only the run action) can never start it (AC-78). It starts only from the button's click handler (AC-75). `App` creates it once with the same client as `useRun`, so pacing, counters and the abandoned set are shared.

**Clearing.** `App` calls `clear()` (which also aborts a test in progress) when a live run, a Nano re-run or a fix request starts, a fix is kept or discarded, another suite is selected or a recording is opened, and on Start over. As a render guard, the panel shows hybrid rows only while `state.suiteKey` equals the signature of the suite on screen and `state.mode` equals the mode for the shown verdict. A reload starts empty.

**Mutual exclusion** (AC-76, AC-77). Without current results (no run finished, a run in progress, or the suite changed since the last run) Use it shows its existing notice instead of the hybrid panel. While the panel is shown, `App` computes the hybrid button's disabled reason, first match wins: a fix request, re-run or its grading is in progress ("Wait for the fix to finish."); the hybrid test is running ("The hybrid-mode test is running."). Two further checks stay as guards that the panel's visibility rule makes unreachable today: a run in progress ("Wait for the run to finish.") and, in `startHybrid`, a suite that fails validation; they stop a hybrid call if a later change ever shows the panel in those states. `busy` in `App` includes `hybrid.running`, and Run, "Run live", "Suggest a fix" and "Re-run on Nano" show "Wait for the hybrid-mode test to finish." while it runs. Reasons use the existing disabled-reason pattern (text tied to the button with `aria-describedby`).

### nav: screens and useScreen

```ts
type ScreenId = 'welcome' | 'setup' | 'run' | 'results' | 'fix' | 'use' | 'fitmap';
parseScreen(value: string | null): ScreenId;          // unknown or absent gives 'welcome'
screenUrl(location, id: ScreenId): string;            // sets or removes ?step=, keeps other params, drops autorun
useScreen(params): { screen; direction: 'forward' | 'back'; navigated: boolean; furthest: number;
                     go(id: ScreenId, opts?: { restart?: boolean }): void };
```

- The screen lives only in the `step` parameter ([ADR-0009](DECISIONS.md#adr-0009-one-screen-per-step-with-the-step-in-the-page-address)). `go` pushes a history entry; the browser's Back and Forward buttons fire `popstate`, which re-reads `step`. A reload stays on the same screen.
- `furthest` is the furthest step visited; `restart` (Start over) resets it. The step bar, shown on every screen except the welcome screen and the fit map, lets the user open any step up to the larger of `furthest` and `currentStage`; later steps are locked.
- `direction` drives the slide transition; focus moves to the new screen's heading only after the user has navigated (`navigated`), not on first load. The tab title names the screen.

### App: suite selection and the saved suite

`App.tsx` decides which suite is on screen: a bundled sample (read-only, shown in replay) or the saved suite ([Saved suite](#saved-suite)). The rules ([ADR-0010](DECISIONS.md#adr-0010-one-saved-suite-and-keeping-a-fix-on-a-sample-saves-a-copy)):

- **Example sample.** The `sample` parameter when it names a bundled sample; otherwise the fake model's preferred sample in fake mode; otherwise the default sample.
- **Suite on load.** The saved suite opens by default when it is not disposable, unless the address asks for something else: a `sample` parameter, `autorun=1`, or a `step` other than the welcome screen, Set up or the fit map (a deep link to results shows the example sample). Otherwise the example sample opens. A first-time visitor therefore lands on the samples.
- **Results by address.** When a sample is selected on load, its recording opens at once (AC-40), so `?step=results` shows a finished verdict with no click and no model call.
- **Editing a sample.** Samples are never edited in place. "Edit" on a sample copies it into the saved suite, unless the saved suite already holds content; then the saved suite opens with an offer to "Replace with a copy of the sample". Loading a sample into the editor, or "New suite", asks before replacing a saved suite that holds user work.
- **Keeping a fix** (AC-36). On the saved suite, "Keep new prompt" updates its prompt, and the debounced save stores it. On a sample, it saves a copy of the sample with the new prompt as the saved suite, immediately, so it survives a reload; the recorded results stay on screen. If the saved suite holds user work, the user is asked first; if they decline, nothing is saved and the panel says so. It never overwrites silently.
- **Start over** returns to the welcome screen with the example sample in replay.

`useSuiteDraft()` owns the saved suite: it restores it on load (AC-9), saves 300 ms after the last change, and `validateSuite` is recomputed on every render (AC-10). Only `App.tsx` calls `saveDraft` directly, for the immediate save of a kept fix.

### ui: sample chooser and hybrid panel

```ts
interface SuiteOption { value: string; label: string; taskType?: string; verdict?: string } // SetupScreen; the two new fields are set for samples
SampleList(props: { legend: string; options: SuiteOption[]; selected: string; onSelect(value: string): void });
HybridPanel(props: { modeLabel: string; disabledReason: string | null; running: boolean;
                     rows: { input: string; answer: string | null; tag: SourceTag | null; word: string | null }[];
                     summary: string | null; quotaMessage: string | null; onStart(): void });
```

- **`SampleList`** (`src/ui/SampleList.tsx`) replaces the `<select>` on Set up (AC-87). It is a fieldset with the legend "Start from a sample" and one native radio input per row inside its label: the ten samples in catalog order (name, task type, recorded verdict as the `VERDICT_TEXT` label), then the saved suite when there is one. "New suite…" (AC-5) is a separate secondary button under the list on Set up, not a radio: the arrow keys select as they move, and starting a new suite opens the editor and replaces the current choice, so it must need an explicit click, Enter or Space (WCAG 2.2 SC 3.2.2). Values are the ones the old options used, so `App`'s selection rules do not change. Rows wrap: the name never truncates (`overflow-wrap: anywhere`), task type and verdict drop to a second line below about 480 px, and the list has no fixed width, so a 390 px viewport has no horizontal scroll (AC-88, checked in `e2e/layout.spec.ts`). The editor drawer's own "Start from a sample" buttons stay as they are and list all ten.
- **`HybridPanel`** (`src/ui/HybridPanel.tsx`) renders under `UsePanel` on the Use it screen, only when a verdict is shown. It has the "Try it in hybrid mode" button with its disabled reason, the note that the test checks where answers run, not whether they are right, and grades nothing (AC-67), the mode used (AC-68), one row per case with the answer in the existing answer pane (same truncation as elsewhere, AC-71), the source tag or the cell word, the quota message, and the summary line in a `role="status"` region. No pass, fail, score or grade appears in it (AC-74). `App` builds its rows with `hybridTag`, `hybridSummary` and the existing status labels.

### fit map: rows, screen and address

A read-only comparison of the ten bundled samples (AC-96 to AC-106, [ADR-0015](DECISIONS.md#adr-0015-an-in-app-fit-map-view-separate-from-the-set-up-picker)). It is built only from the bundled recordings, so opening, reading and leaving it makes no model call (AC-104). The recording format and the Set up list are unchanged.

```ts
// src/samples/fitMap.ts (pure)
type FitGroup = 'PREFER_ON_DEVICE' | 'BORDERLINE' | 'PREFER_IN_CLOUD';
interface FitMapRow { id: string; name: string; taskType: string; caseCount: number;
                      nanoScore: number; cloudScore: number; gap: number; gapLabel: string; verdict: FitGroup }
interface FitMapGroup { verdict: FitGroup; heading: string; rows: FitMapRow[] }
fitMapRows(): FitMapRow[];                        // one per listSamples() entry, catalog order
fitMapGroups(rows?: FitMapRow[]): FitMapGroup[];  // always three groups, in verdict order; default rows = fitMapRows()
formatGap(points: number): string;                // "+5 pts", "0 pts", "-13 pts"
// src/ui/FitMap.tsx and src/screens/FitMapScreen.tsx
FitMap(props: { groups: FitMapGroup[]; onOpen(id: string): void });
FitMapScreen(props: { groups: FitMapGroup[]; onOpen(id: string): void; onBack(): void });
```

- **Rows** (AC-98, AC-99). For each catalog entry: `validateSuite(rec.suite)`, then `buildReport({ suite, outputs, grades })` with the default thresholds, the derivation the README test already uses. `nanoScore` and `cloudScore` are the whole-number `SideSummary.score`; `gap` is `nanoScore - cloudScore`, so a row always adds up as shown (Open question 22); `verdict` is the recording's stored `verdict`. It throws, naming the sample, when a suite fails validation, a side's summary is null or the verdict is `CANT_MEASURE`; the fast tests run it on the same bundled data, so this cannot ship, and there is no fourth group. `App` calls it with `useMemo` only when the fit map renders, never at module load.
- **Groups** (AC-100). Fixed order: `PREFER_ON_DEVICE` "Nano is good enough", `BORDERLINE` "Borderline", `PREFER_IN_CLOUD` "Use the cloud". An empty group is kept and shows a count of 0. Within a group, rows sort by `nanoScore` descending; the sort is stable over catalog order, so ties keep the sample list order.
- **Table** (`FitMap`; AC-101, AC-105, AC-106). One `<table>` with a `<caption>` and plain-text `<th scope="col">` headers (Sample, Task type, Nano, Cloud, Gap, Verdict, and a visually hidden "Action"); no sort, filter or search control, and headers have no click handler. One `<tbody>` per group, whose first row is a `<th scope="rowgroup">` spanning all columns: "<heading> (<n> samples)", "1 sample" when n is 1. A score cell is the text "<score>%" then a bar `<span aria-hidden="true">` whose width is the score as a percentage of a fixed track. The verdict is the `VERDICT_TEXT` label as a text chip with `<wbr>` after each underscore so it can wrap. "Open result" is a `<button>` named "Open result: <sample name>". No fixed width: at 48rem (768 px) and narrower each row is laid out as a small grid record (the header row is visually hidden but kept for screen readers, each number gets a visible label, and the task type shows under the name), names wrap with `overflow-wrap: anywhere`, and bars use a shorter track, so a 390 px viewport has no horizontal scroll; Chrome keeps the table semantics under these `display` overrides. At 64rem and wider the verdict chip's line-break hints are hidden so the chip stays on one line.
- **Screen** (`FitMapScreen`; AC-97). The heading "Where Gemini Nano is good enough", the caveat "Covers 10 tasks with 4 to 8 cases each, recorded on one PC. A hint, not a benchmark.", the table and a Back button; no Next. Like the welcome screen it has no step bar; the tab title is "Fit map · NanoFit", and focus moves to the heading after navigation as on every screen.
- **Address** (AC-103). `'fitmap'` is a `ScreenId` (`?step=fitmap`), appended to `SCREENS` but not to `STAGES`, so `stepOf('fitmap')` is -1: it never raises `furthest`, never appears in the step bar and is not a `currentStage` value. Links, reload and the browser's Back and Forward work as for every screen ([ADR-0009](DECISIONS.md#adr-0009-one-screen-per-step-with-the-step-in-the-page-address)).
- **Entry links** (AC-96). `WelcomeScreen` and `SetupScreen` each gain `fitMapHref: string` (`screenUrl(location, 'fitmap')`) and `onFitMap(): void`. Welcome renders "Compare all 10 samples" after its two unchanged buttons; Set up renders "Compare all samples" above `SampleList`. Each is an `<a href={fitMapHref}>` whose plain left click (no modifier key) prevents the default and calls `onFitMap`, so a modified click still opens a new tab.
- **Back** (AC-103). `App` keeps `fitMapFrom: 'welcome' | 'setup' | null` in memory. `openFitMap(from)` sets it and calls `go('fitmap')`; Back calls `go(fitMapFrom ?? 'welcome')`. A reload or a shared link starts with `null`, so Back goes to the welcome screen. The fit map never changes the selected suite, so Back to Set up shows the list as it was.
- **Open result** (AC-102). `showExample` is generalised to `showSample(id)`: select the sample, clear the editor notice and kept-results origin, `openRecordingFor(id)` (clears the hybrid test, resets the run, replays with `openRecording` and zero calls), then `go('results')`. `showExample()` becomes `showSample(exampleId)`. The Results step then behaves as for any opened sample, with no control back to the fit map (Open question 22).
- **Tests.**
  - `src/samples/fitMap.test.ts` (fast): ten rows in catalog order matching `listSamples()`; per recording, scores equal `buildReport` and the verdict equals the stored one; `gap` is Nano minus cloud and `formatGap` gives "+5 pts", "0 pts", "-13 pts"; three groups in order with counts summing to 10, Nano descending, and on a hand-made row list, ties in catalog order and an empty group; every recording has 4 to 8 cases, so the caveat stays true.
  - `src/docs/readme.test.ts` compares the README rows with `fitMapRows()` instead of its own `buildReport` helper (AC-98).
  - `src/ui/FitMap.test.tsx` (fast): table, caption and column headers; group header rows with counts; bars `aria-hidden` and the score text; verdict as text; clicking a header leaves row order unchanged; no input, select or sort control; "Open result" calls `onOpen(id)`.
  - `src/nav/screens.test.ts`: `parseScreen('fitmap')` and `stepOf('fitmap') === -1`.
  - `e2e/fitmap.spec.ts` (fake mode): both entry links open it and the welcome buttons are unchanged; Back returns to its origin, and to the welcome screen after a reload; "Open result" shows Results with the replay label; the call counters read zero on-device and zero cloud after open, read, Back and "Open result", under the `mixed` and `nano-unavailable` scenarios; at 390 px, `scrollWidth <= clientWidth`, every name is fully visible and every "Open result" can be clicked.

### grade

```ts
grade(input: { suite: ValidSuite; outputs: Partial<Record<Side, CaseOutput[]>> },
      deps: { client: ModelClient })
  : Promise<{ grades: Partial<Record<Side, Grade[]>>; method: 'exact' | 'judge';
              judge: 'not-needed' | 'ok' | 'incomplete' | 'quota' | 'offline' | 'error' }>;
```

- Outputs that are not `ok` get `fail` and are never sent to the judge (AC-48, AC-49).
- Exact-match suites compare `answerValue(output).trim().toLowerCase()` with the expected answer the same way. No cloud call (AC-15, AC-61).
- Otherwise exactly one `client.generate({ side: 'cloud', purpose: 'judge', ... })` covers every `ok` answer (AC-16). Items carry opaque ids (`a1`, `a2`, ...) and do not say which model wrote them, so the judge cannot favour one side. Judge schema: `{ grades: [{ id: string, pass: boolean }] }`.
- Judge text not valid against that schema gives `not-graded` / `judge-invalid` for all sent answers; an id missing from a valid reply gives `judge-missing` for that answer (AC-18). Offline gives `not-graded` / `offline` (AC-61). A 429 gives `not-graded` / `quota` and the session offers retry (AC-59). There is no automatic retry.

### report

```ts
buildReport(input: { suite: ValidSuite; outputs: Record<Side, CaseOutput[]>; grades: Record<Side, Grade[]>;
                     cloudBaseline?: SideSummary }, t: VerdictThresholds): Report;
computeVerdict(nano: SideSummary | null, cloud: SideSummary | null, caseCount: number, t: VerdictThresholds): Verdict;
```

`cloudBaseline` is used by the re-run so the verdict uses the new Nano score and the original cloud score (AC-35). The verdict rule ([ADR-0007](DECISIONS.md#adr-0007-verdict-rule-uses-nano-score-thresholds-only)):

| Condition, checked in order | Verdict | Reason (example) |
|---|---|---|
| `nano` is null (every Nano cell `unavailable`) | `CANT_MEASURE` | "Nano is not available on this device." |
| Nano score >= `preferOnDeviceMin` (90) | `PREFER_ON_DEVICE` | "Nano passed 90% (cloud 100%)." |
| Nano score >= `borderlineMin` (60) | `BORDERLINE`, `highlightFix: true` | "Nano passed 70% (cloud 100%). Try Suggest a fix." |
| Otherwise | `PREFER_IN_CLOUD` | "Nano passed 40% (cloud 90%)." |

When `cloud` is null, the reason says "cloud comparison missing" (AC-29). When the cloud ran fewer than all cases, it says "cloud ran k of N cases". The caveat is always "Based on N cases; treat as a hint, not a benchmark" (AC-30).

### fix and snippet

```ts
suggestFix(input: { suite: ValidSuite; nanoFailures: FailedCase[] }, deps: { client: ModelClient })
  : Promise<{ status: 'ok'; prompt: string } | { status: 'quota' | 'offline' | 'invalid' | 'error'; message: string }>;
buildSnippet(input: { verdict: VerdictKind; prompt: string; schema?: JsonSchema }): string;
```

- `suggestFix` makes one cloud call with schema `{ prompt: string }`. A reply that is empty, or makes the suite fail `validateSuite`, is `invalid`. It is enabled only when there is at least one Nano fail, Nano is ready and the browser is online (AC-31, AC-62).
- `buildSnippet` maps `PREFER_ON_DEVICE` and `PREFER_IN_CLOUD` to themselves; `BORDERLINE` and `CANT_MEASURE` produce `PREFER_IN_CLOUD` with a comment saying why (AC-37, AC-38). A slow test type-checks the generated snippet against the installed `firebase` types. Copy uses `navigator.clipboard.writeText` with exactly the displayed string (AC-39).

### samples and storage

```ts
listSamples(): { id: string; name: string; synthetic: boolean; taskType: string; verdict: VerdictKind }[]; // catalog order
loadSample(id: string): Recording; // bundled JSON
fitMapRows(): FitMapRow[];  fitMapGroups(rows?: FitMapRow[]): FitMapGroup[]; // see "fit map"
exportRecording(state: RunState, meta: { chromeVersion: string; date: string }): Recording;  // dev builds only; refusal rules in "Exporting a recording"
downloadRecording(rec: Recording): void;  // saves the recording as <suite id>.json
loadDraft(): Suite | null;  saveDraft(suite: Suite): void; // never throw
```

## Data and state flow

1. **Load.** `main.tsx` creates the model services and the device probe for the build mode, then renders `App`. `useScreen` reads `step`; `useSuiteDraft` restores the saved suite (AC-9); `App` picks the suite on screen by the [load rule](#app-suite-selection-and-the-saved-suite). A selected sample dispatches `openRecording`: cells, grades and report exist with zero model calls (AC-40 to AC-42, AC-44). `device.status()` feeds the top bar.
2. **Welcome.** "See an example result" opens the example sample's recording and goes to Results; "Test my own prompt" goes to Set up.
3. **Set up.** Shows the selected suite and the suite picker (samples, the saved suite, "New suite"); "Edit" opens the editor drawer on the saved suite. `validateSuite` must return `ok`; otherwise Run is blocked and the first issue is named (AC-50 to AC-57).
4. **Run.** Start calls `startLiveRun`: an untimed warm-up on the first run, then `runCases`; each `RunEvent` becomes a reducer action, so cells move `queued`, `running`, then a final status (AC-12). The Run screen shows only a live run, never a replay.
5. **Results.** `grade` runs once both sides are final; `buildReport` produces scores, failures and the verdict. The screen shows the cases Nano got wrong first, the rest and the technical detail behind "Details".
6. **Fix.** `requestFix`, then `rerunNano` (Nano side only), then `grade` on Nano outputs only (AC-34), then `buildReport` with `cloudBaseline`. "Keep new prompt" follows the [keep-fix rule](#app-suite-selection-and-the-saved-suite).
7. **Use it.** `buildSnippet` renders from the shown report and the current prompt and schema.
8. **Hybrid test.** "Try it in hybrid mode" calls `hybrid.start(validSuite, hybridModeFor(shown verdict))`, with the same suite and prompt the snippet uses; `runHybrid` events update `HybridState` only. Run state, the report and the snippet are not touched.

Screens after Set up show an empty state, not old numbers, when there are no results or they are stale. Only the reducer changes run state; only `useSuiteDraft` (and the kept-fix save in `App`) changes the saved suite; only `useScreen` changes the address. Screens and components read props.

## Error mapping

`firebaseTransport` translates SDK errors into `TransportError.kind`; `ModelClient` turns kinds and its own checks into a status. The SDK error codes below are to be confirmed against the `firebase` 13.4.0 type definitions when the adapter is written; the table-driven tests in `src/models/mapError.test.ts` are the source of truth after that.

| Source | Condition | Kind | Status | Cell shows |
|---|---|---|---|---|
| `ModelClient` | `navigator.onLine === false` before a cloud call | - | `offline` | Offline |
| `ModelClient` | Nano call not settled by `nanoTimeoutMs` (20,000); cloud by `cloudTimeoutMs`. The call is aborted (a cloud request stops; an on-device prompt cannot, so it is abandoned, see [run: runner](#run-runner)) and any later answer is discarded | - | `timeout` | Timed out |
| `runner` | Nano not ready at run time | - | `unavailable` | Not available + reason + link |
| SDK | `AIError` with HTTP status 429 (`customErrorData.status`) or `RESOURCE_EXHAUSTED` | `quota` | `quota` | Limit reached |
| SDK | Fetch failure with no HTTP status (network `TypeError`, fetch-error code without status) | `offline` | `offline` | Offline |
| SDK | `ONLY_ON_DEVICE` request while the device model is not available | `unavailable` | `unavailable` | Not available |
| SDK | Response blocked by safety settings or no candidates | `blocked` | `error` | Error: blocked by safety filters |
| SDK | HTTP 401 or 403 (App Check token rejected, API not enabled) | `config` | `error` | Error: App Check or API setup problem |
| SDK | Anything else | `other` | `error` | Error: first 200 characters of the message |
| `ModelClient` | Schema suite, text is not JSON, or JSON fails Ajv | - | `invalid` | Invalid output |
| `ModelClient` | Nano result with `inferenceSource !== 'on_device'` | - | `error` | Error: ran in the cloud unexpectedly |
| `ModelClient` | Run signal aborted | - | `error` | Error: cancelled |
| `ModelClient` | Hybrid call, offline, `prefer_in_cloud`, Nano not Ready | - | `offline` | Offline, no call |
| `firebaseTransport` | Hybrid response with no `inferenceSource` | - | `ok` or `invalid`, `source: null` | answer + "Source unknown" |
| `runHybrid` | Hybrid case after a `quota` in the same test | - | `quota` | Limit reached, no call |

Messages shown to the user: a `quota` anywhere shows "Cloud limit reached, try again in a minute" (AC-58, AC-59). A `config` error shows one banner naming App Check setup, because it affects every cloud call.

## Quota plan

Free tier for `gemini-3.5-flash-lite` through the Gemini Developer API on the owner's project: about 15 requests per minute and 500 per day, shared by every visitor of the deployed app, because all deployed calls use that one Firebase project ([ADR-0008](DECISIONS.md#adr-0008-cloud-quota-policy-for-the-shared-free-tier)).

| Action | Cloud requests |
|---|---|
| Open a sample (replay) | 0 |
| Live run, exact-match suite | N (at most 10) |
| Live run, judged suite | N + 1 |
| Suggest a fix | 1 |
| Re-run on Nano, then grade | 0 (exact) or 1 (judged) |
| Try it in hybrid mode (one click) | 0 to N: one per case answered in the cloud; 0 when Nano answers every case |
| Worst full cycle | 13, or 23 with a hybrid test |

The ten recordings are made once, before release, on the owner's project: about 60 cloud requests for the seven new samples (56 case calls and up to 4 judge calls), budgeted at 70, out of 500 per day.

Guards: samples open in replay by default; exact-match grading is free; the judge is one batched call; after the first 429 in a run the remaining cloud cells are skipped; `ModelClient` paces cloud calls to at most `cloudPerMinute` (12) in any rolling 60 s window per tab, waiting rather than failing, so one run never waits and back-to-back runs slow down instead of hitting 429; no automatic retries. At about 13 requests per full cycle, the daily quota allows roughly 38 full live cycles per day across all visitors.

Development quota ([ADR-0011](DECISIONS.md#adr-0011-develop-on-a-temporary-hackathon-project-deploy-on-the-owners-project)):

| Project | Quota | What spends it |
|---|---|---|
| Owner's project (`npm run dev`, the deployed app) | 15 per minute, 500 per day | Visitors and judges; the pre-deploy smoke run (one live run of an exact-match sample: at most 10 requests) |
| Temporary hackathon project (`npm run dev:lab`) | whatever extra quota the hackathon grants; nothing relies on it being larger | Day-to-day live runs, fix attempts and recording samples, until it expires around 2026-12-01 |

- The guards above apply unchanged in `lab` mode, including the 12-per-minute pacing, so live behaviour in development matches production.
- Live development runs go to the temporary project, not the owner's. After the temporary project expires, development runs fall back to the owner's project and count against its 500 per day; keep them to exact-match suites where possible.

## Configuration

Environment variables (every `VITE_` value read by code that ships is compiled into the public bundle; Firebase web config is public by design, and nothing secret goes here). They are listed in `.env.example`. Code reads each one as a static property, `import.meta.env.VITE_NAME`, which Vite replaces with that one value at build time; a computed read such as `import.meta.env[name]` is not allowed, because Vite then embeds every loaded `VITE_` value in the bundle, including the App Check debug token. The owner's project's values go in `.env`, the temporary hackathon project's values go in `.env.lab` under the same names (see [Projects and Vite modes](#projects-and-vite-modes)), and fake mode needs none of them:

| Variable | Used by | Notes |
|---|---|---|
| `VITE_FIREBASE_API_KEY` | `src/firebase/app.ts` | Firebase web app config |
| `VITE_FIREBASE_AUTH_DOMAIN` | same | |
| `VITE_FIREBASE_PROJECT_ID` | same | |
| `VITE_FIREBASE_APP_ID` | same | |
| `VITE_FIREBASE_MESSAGING_SENDER_ID` | same | |
| `VITE_FIREBASE_STORAGE_BUCKET` | same | |
| `VITE_RECAPTCHA_SITE_KEY` | App Check `ReCaptchaEnterpriseProvider` | public reCAPTCHA Enterprise site key; Enterprise keys have no secret key ([ADR-0013](DECISIONS.md#adr-0013-app-check-uses-the-recaptcha-enterprise-provider)) |
| `VITE_APPCHECK_DEBUG_TOKEN` | App Check on localhost | read statically only inside `if (import.meta.env.DEV)`, which Vite removes from production builds, and assigned to `self.FIREBASE_APPCHECK_DEBUG_TOKEN` before `initializeAppCheck`; `scripts/check-dist.mjs` fails if its name or value appears in `dist/`, and `src/firebase/app.build.slow.test.ts` checks the same on a real production build |

Tunables, in `src/config.ts` as one exported object:

```ts
export const CONFIG = {
  maxCases: 10, tokenLimit: 9216, charsPerToken: 4, labelMaxChars: 32,
  nanoTimeoutMs: 20_000, cloudTimeoutMs: 30_000, judgeTimeoutMs: 60_000, fixTimeoutMs: 60_000,
  hybridTimeoutMs: 20_000,
  abandonedCallPolicy: 'wait-for-settle', settleCapMs: 20_000,
  cloudPerMinute: 12, cloudModel: 'gemini-3.5-flash-lite',
  verdict: { preferOnDeviceMin: 90, borderlineMin: 60 },
  draftKey: 'nanofit.draft.v1',
} as const;
```

### Projects and Vite modes

Live code runs against one of two Firebase projects, chosen only by the Vite mode and its env file ([ADR-0011](DECISIONS.md#adr-0011-develop-on-a-temporary-hackathon-project-deploy-on-the-owners-project)):

| Vite mode | npm script | Env files Vite loads | Firebase project | Used for |
|---|---|---|---|---|
| `fake` | `dev:fake`, `build:fake` | none needed | none | tests, Playwright, the prototype |
| `lab` | `dev:lab` (`vite --mode lab`) | `.env`, then `.env.lab` overrides | temporary hackathon project | day-to-day live development and recording samples |
| `development` (default for `vite`) | `dev` | `.env` | owner's project | the pre-deploy smoke run |
| `production` (default for `vite build`) | `build` | `.env` | owner's project | the deployed app |

Rules:
- **Same backend and model everywhere.** Both projects use the Gemini Developer API and `CONFIG.cloudModel`, and every `CONFIG` value is the same in every mode. No source file reads `import.meta.env.MODE === 'lab'`; the mode only picks the env file. `src/models/index.ts` already loads `firebaseTransport` for every mode except `fake`, and the App Check debug token is read under `import.meta.env.DEV`, which is true for `dev:lab`.
- **`.env.lab` sets all seven project variables and its own `VITE_APPCHECK_DEBUG_TOKEN`.** Vite loads `.env` before `.env.lab`, so a variable left out of `.env.lab` silently takes the owner's value and mixes two projects (for example the owner's App Check key against the temporary project's API). This includes the debug token: if `.env.lab` omits it, the owner's debug token is sent to the temporary project and App Check rejects it unless that token is also registered on the temporary project. Nothing checks for this today; the production build is unaffected because it never loads `.env.lab`.
- **Deploy uses the default mode and the owner's project only.** There is no `build:lab` or `deploy:lab` script. `.firebaserc` names only the owner's project as `default`, with no alias for the temporary project, and deploys run `npx firebase-tools deploy --only hosting --project default`.
- **Build guard.** When `.env.lab` exists, `scripts/check-dist.mjs` also fails if `dist/` contains its `VITE_FIREBASE_PROJECT_ID` value, or if `.env.lab` has no such value, so a production build can never point at the temporary project.
- **Nothing durable depends on the temporary project.** Hosting, the demo and README links, and the sample recordings (committed under `src/samples/recordings/`, the only source of truth for replays) must never reference it. Recordings made in `lab` mode are valid because the model and backend are the same.
- **Smoke run before every deploy.** With `npm run dev`, run one bundled exact-match sample live on the owner's project in Chrome with Nano, and check that both sides return answers and no App Check (`config`) banner appears. After the first deploy, make one live run on the hosted address to check the reCAPTCHA Enterprise path.
- **After expiry** (around 2026-12-01) `dev:lab` fails with `config` or network errors. Delete `.env.lab` and develop with `npm run dev`; nothing else changes.

## Fake scenarios

`src/fake/scenarios.ts` defines named scenarios that script the fake transport against the bundled sample suites (and any authored suite):

- `mixed`: replays the recorded answers (Nano misses two cases, cloud misses one).
- `all-pass`: every case passes on both sides.
- `nano-unavailable`: Nano is not available; recorded Nano results stay visible in replay.
- `timeouts`: Nano hangs on some cases (a lingering `hang` that ignores abort) and times out.
- `invalid-output`: Nano returns text that is not valid JSON, and JSON that breaks the schema.
- `quota`: the cloud answers 429 on case 3; later cloud cells are skipped.
- `offline`: the browser is offline; Nano runs and every cloud cell says Offline.
- `fix-improves`: the suggested prompt makes Nano pass every case.
- `fix-quota`: the cloud answers 429 when asked for a fix.
- `judge-invalid`, `judge-missing`, `judge-quota`: the grading call returns non-JSON, omits one answer, or answers 429; each opens the judged `receipt-extract` sample when the URL names none.

**Hybrid answers.** `createFakeBackend` also returns a `hybrid: FakeHybridScript`, and `createFakeModelServices` passes it the effective device kind (the `device` URL parameter, else the scenario's) and the scenario's online flag. In every scenario the default source follows that device, as the SDK would: `prefer_on_device` answers `on_device` when the device is ready, else `in_cloud`; `prefer_in_cloud` answers `in_cloud` when online, else `on_device` when the device is ready, else fails with `offline`. An `on_device` answer replays the recorded Nano text and an `in_cloud` answer the recorded cloud text, at the scaled recorded latency. So `mixed` gives all "On-device" or all "Cloud", `nano-unavailable` gives all "Cloud fallback" under `prefer_on_device` (J10 step 6), and `offline` covers AC-80 and AC-81. Five scenarios change one thing on top of that:

- `hybrid-fallback`: every third case (index 2, 5, 8) reports the other source, so both modes show mixed tags.
- `hybrid-unknown`: case 2 reports no source ("Source unknown").
- `hybrid-quota`: case 3 answers 429; later cases show "Limit reached" with no call.
- `hybrid-timeout`: case 2 hangs (lingering `hang`), times out and is waited for under the settle cap.
- `hybrid-invalid`: case 2 returns text that is not valid JSON, with its source kept; opens the schema sample `receipt-extract` when the URL names none.

`ModelServices.timeouts` gains `hybridMs`: `CONFIG.hybridTimeoutMs` live, `FAKE_TIMING.nanoTimeoutMs` in fake mode. The fake's `cloudPerMinute` stays 1000, so pacing is tested only in the client's unit tests.

An unknown or missing scenario name falls back to `mixed`. Component and end-to-end tests select scenarios by name; the prototype selects them with `?scenario=`.

## Directory layout

```
.
├── index.html, package.json, package-lock.json, tsconfig.json, .env.example
├── vite.config.ts / vitest.config.ts   # vitest: jsdom, excludes *.slow.test.* unless --mode full
├── playwright.config.ts     # chromium, webServer: npm run dev:fake
├── eslint.config.js         # includes the import rules above
├── firebase.json / .firebaserc   # hosting: public dist, SPA rewrite to /index.html
├── scripts/vitest.mjs, check-dist.mjs
├── README.md                # includes the fit-map table checked by src/docs/readme.test.ts
├── e2e/                     # Playwright specs (run, replay, fix, errors, navigation, layout, hybrid, fitmap); unit tests sit next to code
└── src/
    ├── main.tsx             # picks adapters for the build mode, renders App
    ├── App.tsx              # composition root: suite selection, keep-fix, screen props
    ├── config.ts
    ├── nav/                 # screens (ScreenId, parseScreen, screenUrl), useScreen (+ tests)
    ├── screens/             # Welcome, Setup, Run, Results, Fix, Use, FitMap screens and their CSS modules
    ├── build/               # checkDist.test.ts: runs scripts/check-dist.mjs on fixture folders
    ├── docs/                # readme.test.ts: README links and the fit-map table
    ├── firebase/app.ts      # initializeApp + initializeAppCheck, created once, lazily (+ app.test.ts, app.build.slow.test.ts)
    ├── suite/               # types, validate, tokens, exactMatch, compose (+ *.test.ts)
    ├── models/              # client, transport types, firebaseTransport, fakeTransport,
    │                        # mapError, rateLimiter, transport.contract.ts (+ tests)
    ├── device/              # DeviceProbe, chromeProbe, fakeProbe (+ tests)
    ├── run/                 # runner, session, reducer, useRun, stage, view, hybrid, useHybridTest (+ tests)
    ├── grade/               # grader, judgePrompt, exact (+ tests)
    ├── report/              # report, verdict, median (+ tests)
    ├── fix/                 # fixer, fixPrompt (+ tests)
    ├── snippet/             # snippet (+ snippet.slow.test.ts)
    ├── samples/             # index, catalog, fitMap, record, recordings/*.json (bundled), suites/*.json (not bundled)
    │                        # (+ samples.test.ts consistency, quality.test.ts sample-quality rules, fitMap.test.ts)
    ├── storage/             # draftStore, useSuiteDraft (+ tests)
    ├── fake/                # scenarios used by fake adapters
    ├── styles/              # theme.css (design tokens), global.css
    ├── test/                # Vitest setup
    └── ui/                  # presentational components, CSS modules and their *.test.tsx
```

The live-path files (`src/firebase/`, `firebaseTransport`, `chromeProbe`, `mapError`, the transport contract test, `e2e/`, `playwright.config.ts`, `firebase.json`) are part of this design but are added when the live path is built; the prototype ships only the fake adapters.

## Setup requirements

### Tools

| Tool | Minimum version | Check command |
|---|---|---|
| Node.js | 20 (22 or 24 recommended) | `node --version` |
| npm | 10 | `npm --version` |
| Playwright with Chromium | version from `package.json` | `npx playwright --version`; install the browser with `npx playwright install chromium` |
| Firebase CLI (run through npx, no global install) | 13 | `npx firebase-tools --version` |
| Google Chrome desktop with Gemini Nano (manual Nano checks only) | 158 | `chrome://version`, then `chrome://on-device-internals` shows the model state |

### Accounts and credentials

| Service | Environment variable | First needed | Where to get it | Cost | Tests without it |
|---|---|---|---|---|---|
| The owner's Firebase project on the Spark plan, with a registered web app (production) | `VITE_FIREBASE_API_KEY`, `VITE_FIREBASE_AUTH_DOMAIN`, `VITE_FIREBASE_PROJECT_ID`, `VITE_FIREBASE_APP_ID`, `VITE_FIREBASE_MESSAGING_SENDER_ID`, `VITE_FIREBASE_STORAGE_BUCKET`, in `.env` | first smoke run, first deploy | Firebase console > Add project; Project settings > Your apps > Web app > Config | Free | All automated tests and the prototype use the fake transport (`--mode fake`) |
| Temporary hackathon project (optional, development only): a Google Cloud project with Firebase added, a registered web app, and the same AI Logic and App Check setup as the owner's project | the same seven variables plus the temporary project's own `VITE_APPCHECK_DEBUG_TOKEN`, in `.env.lab` | first live run in development | The hackathon's Google Cloud account; Firebase console > Add project > choose the existing Google Cloud project, accept the Firebase terms; then Project settings > Your apps > Web app > Config | Free, no card; extra hackathon quota; expires around 2026-12-01 and is then deleted; hackathon use only | Fake transport; without it, live development uses `npm run dev` on the owner's project |
| Firebase AI Logic with the Gemini Developer API, on each project | none (uses the Firebase config) | first live run | Firebase console > AI Logic > Get started > Gemini Developer API (never Vertex AI) | Owner's project: free tier (about 15 RPM, 500 RPD); temporary project: hackathon quota | Fake transport |
| reCAPTCHA Enterprise score-based website key for App Check, for the domains `localhost`, `<project>.web.app` and `<project>.firebaseapp.com` ([ADR-0013](DECISIONS.md#adr-0013-app-check-uses-the-recaptcha-enterprise-provider)) | `VITE_RECAPTCHA_SITE_KEY` (the Enterprise site key), in `.env`; `.env.lab` keeps the temporary project's existing value, because that project is used only on localhost with its debug token | first live run, because App Check must be registered before debug tokens can be added; enforcement for AI Logic is switched on in both projects so App Check failures show up in development | Create the key with `gcloud recaptcha keys create --web --integration-type=score --display-name=nanofit --domains=localhost,<project>.web.app,<project>.firebaseapp.com --project=<project>`, or in Google Cloud console > Security > reCAPTCHA > Create key (Website, score-based, the same three domains). Then Firebase console > App Check > Apps > your web app > reCAPTCHA Enterprise: paste the site key, token lifetime 1 hour. There is no secret key | Free on Spark, no billing account: no cost up to 10,000 assessments per month; billing only unlocks all 11 score levels | Fake mode does not initialise App Check |
| App Check debug token for localhost, one per project | `VITE_APPCHECK_DEBUG_TOKEN`: the owner's project's token in `.env`, the temporary project's token in `.env.lab` | first live run on localhost | In each project: Firebase console > App Check > Apps > your web app > Manage debug tokens > Add debug token | Free | Fake mode |

No new account or key is needed for the hybrid-mode test or the new samples. Quota they use on the owner's project: about 60 cloud requests (budget 70) to record the seven new samples, once; at most N per hybrid-test click (8 for a new sample, 10 at most). Recording also needs Chrome with Nano Ready on the owner's PC.

### Local services

None. Deploy only from the default mode, after the smoke run on the owner's project: `npm run build && npx firebase-tools deploy --only hosting --project default`.

npm scripts this design needs, besides the existing ones: `dev:lab` (`vite --mode lab`). No `build:lab` or `deploy:lab` script is added.

## Expensive to change

These choices are cheap today and costly later, because other code, saved data, public links or console setup start to depend on them. Changing one needs a new ADR.

1. **No server: everything runs in the browser** ([ADR-0001](DECISIONS.md#adr-0001-browser-only-single-page-app-with-vite-react-and-typescript)). *Locked:* every model call, the grading and the verdict happen in the user's Chrome. *Why it is costly:* adding a server means a paid Firebase plan, a place to keep secrets, and new security work. *It would touch:* the model seam, the quota plan, hosting and the setup steps.
2. **The single doorway to the models** (`ModelTransport` and the `CaseOutput` answer shape). *Locked:* every model call goes through one interface and every answer comes back in one shape. *Why it is costly:* the runner, grader, fixer, report, both adapters, the contract tests and the bundled recordings are all written against it. *It would touch:* almost every module plus every sample file.
3. **The sample recording format** (`formatVersion: 1`). *Locked:* how a recorded run is stored in the bundled sample files. *Why it is costly:* real recordings are made by hand on a Nano-capable machine; a breaking change means recording all ten samples again (about 90 cloud requests) and rewriting the README fit map. *It would touch:* `src/samples/`, the replay path and the consistency test.
4. **The verdict rule** (90 and 60 Nano-score thresholds, [ADR-0007](DECISIONS.md#adr-0007-verdict-rule-uses-nano-score-thresholds-only)). *Locked:* how NanoFit decides "on-device", "borderline" or "cloud". *Why it is costly:* it is the product's public promise, shown in the demo and README, and recorded samples store the verdict they showed. *It would touch:* `report`, the AC-23 to AC-30 tests, the recordings and the README.
5. **Firebase project, Gemini Developer API backend and cloud model** ([ADR-0002](DECISIONS.md#adr-0002-firebase-ai-logic-sdk-1340-with-the-gemini-developer-api)). *Locked:* free Spark plan and `gemini-3.5-flash-lite`. *Why it is costly:* the Vertex AI backend needs the paid Blaze plan, and the model name appears in the code snippet users copy, the contract tests and the recordings. *It would touch:* `firebaseTransport`, `config`, `snippet`, the recordings and the console setup.
6. **Hosting address and App Check** ([ADR-0003](DECISIONS.md#adr-0003-firebase-hosting-on-the-spark-plan-with-app-check), [ADR-0013](DECISIONS.md#adr-0013-app-check-uses-the-recaptcha-enterprise-provider)). *Locked:* Firebase Hosting on Spark, with a reCAPTCHA Enterprise key registered for that domain. *Why it is costly:* the demo link is shared publicly, and a new domain or provider needs console work, a new key and a redeploy. *It would touch:* environment variables, the console and every published link.
7. **Screen addresses** (`?step=setup`, `run`, `results`, `fix`, `use`, and `fitmap` for the fit map; [ADR-0009](DECISIONS.md#adr-0009-one-screen-per-step-with-the-step-in-the-page-address), [ADR-0015](DECISIONS.md#adr-0015-an-in-app-fit-map-view-separate-from-the-set-up-picker)). *Locked:* each step is its own screen, named in the page address. *Why it is costly:* links in the README, the demo and bookmarks point at these names, and the end-to-end tests and screenshots use them. *It would touch:* `src/nav/`, the README and demo links, and the end-to-end tests. Old names must keep working if they change.
8. **One saved suite in browser storage** (key `nanofit.draft.v1`; [ADR-0004](DECISIONS.md#adr-0004-browser-storage-only-with-bundled-sample-recordings), [ADR-0010](DECISIONS.md#adr-0010-one-saved-suite-and-keeping-a-fix-on-a-sample-saves-a-copy)). *Locked:* each browser keeps exactly one user suite, and a kept fix on a sample becomes that suite as a copy. *Why it is costly:* users' work already sits under this key in this shape; changing the shape without a new key and a reader for the old one silently loses it, and moving to a list of suites changes Set up, the editor and the keep-fix rule. *It would touch:* `src/storage/`, `App.tsx` and the Set up screen.
9. **The hybrid call on the seam** (`ModelTransport.callHybrid`, `HybridMode`, a nullable source; [ADR-0014](DECISIONS.md#adr-0014-a-hybrid-mode-test-through-its-own-transport-call-and-ten-recorded-samples)). *Locked:* hybrid calls are a second transport method with their own client entry point, pacing rule and counter, and their state lives outside run state. *Why it is costly:* both adapters, the lazy wrapper, every test double, the contract test and the fake scenarios implement it; folding it into `call` later would reopen the run path's source check. *It would touch:* `src/models/`, `src/fake/`, `src/run/hybrid.ts` and their tests.
10. **The ten sample ids and the README fit map** ([ADR-0014](DECISIONS.md#adr-0014-a-hybrid-mode-test-through-its-own-transport-call-and-ten-recorded-samples)). *Locked:* the catalog ids appear in `?sample=` links, the recordings' file names and the README table, and the table is tested against the recordings. *Why it is costly:* renaming or replacing a sample breaks shared links and means a new live recording (about 9 cloud requests) and a README edit. *It would touch:* `src/samples/`, the README, the end-to-end tests and the fake scenarios that name samples.
