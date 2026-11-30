# NanoFit

NanoFit tells you whether on-device Gemini Nano is good enough for your prompt: it runs your test cases on Nano and on cloud Gemini through Firebase AI Logic, grades both, and recommends the `InferenceMode` to ship.

- Live app: https://nanofit-870fe.web.app
- Demo video: https://youtu.be/1aYNQ02rQHk
- Source: https://github.com/jegadeesh17/nanofit

![NanoFit welcome screen](docs/images/welcome.png)

## Hackathon requirements

Built for #BuildHybridAI 2026.

| Requirement | How NanoFit meets it |
|---|---|
| Open-source license | Apache-2.0, see [LICENSE](LICENSE). |
| Public repository | https://github.com/jegadeesh17/nanofit |
| Firebase AI Logic used at runtime | Every live model call goes through the Firebase AI Logic JS SDK (`firebase` 13.4.0, Gemini Developer API). Nano runs with `InferenceMode.ONLY_ON_DEVICE`, the cloud model (`gemini-3.5-flash-lite`) with `InferenceMode.ONLY_IN_CLOUD`. The result is a recommended `InferenceMode` plus a paste-ready snippet. |
| App Check | Enabled with the reCAPTCHA Enterprise provider, and enforced for Firebase AI Logic on the hosted project. Localhost uses a debug token that never reaches the production bundle. |

## Features

- Device badge that shows whether Gemini Nano is ready, downloading or not available in this browser.
- Write a prompt, an optional JSON schema and 1 to 10 test cases with expected answers, or start from a bundled sample suite.
- Live run on Nano and on cloud Gemini with live progress; timeouts show up as results instead of hangs.
- Grading: exact match (free, local) for label-style suites; one batched cloud judge call for the rest.
- Results with a pass-rate gauge and median latency per model, a list of failed cases (input, expected answer and both models' answers) and a verdict card.
- "Suggest a fix": after a live run, the cloud model rewrites the prompt from the cases Nano missed while keeping the cases it already gets right, and Nano re-runs the same cases so you can compare before and after. If the new prompt scores lower, the app recommends keeping the original.
- A `getGenerativeModel` snippet configured with the recommended `InferenceMode`, ready to copy.
- "Try it in hybrid mode" on the Use it screen: runs your cases live in the recommended mode and tags each answer with where it ran.
- Sample replay: recorded runs open instantly with no model calls, so the app is fully explorable without a Nano-capable PC.
- Fit map: a table comparing Nano and cloud scores, the gap and the verdict for all ten samples, grouped by verdict; each row opens its recorded result.

## Screenshots

The screenshots come from the preview build, which uses a fake model for live runs; the results screen replays a real recording.

| Choose what to test | Results |
|---|---|
| ![Set up screen with a support-ticket suite](docs/images/setup.png) | ![Results screen with a Borderline verdict](docs/images/results.png) |

![Use-it screen with the recommended mode and snippet](docs/images/use-it.png)

## How the verdict works

The verdict depends only on the Nano score (passed cases divided by cases in the run, as a whole-number percentage; timeouts, invalid output and errors count as fails):

| Nano score | Verdict |
|---|---|
| Nano not available on this device | Can't measure |
| 90% or more | `PREFER_ON_DEVICE` |
| 60% to 89% | Borderline (the "Suggest a fix" button is highlighted) |
| Below 60% | `PREFER_IN_CLOUD` |

The cloud score is always shown in the reason as context. Borderline and unmeasured results default to the cloud in the generated snippet, with a comment saying why. Scores come from at most 10 cases, so treat the verdict as a hint, not a benchmark. The reasoning is in [ADR-0007](docs/DECISIONS.md#adr-0007-verdict-rule-uses-nano-score-thresholds-only).

## Bundled samples

Ten sample suites are recorded from real runs and replay with no model calls. On the Set up screen you choose one from a list that shows each sample's task type and its recorded verdict.

| Sample | Recorded |
|---|---|
| `support-triage` | 2026-11-29 |
| `receipt-extract` | 2026-11-29 |
| `polite-rewrite` | 2026-11-29 |
| `sentiment` | 2026-11-29 |
| `intent-routing` | 2026-11-29 |
| `contact-to-json` | 2026-11-29 |
| `one-sentence-summary` | 2026-11-29 |
| `pii-redaction` | 2026-11-29 |
| `arithmetic-word-problems` | 2026-11-29 |
| `two-step-reasoning` | 2026-11-29 |

All ten were recorded on Chrome 158 on one PC with a GTX 1650. Results depend on hardware and Chrome's model version, so run your own suite to see your numbers.

## Where Gemini Nano is good enough

The recorded samples double as a rough map of which kinds of task Nano handles well. Scores are the share of cases passed. The same table is in the app: choose "Compare all 10 samples" on the welcome screen.

| Sample | Task type | Nano score | Cloud score | Verdict |
|---|---|---|---|---|
| `support-triage` | Ticket triage (label) | 75% | 88% | BORDERLINE |
| `receipt-extract` | Receipt to JSON | 100% | 100% | PREFER_ON_DEVICE |
| `polite-rewrite` | Polite rewrite | 0% | 100% | PREFER_IN_CLOUD |
| `sentiment` | Sentiment (label) | 100% | 100% | PREFER_ON_DEVICE |
| `intent-routing` | Intent routing (label) | 100% | 100% | PREFER_ON_DEVICE |
| `contact-to-json` | Contact details to JSON | 100% | 100% | PREFER_ON_DEVICE |
| `one-sentence-summary` | One-sentence summary | 100% | 100% | PREFER_ON_DEVICE |
| `pii-redaction` | PII redaction | 75% | 100% | BORDERLINE |
| `arithmetic-word-problems` | Arithmetic word problems (number) | 25% | 75% | PREFER_IN_CLOUD |
| `two-step-reasoning` | Two-step reasoning | 50% | 88% | PREFER_IN_CLOUD |

Each row is 4 to 8 cases on one PC with Chrome's built-in Gemini Nano, so it is a hint, not a benchmark.

## Quota guards

The hosted app shares one Firebase project on the free Spark plan (about 15 requests per minute and 500 per day for `gemini-3.5-flash-lite`), so NanoFit spends cloud calls carefully ([ADR-0008](docs/DECISIONS.md#adr-0008-cloud-quota-policy-for-the-shared-free-tier)):

- Samples open in replay by default and make 0 cloud requests.
- Exact-match grading is free; the judge is one batched call.
- Runs are capped at 10 cases, and cloud calls are paced to at most 12 per rolling minute per tab, so back-to-back runs slow down instead of failing.
- After the first 429 in a run, the remaining cloud cases are skipped and shown as "Limit reached". There are no automatic retries.
- A full live cycle (run, fix, re-run) costs at most 13 cloud requests.

## Quick start

Prerequisites:

- Node.js 20.19+ or 22.12+ (24 recommended) and npm 10 or newer.
- For live runs on Nano: desktop Chrome 158 or newer with Gemini Nano available (check `chrome://on-device-internals`). The sample replays and the fake preview work in any current Chrome.

```sh
git clone https://github.com/jegadeesh17/nanofit.git
cd nanofit
npm install
```

Try it without any Firebase project (scripted fake model, no `.env` needed):

```sh
npm run dev:fake
```

Then open http://localhost:5173/?scenario=mixed.

To run against your own Firebase project with the real models:

```sh
cp .env.example .env   # then fill in the values
npm run dev
```

Open http://localhost:5173 in Chrome. You need a Firebase project with a registered web app, Firebase AI Logic enabled with the Gemini Developer API, and App Check registered with reCAPTCHA Enterprise. The setup steps are in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md#setup-requirements) and the deploy runbook is [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md).

## Usage

1. Open the app and choose "See an example result" to replay a recorded run, "Test my own prompt", or "Compare all 10 samples" to see the fit map.
2. Set up: pick a sample suite, or write a prompt and add cases (an input and the expected answer each). Samples are read-only; editing one saves a copy.
3. Run: NanoFit runs every case on Nano and on cloud Gemini, with live progress.
4. Results: read the two gauges and the verdict card, and check the failed cases side by side.
5. Fix: choose "Suggest a fix" to get a rewritten prompt, review it, and let Nano re-run the same cases.
6. Use it: copy the snippet, which already uses the mode your numbers support.

For example, replaying `support-triage` shows Nano at 75% (6 of 8 passed) and cloud at 88% (7 of 8), so the verdict is Borderline and the app points you to "Suggest a fix", which is available after you choose "Run live". Live scores can differ by about one case between runs.

## Running tests

```sh
npm test                                              # lint, typecheck, unit and component tests (fast)
npm run test:all                                      # adds slow tests, Playwright end-to-end tests, a production build and the dist check
node scripts/vitest.mjs run src/report/report.test.ts # one unit test file
npx playwright test e2e/run.spec.ts                   # one end-to-end file
```

Tests use a fake model transport and never call Firebase. Run `npx playwright install chromium` once before the end-to-end tests. Call Vitest through `scripts/vitest.mjs` (as `npm test` does) rather than `npx vitest`; the wrapper avoids a Windows path-casing problem.

## Configuration

Copy `.env.example` to `.env` and fill in the values. Fake mode needs none of them. Firebase web config values are public by design and are compiled into the client bundle, so nothing secret belongs in these variables.

| Variable | Purpose |
|---|---|
| `VITE_FIREBASE_API_KEY` | Firebase web app config: API key. |
| `VITE_FIREBASE_AUTH_DOMAIN` | Firebase web app config: auth domain. |
| `VITE_FIREBASE_PROJECT_ID` | Firebase web app config: project id. |
| `VITE_FIREBASE_APP_ID` | Firebase web app config: app id. |
| `VITE_FIREBASE_MESSAGING_SENDER_ID` | Firebase web app config: messaging sender id. |
| `VITE_FIREBASE_STORAGE_BUCKET` | Firebase web app config: storage bucket. |
| `VITE_RECAPTCHA_SITE_KEY` | Public reCAPTCHA Enterprise site key for App Check. Enterprise keys have no secret key. |
| `VITE_APPCHECK_DEBUG_TOKEN` | App Check debug token for localhost only. Keep it out of version control; the production build fails if the token or its name appears in `dist/`. |

## Project structure

```
.
├── index.html, package.json, vite.config.ts, vitest.config.ts, playwright.config.ts
├── tsconfig.json, eslint.config.js
├── DESIGN.md, PRODUCT.md        # design system and product brief
├── firebase.json, .firebaserc   # Firebase Hosting: serves dist/ with a single-page rewrite
├── public/                      # favicon and self-hosted fonts
├── scripts/                     # vitest wrapper and the dist/ build guard
├── e2e/                         # Playwright specs, run against the fake model
├── docs/                        # specification, architecture, decisions, deployment
└── src/
    ├── main.tsx, App.tsx        # picks adapters for the build mode, composes the screens
    ├── config.ts                # tunables: case cap, timeouts, quota pacing, verdict thresholds
    ├── screens/, ui/, nav/      # the welcome screen, five steps and fit map, shared components, navigation
    ├── firebase/                # Firebase app and App Check setup
    ├── models/                  # model client, Firebase transport, fake transport, error mapping
    ├── device/                  # Gemini Nano availability probe
    ├── suite/, run/, grade/     # suites and validation, the runner, grading
    ├── report/, fix/, snippet/  # scores and verdict, prompt fix, generated code snippet
    ├── samples/                 # bundled suites, their recorded runs and the fit map rows
    └── fake/                    # scripted scenarios for tests and the preview
```

Every model call goes through one transport interface, so tests and the preview run on a fake model while the deployed app uses Firebase AI Logic.

## Documentation

- [docs/README.md](docs/README.md): index of the project documents.
- [docs/SPEC.md](docs/SPEC.md): user journeys and acceptance criteria.
- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md): modules, the model seam, quota plan, setup.
- [docs/DECISIONS.md](docs/DECISIONS.md): architecture decision records.
- [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md): build, smoke run and deploy to Firebase Hosting.
- [CHANGELOG.md](CHANGELOG.md): notable changes.

## License

Apache-2.0. See [LICENSE](LICENSE). Copyright 2026 jegadeesh17.

## How this was built

Designed and built by jegadeesh17 with [SEA (Software Engineering Agents)](https://github.com/jegadeesh17/SoftwareEngineeringAgents), a multi-agent workflow for Claude Code.
