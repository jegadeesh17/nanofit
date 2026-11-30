# Architecture Decision Records

Why NanoFit is built the way it is: one record per decision about the stack, storage, external services, dependencies and the verdict rule. See [architecture](ARCHITECTURE.md) for the design itself.

| ID | Title | Status | Date |
|---|---|---|---|
| [ADR-0001](#adr-0001-browser-only-single-page-app-with-vite-react-and-typescript) | Browser-only single-page app with Vite, React and TypeScript | Accepted | 2026-11-27 |
| [ADR-0002](#adr-0002-firebase-ai-logic-sdk-1340-with-the-gemini-developer-api) | Firebase AI Logic SDK 13.4.0 with the Gemini Developer API | Accepted | 2026-11-27 |
| [ADR-0003](#adr-0003-firebase-hosting-on-the-spark-plan-with-app-check) | Firebase Hosting on the Spark plan with App Check | Superseded by ADR-0013 | 2026-11-27 |
| [ADR-0004](#adr-0004-browser-storage-only-with-bundled-sample-recordings) | Browser storage only, with bundled sample recordings | Accepted | 2026-11-27 |
| [ADR-0005](#adr-0005-ajv-for-json-schema-validation) | Ajv for JSON Schema validation | Accepted | 2026-11-27 |
| [ADR-0006](#adr-0006-fake-model-transport-for-tests-and-the-prototype) | Fake model transport for tests and the prototype | Accepted | 2026-11-27 |
| [ADR-0007](#adr-0007-verdict-rule-uses-nano-score-thresholds-only) | Verdict rule uses Nano score thresholds only | Accepted | 2026-11-27 |
| [ADR-0008](#adr-0008-cloud-quota-policy-for-the-shared-free-tier) | Cloud quota policy for the shared free tier | Accepted | 2026-11-27 |
| [ADR-0009](#adr-0009-one-screen-per-step-with-the-step-in-the-page-address) | One screen per step, with the step in the page address | Accepted | 2026-11-28 |
| [ADR-0010](#adr-0010-one-saved-suite-and-keeping-a-fix-on-a-sample-saves-a-copy) | One saved suite, and keeping a fix on a sample saves a copy | Accepted | 2026-11-28 |
| [ADR-0011](#adr-0011-develop-on-a-temporary-hackathon-project-deploy-on-the-owners-project) | Develop on a temporary hackathon project, deploy on the owner's project | Accepted | 2026-11-28 |
| [ADR-0012](#adr-0012-a-stuck-on-device-call-is-abandoned-after-a-settle-cap) | A stuck on-device call is abandoned after a settle cap | Accepted | 2026-11-28 |
| [ADR-0013](#adr-0013-app-check-uses-the-recaptcha-enterprise-provider) | App Check uses the reCAPTCHA Enterprise provider | Accepted | 2026-11-28 |
| [ADR-0014](#adr-0014-a-hybrid-mode-test-through-its-own-transport-call-and-ten-recorded-samples) | A hybrid-mode test through its own transport call, and ten recorded samples | Accepted | 2026-11-29 |
| [ADR-0015](#adr-0015-an-in-app-fit-map-view-separate-from-the-set-up-picker) | An in-app fit map view, separate from the Set up picker | Accepted | 2026-11-29 |
| [ADR-0016](#adr-0016-the-fix-prompt-keeps-passing-cases-and-a-fix-is-only-tried-on-a-live-run) | The fix prompt keeps passing cases, and a fix is only tried on a live run | Accepted | 2026-11-30 |

## ADR-0001: Browser-only single-page app with Vite, React and TypeScript

Date: 2026-11-27
Status: Accepted

### Context

NanoFit has to call Gemini Nano, which only exists inside the user's Chrome browser, and it must stay on the free Spark plan, which rules out Cloud Functions. So every model call has to happen in the browser. One developer builds it in a few days.

### Decision

NanoFit is a static single-page app with no server code: TypeScript in strict mode, React 19, built with Vite, linted with ESLint. All logic, including grading and the verdict, runs in the browser.

### Alternatives considered

- **Plain TypeScript without a UI framework:** fewer dependencies, but the live per-case table, the editor and the fix panel are a lot of state to wire by hand.
- **Next.js or another server-rendering framework:** it brings server features we cannot host on Spark and do not need.
- **Svelte or Vue:** both fit, but React has the widest testing tooling and is what most Firebase sample code uses.

### Consequences

- No backend to secure or pay for; the Firebase web config ends up in the public bundle, which is how Firebase web apps work.
- Anything the browser cannot do (secret keys, server-side rate limits) is not available to us; App Check and the quota policy (ADR-0003, ADR-0008) cover that gap.

## ADR-0002: Firebase AI Logic SDK 13.4.0 with the Gemini Developer API

Date: 2026-11-27
Status: Accepted

### Context

The point of NanoFit is to measure Firebase AI Logic hybrid inference: the same `getGenerativeModel` call running on-device or in the cloud. We need a free cloud model and the on-device mode controls.

### Decision

We use the `firebase` JS SDK pinned to exactly 13.4.0 (`firebase/app`, `firebase/app-check`, `firebase/ai`), with `getAI(app, { backend: new GoogleAIBackend() })`. Nano calls use `InferenceMode.ONLY_ON_DEVICE`; cloud calls use `InferenceMode.ONLY_IN_CLOUD` with the model `gemini-3.5-flash-lite`. Structured output uses `onDeviceParams.promptOptions.responseConstraint` on the device and `inCloudParams.generationConfig.responseJsonSchema` with `responseMimeType: 'application/json'` in the cloud. Only two files import the SDK.

### Alternatives considered

- **Calling Chrome's Prompt API and the Gemini REST API directly:** works, but then NanoFit would not measure what a Firebase AI Logic developer actually ships, and the snippet would be untested advice.
- **Vertex AI backend:** needs the paid Blaze plan.
- **A floating SDK version (`^13.4.0`):** the hybrid inference API is new and still changing; an unplanned minor update could change behaviour mid-build.
- **Gemini 2.5 models:** excluded by the hackathon rules.

### Consequences

- The free Gemini Developer API tier limits us to about 15 requests per minute and 500 per day (ADR-0008).
- Upgrading the SDK is a deliberate change that re-runs the transport contract tests.
- How the SDK reports errors (429, network, device not ready) must be checked against the 13.4.0 type definitions; the mapping lives in one file with table-driven tests.

## ADR-0003: Firebase Hosting on the Spark plan with App Check

Date: 2026-11-27
Status: Superseded by ADR-0013

### Context

The app must be publicly reachable for judges, the hackathon requires App Check, and we stay on the free plan. Because the Firebase config is public, anyone could otherwise call our AI Logic quota from a script.

### Decision

We host the built `dist/` on Firebase Hosting (Spark plan) and turn on App Check with the reCAPTCHA v3 provider, with enforcement switched on for Firebase AI Logic. On localhost we use an App Check debug token, which the code reads only inside a development-build branch; a build check fails if the debug token path appears in the production bundle.

### Alternatives considered

- **reCAPTCHA Enterprise provider:** stronger, but needs a Google Cloud billing setup beyond what we need.
- **Other static hosts (GitHub Pages, Netlify):** free too, but Firebase Hosting keeps the project, App Check and the AI quota in one console and fits the hackathon theme.
- **No App Check in development:** simpler, but local runs would then behave differently from production when enforcement is on.

### Consequences

- The reCAPTCHA site key is bound to the hosting domains; adding a custom domain means updating the key.
- A debug token is a credential: it stays in the local `.env`, never in the repository or a production build.

## ADR-0004: Browser storage only, with bundled sample recordings

Date: 2026-11-27
Status: Accepted

### Context

The spec has no accounts and no cloud-saved suites, and many judges will not have a Nano-capable machine. We need the authored suite to survive a reload, and the sample suites to show real Nano results anywhere.

### Decision

The one authored draft is kept in `localStorage` under a versioned key (`nanofit.draft.v1`), with every read and write wrapped so a failure never breaks the app. Sample suites are JSON recordings of real runs (outputs, grades, the Chrome version and the date), bundled with the app and replayed with zero model calls. A development-only exporter creates them from a live run. Replay recomputes the report from the recorded outputs, and a test checks it matches the recorded verdict.

### Alternatives considered

- **Firestore and Firebase Auth:** out of scope by the spec, and they add security rules and sign-in to a prototype.
- **IndexedDB:** more capacity than one suite needs, with a more complex API.
- **Recordings that store only the final verdict:** simpler to render, but replay would then skip the report code, and recordings could silently drift from the current rule.

### Consequences

- Drafts are per browser and per device; clearing site data loses them.
- Recordings are made by hand on a Nano-capable machine, so changing their format means re-recording.

## ADR-0005: Ajv for JSON Schema validation

Date: 2026-11-27
Status: Accepted

### Context

The spec requires us to reject a schema field that is not a valid JSON Schema, and to mark model answers that are valid JSON but do not match the schema as invalid output. Writing a correct JSON Schema validator ourselves would take days.

### Decision

We add Ajv as a dependency. It checks the user's schema (`validateSchema`) and validates each parsed model answer against it.

### Alternatives considered

- **A hand-written subset validator:** small, but it would accept or reject schemas differently from the models and needs its own tests.
- **`@cfworker/json-schema`:** smaller and does not generate code at run time, but it is less widely used and documented.
- **Only checking that the answer parses as JSON:** misses schema mismatches, which is exactly the failure developers need to see.

### Consequences

- Adds roughly 100 KB to the bundle, acceptable for a desktop tool.
- Ajv compiles validators with `new Function`; if we later add a strict Content Security Policy, it would need `unsafe-eval` or a switch to precompiled validators.
- Ajv accepts schema features that Nano or the cloud model may not support; that shows up as model errors or invalid output, not as a validation failure.

## ADR-0006: Fake model transport for tests and the prototype

Date: 2026-11-27
Status: Accepted

### Context

Real Nano runs need a specific machine, are slow (about 9 s per long call) and cannot be scripted to time out or return a 429. The cloud model costs quota. Yet every acceptance criterion must be testable automatically, and the clickable prototype must be the real frontend, not a mock-up.

### Decision

All model calls go through one seam, `ModelTransport`, with two adapters: `firebaseTransport` (the SDK) and `fakeTransport` (scripted text, delays, errors and lingering calls). Timeouts, error-to-status mapping on our side, JSON parsing, schema checks, rate pacing and call counting live once in `ModelClient`, above the seam, so tests on the fake exercise the production logic. The same applies to device status (`DeviceProbe` with a Chrome and a fake adapter). Vite's `fake` mode loads the fakes; the default mode loads the Firebase adapters, and a build check makes sure the fake never ships. Tests use Vitest with React Testing Library, and Playwright (Chromium) runs end-to-end tests against fake mode.

### Alternatives considered

- **A fake at the `CaseOutput` level (the fake returns final statuses):** simpler fake, but tests would then check the fake's statuses rather than our timeout and validation code.
- **Mocking `firebase/ai` everywhere:** ties every test to SDK internals; we mock the SDK only in the transport's own contract tests.
- **Recording and replaying real HTTP traffic:** cannot cover the on-device model, which has no HTTP traffic.
- **Jest instead of Vitest:** needs extra configuration for Vite and ES modules.

### Consequences

- Real Nano and cloud behaviour is checked by hand in Chrome before each deploy; automated tests cannot prove the SDK behaves as the fake does.
- The transport contract tests are the agreement between the two adapters; a new SDK behaviour must be added there first.

## ADR-0007: Verdict rule uses Nano score thresholds only

Date: 2026-11-27
Status: Accepted

### Context

The draft rule recommended `PREFER_ON_DEVICE` when "Nano >= 90% and Nano >= cloud - 10 points". Scores are capped at 100%, so whenever Nano is at least 90% it is automatically within 10 points of the cloud: the second clause can never fail. Keeping a clause that can never change the result makes the rule look stricter than it is and leaves untestable code.

### Decision

The verdict depends only on whether Nano ran and on the Nano score, with both thresholds in one configuration object:

1. Every Nano cell is "Not available": **Can't measure**.
2. Nano score >= 90%: **`PREFER_ON_DEVICE`**.
3. Nano score from 60% to 89%: **Borderline**, and the "Suggest a fix" button is highlighted.
4. Nano score below 60%: **`PREFER_IN_CLOUD`**.

The cloud score is always cited in the reason as context. When no cloud results exist, the reason says the cloud comparison is missing; when the cloud ran only some cases, it says how many. After a re-run, the verdict uses the new Nano score. Scores are whole-number percentages; with at most 10 cases no score falls within half a point below a threshold, so rounding never changes a verdict. AC-24 and AC-25 still hold, because every case they describe has Nano at or above 90%.

### Alternatives considered

- **Keep the 10-point clause as written:** matches the spec text, but it is dead logic under the current thresholds.
- **Compare Nano and cloud on the cases the cloud passed:** meaningful, but adds a second score users must understand, and with 10 cases one case swings it by 10 points or more.
- **Flag suites where the cloud itself scores low (suspect expected answers):** useful, but a new rule the spec does not ask for; a candidate for later.

### Consequences

- The rule is four ordered checks, each covered by a boundary test (89, 60, 59 and 90 against 100).
- If the on-device threshold is ever lowered below 90%, a cloud-gap check becomes meaningful again and needs a new record.

## ADR-0008: Cloud quota policy for the shared free tier

Date: 2026-11-27
Status: Accepted

### Context

All visitors of the deployed app share one Firebase project's free quota for `gemini-3.5-flash-lite`: about 15 requests per minute and 500 per day. A full live cycle (10 cases, judge, fix, re-grade) can use 13 requests. Without care, a few judges could exhaust the day's quota.

### Decision

- Sample suites open in replay mode and make no calls; live runs start only when the user clicks.
- Exact-match suites are graded locally; other suites use one batched judge call.
- After the first 429 in a run, the remaining cloud calls of that run are skipped and the message "Cloud limit reached, try again in a minute" is shown; there are no automatic retries.
- The app paces cloud calls to at most 12 in any rolling minute per browser tab, by waiting rather than failing.

### Alternatives considered

- **Automatic retry with back-off:** spends more of the shared quota exactly when it is scarce.
- **A server-side rate limit:** needs Cloud Functions, which the Spark plan does not offer.
- **A remote "live runs off" switch through Remote Config:** a useful emergency brake, but another service to set up; we keep it as an option if quota becomes a problem during judging.
- **Upgrading to a paid plan:** excluded by the free-tier constraint.

### Consequences

- The daily quota allows roughly 38 full live cycles per day across all visitors; replay keeps the common judge path free.
- Pacing is per tab, so several visitors together can still hit 429; the app then degrades to Nano-only results with a clear message.

## ADR-0009: One screen per step, with the step in the page address

Date: 2026-11-28
Status: Accepted

### Context

NanoFit asks a visitor to do five things in order: set up a suite, run it, read the results, try a fix, and copy the code. Many visitors arrive with little context, and a single long page with a progress bar on top still showed everything at once, so it was hard to tell where to look. We also want to share links that open straight onto a finished result, and we want a reload or the browser's Back button to behave as people expect.

### Decision

The app has a welcome screen and five step screens: Set up, Run, Results, Fix and Use it. Only one screen is shown at a time, each with one job and Back/Next buttons. A step bar above the screens lets the user jump to any step already reached; later steps stay locked. The current screen is stored in the page address as a query parameter (`?step=results`; no parameter means the welcome screen). Moving between screens adds a browser history entry, so Back and Forward work and a reload stays on the same screen. A link to a results screen opens a bundled sample's recorded run, so it shows a finished verdict without any model call. The navigation is about 90 lines of our own code in `src/nav/`, with no routing library.

### Alternatives considered

- **One page with a step bar that scrolls to each section:** we tried it first; the project owner found that only the bar changed and the page stayed just as dense.
- **Path addresses (`/results`):** need a routing library and a hosting rewrite rule for every path, for six screens.
- **Hash addresses (`#results`):** work without rewrites, but clash with in-page anchors such as the "Skip to content" link.
- **Keep the screen only in memory:** simplest, but a reload sends the user back to the start and screens cannot be linked.
- **A routing library such as React Router:** a new dependency that adds little over a single query parameter.

### Consequences

- Every screen can be linked, bookmarked and reloaded; the README and demo can link directly to the example result.
- The step names in the address become public; renaming one later breaks shared links unless the old name keeps working.
- Screens after Set up need an empty state for when there are no results yet, or the results belong to an older version of the suite.
- A link that asks to start a run (`autorun`, fake mode only) has that parameter removed on the first navigation, so a reload never starts a second run.

## ADR-0010: One saved suite, and keeping a fix on a sample saves a copy

Date: 2026-11-28
Status: Accepted

### Context

[ADR-0004](#adr-0004-browser-storage-only-with-bundled-sample-recordings) keeps one authored suite in the browser's local storage, and the sample suites are read-only recordings. Most visitors start from a sample. When they accepted a suggested prompt fix on a sample, the new prompt lived only in memory and was lost on reload, which the project owner flagged as a likely source of frustration. After a reload, Set up also opened on the original sample, so a saved suite was hard to find.

### Decision

- Each browser keeps exactly one user suite, the saved suite, under the existing key `nanofit.draft.v1`. There is no list of suites.
- Samples are never changed. Keeping a fix on a sample, editing a sample, or loading a sample into the editor saves a copy of it (new ids, named "<sample> (copy)") as the saved suite. A kept fix is saved immediately, so it survives a reload.
- Before replacing a saved suite that holds the user's own work, the app asks. A saved suite that is empty, or identical to a bundled sample, counts as holding no work and is replaced without asking. If the user declines, nothing is saved and the screen says so.
- On load, a saved suite that holds user work opens by default. The address can override this: naming a sample, asking for a run, or linking to a step after Set up opens the example sample instead. First-time visitors still land on the samples.

### Alternatives considered

- **Keep the fixed prompt in memory only:** no storage change, but the work is lost on reload; the project owner rejected it.
- **Let users edit samples in place:** the recorded results and the "Recorded on Chrome" label would then describe a suite that no longer exists.
- **A list of saved suites:** more storage and interface work than the spec asks for (it assumes one suite, no list).
- **Always open the samples on load:** simpler, but a kept fix is hard to find after a reload; the project owner chose to open the saved suite.
- **Replace the saved suite without asking:** fewer clicks, but it can silently destroy the user's own suite.

### Consequences

- A user can keep only one suite per browser; starting a new one, or keeping a fix on another sample, replaces it after a confirmation.
- The storage key and shape are unchanged, so existing saved suites still load and no migration is needed.
- Whether a saved suite "holds work" is decided by comparing it with the bundled samples. If a sample's content changes in a later release, an untouched copy of the old version counts as user work and the user is asked once before it is replaced.

## ADR-0011: Develop on a temporary hackathon project, deploy on the owner's project

Date: 2026-11-28
Status: Accepted

### Context

The deployed app runs on the project owner's own Firebase project on the free Spark plan, and every visitor shares its free cloud quota for `gemini-3.5-flash-lite`: about 15 requests per minute and 500 per day ([ADR-0008](#adr-0008-cloud-quota-policy-for-the-shared-free-tier)). Building and testing the live path (real Nano and cloud calls, recording samples, trying fixes) spends that same quota, and a full live cycle can use 13 requests. The hackathon offers a temporary Google Cloud project with extra quota, no card and no charges. It is meant for hackathon use only, lasts about four days from 2026-11-27, expires around 2026-12-01 (after the 2026-11-30 deadline but while judging is still going on), and is deleted when it expires. Firebase can be added to it.

### Decision

- Day-to-day live development and testing use the temporary hackathon project. The deployed app, and everything people can link to, use only the owner's project.
- Both projects use the same backend (the Gemini Developer API through Firebase AI Logic), the same cloud model (`gemini-3.5-flash-lite`) and the same app settings, including the 12-per-minute pacing, so results measured on one carry over to the other. No source file behaves differently depending on which project it talks to.
- The temporary project is selected by a Vite mode called `lab` (`npm run dev:lab`), which reads its own file `.env.lab` with the same variable names as `.env.example`. The file is kept out of git by the existing `.env.*` rule.
- Production builds (`npm run build`) and `firebase deploy` use the default mode and the owner's project only. There is no build or deploy script for the `lab` mode, and the Firebase CLI settings name only the owner's project.
- Nothing that has to last may depend on the temporary project: not the hosting, not the public links, and not the sample recordings, which are committed to the repository and are the only source of truth for replays.
- Before each deploy, at least one live run is made against the owner's project, to check its console setup, App Check and quota.

### Alternatives considered

- **Everything on the owner's project:** simplest setup, but development runs would eat into the 500 daily requests that judges and visitors need.
- **Host the demo on the temporary project:** the project is deleted around 2026-12-01, during judging, so the demo link would stop working.
- **Use a stronger cloud model on the temporary project:** rejected because test results must match production; a different model would change the cloud scores, the verdicts and the recordings.

### Consequences

- The owner's daily quota is kept for the deployed app and the pre-deploy check runs.
- Two Firebase projects need the same console setup: a registered web app, AI Logic with the Gemini Developer API, and App Check with its own debug token for local development.
- Vite reads `.env` first and lets `.env.lab` override it, so a variable missing from `.env.lab` quietly falls back to the owner's value and mixes two projects. `.env.lab` must set every variable, and the build check fails if the temporary project's id appears in a production build.
- When the temporary project expires, `npm run dev:lab` stops working. Development continues with `npm run dev` on the owner's project, and nothing else changes.
- Recordings made on the temporary project stay valid after it is deleted, because they are stored in the repository and were made with the same model and backend.

## ADR-0012: A stuck on-device call is abandoned after a settle cap

Date: 2026-11-28
Status: Accepted

### Context

A run promises that Nano and cloud calls never overlap, so neither side's timing is disturbed by the other (AC-11). A Nano call that does not answer within 20 s is marked "Timed out" (AC-46). The app then tries to cancel it, but the Firebase AI Logic SDK passes the cancel signal only to cloud requests: an on-device prompt cannot be cancelled and keeps running in the browser until Chrome finishes it, which may be much later or never. Waiting for that call keeps the no-overlap promise, but a call that never finishes would then stop the whole run.

### Decision

- The project owner chose to wait for a timed-out Nano call to finish, but only for up to 20 s more (the settle cap, `settleCapMs` in `src/config.ts`, with `abandonedCallPolicy: 'wait-for-settle'`).
- If the call is still running when the cap runs out, it is abandoned: the run continues and the next call starts, even though the abandoned Nano call may still be running. This is the one allowed exception to the no-overlap rule (AC-63).
- Whatever the abandoned call later returns is thrown away. The Nano cell stays "Timed out" and the answer is never graded, scored or shown.
- Each abandoned call is waited for at most once. Its 20 s cap starts the first time the run waits for it, which in a full run is just before the cloud call of the same case. Once that cap has run out, no later call waits for it again, even if it is still running. Another call that gets abandoned later has its own single cap.

### Alternatives considered

- **Wait as long as it takes:** keeps the no-overlap rule exactly, but one stuck Nano call freezes the run.
- **End the run when a call is stuck:** one stuck case throws away the results of every other case.
- **The `continue` policy (never wait):** starts the next call at once, so calls overlap even when Nano would have finished within a second or two.
- **Wait a fresh 20 s before every later call while the stuck call keeps running:** gives the stuck call more chances to finish before later calls overlap it, but one stuck call on case 1 would add up to 40 s to every later case, about six minutes in a 10-case run, for a call that has already shown it is not finishing.

### Consequences

- Cloud latency is not affected by an overlap: the cloud model runs on Google's servers, so a Nano call still busy on the user's machine does not slow it down.
- One stuck call costs a run at most 20 s of waiting, on top of its own 20 s timeout. After that, later calls run in their normal turn and may overlap it.
- The list of abandoned calls belongs to the model client rather than to one run. If the last call of a run is abandoned, its single wait happens before the first call of the next run or re-run. Cells that are skipped without a call (Nano not available, or the cloud limit already reached) do not wait, and grading and fix calls never wait.
- If Nano queues the next prompt behind the stuck one, that next Nano call will probably time out too and is then abandoned with its own cap. The 20 s timeout counts from when that call starts, after any wait.
- In the worst case, where every Nano call in a 10-case run gets stuck, each case adds a 20 s timeout and a 20 s wait (under seven minutes in total), but the run still finishes and every cloud result is kept.
- Changing the rule needs only `src/config.ts`; the runner and the model client stay as they are.

## ADR-0013: App Check uses the reCAPTCHA Enterprise provider

Date: 2026-11-28
Status: Accepted

### Context

[ADR-0003](#adr-0003-firebase-hosting-on-the-spark-plan-with-app-check) chose Firebase Hosting on the Spark plan with App Check, using the reCAPTCHA v3 provider. When we registered the owner's project, the App Check API refused it: App Check support for reCAPTCHA v3 is deprecated and new registrations are no longer accepted, and the Firebase console now offers only reCAPTCHA Enterprise (Google Cloud Fraud Defense). ADR-0003 had rejected Enterprise because we believed it needed billing. That is no longer true: for App Check, reCAPTCHA Enterprise is free up to 10,000 assessments per month without a billing account ([App Check](https://firebase.google.com/docs/app-check)); billing only unlocks all 11 score levels ([reCAPTCHA Enterprise provider](https://firebase.google.com/docs/app-check/web/recaptcha-enterprise-provider)).

### Decision

- Everything in ADR-0003 stays except the provider: the built `dist/` is hosted on Firebase Hosting on the Spark plan, App Check enforcement is on for Firebase AI Logic, and on localhost the App Check debug token is read only inside a development-build branch, with the build check failing if it reaches the production bundle.
- App Check uses `ReCaptchaEnterpriseProvider` from `firebase/app-check` instead of `ReCaptchaV3Provider`, in `src/firebase/app.ts` only.
- The owner's project has a score-based reCAPTCHA Enterprise website key for the domains `localhost`, `nanofit-870fe.web.app` and `nanofit-870fe.firebaseapp.com`, registered in App Check for the web app with a token lifetime of 1 hour. Enforcement for AI Logic is on; replay protection is off.
- The setting keeps its name, `VITE_RECAPTCHA_SITE_KEY`, and now holds the Enterprise site key. An Enterprise key has only a public site key and no secret key.
- The project stays on the Spark plan with no billing account.

### Alternatives considered

- **Keep reCAPTCHA v3:** the App Check API refuses new v3 registrations, so it cannot be set up on the owner's project.
- **Deploy with App Check registered but not enforced:** no provider work, but the Firebase config is public, so anyone could call AI Logic from a script and use up the shared free quota while judges are trying the app.
- **Add a billing account for all 11 score levels:** finer scores give us nothing, because App Check only needs a pass or fail, and billing would take the project off the free setup.

### Consequences

- One import and one constructor change in `src/firebase/app.ts`; no other module, setting name or test seam changes.
- No secret key exists anywhere: nothing to paste into the Firebase console and nothing to keep out of the repository beyond the debug tokens.
- The free allowance of 10,000 assessments per month is far above what a hackathon demo uses. App Check tokens last 1 hour, so a visitor needs roughly one assessment per hour of use.
- The key is bound to its three domains; adding a custom domain means adding it to the key.
- The temporary hackathon project ([ADR-0011](#adr-0011-develop-on-a-temporary-hackathon-project-deploy-on-the-owners-project)) needs no change: it is used only on localhost, where the debug token is what App Check checks, and it expires around 2026-12-01.
- The hosted address is the only place the Enterprise attestation itself runs, so the post-deploy live run is what proves it works.

## ADR-0014: A hybrid-mode test through its own transport call, and ten recorded samples

Date: 2026-11-29
Status: Accepted

### Context

Until now NanoFit called the models only with `ONLY_ON_DEVICE` and `ONLY_IN_CLOUD`, so it could measure each side cleanly. The hybrid modes it recommends, `PREFER_ON_DEVICE` and `PREFER_IN_CLOUD`, appeared only in the code snippet; a visitor never saw them work. The project owner asked for two additions before the code freeze on 2026-11-30: a "Try it in hybrid mode" button on the Use it step that sends each case once in the recommended mode and shows where each answer ran (on the device, in the cloud, or in the cloud as a fallback), without grading it; and seven more samples, ten in total, recorded live on the owner's PC, shown as a list and summarised in a README table of where Nano is good enough. Both must stay inside the shared free cloud quota ([ADR-0008](#adr-0008-cloud-quota-policy-for-the-shared-free-tier)), and the hybrid test must not change any measured result. The Firebase AI Logic SDK reports where an answer ran (`inferenceSource`) only after the call returns, so the app cannot know in advance whether a hybrid call will spend cloud quota.

### Decision

- **A second method on the model seam.** The transport gets `callHybrid(request, signal)`, beside the existing `call`, which stays unchanged. The live adapter builds the model with the hybrid mode and both the on-device and the cloud settings (same cloud model, `gemini-3.5-flash-lite`, same schema), and returns the reported source, or "none" when the SDK reports none. The model client gets a matching `generateHybrid` that reuses its timeout, cancel, stuck-call, error and JSON checks, skips the "Nano answered from the cloud" check, and counts hybrid calls separately. The fake model scripts hybrid answers and sources, with five new named scenarios, so every test runs without a real model.
- **Pacing by expected source.** A hybrid call is expected to run on the device when Nano is Ready and either the mode prefers the device or the browser is offline. Such a call starts at once. Every other hybrid call waits for a cloud slot under the existing limit of 12 per minute per tab. If a call that did not wait is answered in the cloud anyway, it is added to the count afterwards, so later calls still respect the limit.
- **One call per case, no extras.** The test makes at most one call per case, one at a time, with the 20 s timeout and the existing stuck-call settle cap ([ADR-0012](#adr-0012-a-stuck-on-device-call-is-abandoned-after-a-settle-cap)). It makes no warm-up, grading or retry call; after a 429 it stops calling.
- **Separate, short-lived state.** The test's results live in a small hook of their own, not in the run state, and only in memory. They are cleared when a run, re-run or fix starts, when a fix is kept or discarded, when another suite opens, and on Start over. While the test runs, Run, Run live, Suggest a fix and Re-run on Nano are disabled, and the other way round.
- **Ten samples from live recordings only.** Each new sample is first written as a reviewed suite file, then recorded by one live run on the owner's PC and saved with the existing exporter. Recordings are never written or edited by hand, even to get a spread of verdicts. A catalog file fixes the display order and the task type. The Set up picker becomes a list showing each sample's name, task type and recorded verdict. The README table is written by hand from the recordings, and a test fails if it disagrees with them.

### Alternatives considered

- **A `mode` field on the existing `call`:** one method instead of two, but the run path and its Nano source check would have to branch on it the day before the code freeze.
- **A third "hybrid" side next to Nano and cloud:** the compiler would find every place to change, but the per-side types reach the runner, the grades, the report and the recording format.
- **Keeping hybrid results in the run state:** one owner for all model state, but ungraded answers would sit next to the data the report, the snippet and the recording exporter read.
- **Always waiting for a cloud slot before a hybrid call:** simplest, but on-device answers would wait after a full run, which the specification rules out.
- **Never waiting, only counting cloud answers afterwards:** on-device answers never wait, but cloud fallbacks right after a run could exceed the limit and hit 429.
- **Deciding from the previous answer's source:** adapts within a test, but the first call has no previous answer, and the device status already predicts the source.
- **Warming up Nano before the test:** avoids a slow first on-device answer, but adds a model call beyond one per case.
- **Retrying a timed-out case in the other mode:** doubles the cost of a stuck case.
- **Keeping the drop-down picker:** cannot show task type and verdict for ten samples.
- **Hand-made or synthetic recordings for the new samples:** cheaper, but the fit map would then be invented rather than measured.
- **Generating the README table with a script:** another tool to maintain for ten rows; a hand-written table checked by a test gives the same guarantee.
- **Storing the task type in each recording:** changes the exporter and the recording format; a catalog file does not.
- **A developer-only page parameter to open a suite file for recording:** app code for a one-off job; putting the suite file into the saved-suite slot from the browser console needs no code.

### Consequences

- The run path, its call order and its tests are unchanged; everything that implements the transport, including test doubles, gains one method, and the contract tests cover it.
- One click costs at most one cloud request per case (10 at most), and none when Nano answers every case. A full cycle with a hybrid test can use 23 requests instead of 13.
- A call that took a cloud slot but was answered on the device still counts against the limit for a minute, so a later call may wait a little longer than strictly needed; it never makes the app exceed 12 per minute.
- Because there is no warm-up, the first on-device answer in a cold browser session may hit the 20 s timeout and show "Timed out".
- The SDK's behaviour while offline under `PREFER_IN_CLOUD`, and whether it always reports a source, are checked by hand in Chrome; the app shows whatever the SDK reports.
- Recording the seven new samples costs about 60 cloud requests on the owner's project (budget 70 of 500 per day), once. If the live results do not give at least one on-device, one borderline and one cloud verdict, the project owner decides whether to replace a sample or relax that rule.
- The ten sample ids become public in links and in the README; renaming one means a new recording and a README edit.

## ADR-0015: An in-app fit map view, separate from the Set up picker

Date: 2026-11-29
Status: Accepted

### Context

The ten bundled samples together answer the question NanoFit exists for: for which kinds of task is Gemini Nano good enough? Until now that answer was only a table in the README. Visitors to the app saw the samples one at a time, in the Set up list, and had no side-by-side view of the Nano and cloud scores. The project owner approved an in-app comparison on 2026-11-29 (AC-96 to AC-106). It must make no model call, must not change the recordings or their format, and must not become a sixth step, because the five steps describe testing your own prompt, not browsing results.

### Options Considered

- **A separate read-only fit map view, opened from links on the welcome screen and on Set up.** Each sample is one row with its Nano and cloud scores, the gap and the verdict, grouped by verdict, with an "Open result" action that replays the sample. The rows are computed from the recordings by the same code the README check uses.
- **Turn the Set up sample list into the comparison table.** One place instead of two, but the list is a form control for choosing what to run: adding scores, bars and groups to it makes the choice slower to read and harder to use with a keyboard and a screen reader, and on a phone the extra columns do not fit.
- **Keep the comparison in the README only.** No new code, but most visitors never open the README, and the table there cannot open a result.

How the view appears in the page address was a second choice:

- **A new value of the existing step parameter (`?step=fitmap`).** Linking, reload and the browser's Back and Forward buttons work with no new code, and the view is kept out of the step bar because it is not one of the five steps.
- **A separate parameter (`?view=fitmap`) next to the step.** Keeps the step names untouched, but two parameters can disagree (`?step=results&view=fitmap`), and every place that reads the screen would have to check both.
- **No address at all, only in memory.** Simplest, but the view could not be linked and a reload would leave it.

### User's Chosen Architecture

The project owner chose the separate read-only fit map view. It is a screen of its own, named `fitmap` in the existing step parameter, with no step bar and no position among the steps. A small pure function in the samples module builds the ten rows from the catalog order and each recording's report; nothing new is stored in a recording and no model is called. A presentational table component shows the rows, and the welcome screen and Set up each gain one link to it. Back returns to whichever of those two screens opened it, or to the welcome screen after a reload. "Open result" uses the same path as the welcome screen's example button, so the sample opens on Results in replay. The README table stays, and its check now compares it with the same function, so the README and the app cannot disagree.

### Explicit Trade-offs Accepted

- `fitmap` becomes a public address name, like the step names; renaming it later breaks shared links unless the old name keeps working.
- Where Back goes is kept only in memory, so after a reload Back always goes to the welcome screen, even if the visitor came from Set up.
- After "Open result" there is no control back to the fit map; the visitor uses the browser's Back button or one of the two links.
- The view assumes every bundled recording has one of the three verdicts and both scores. A recording that broke this would fail the fast tests rather than show a fourth group.
- The view has no sorting, filtering or search. With ten rows that is enough; more samples would need this decision revisited.
- A second view of the same numbers is one more thing to keep accessible and readable on a 390 px screen, and it adds an end-to-end test file.

## ADR-0016: The fix prompt keeps passing cases, and a fix is only tried on a live run

Date: 2026-11-30
Status: Accepted

### Context

A live run of the same suite on the same PC can give different Nano scores from run to run (for example 3 of 8 and 6 of 8 on the support-ticket sample). Gemini Nano samples its answers, and with 4 to 8 cases one changed answer moves the score by 12 to 25 points. On a replayed sample, the fix card compared the recorded Nano score with a live re-run on the visitor's device, so "before" and "after" came from different runs and could differ by chance alone. The fix request also showed the cloud model only the failed cases, so a rewrite could break cases that were passing, and "Keep new prompt" stayed the recommended action even when the score went down.

### Options Considered

- **Greedy decoding on the device (`topK: 1`, `temperature: 0`).** Would make answers repeatable, but a live check in Chrome 158 showed the Prompt API ignores these options on web pages: a session reports neither value, `LanguageModel.params()` does not exist, and ten identical greedy calls on one borderline ticket gave three different labels. Not possible today.
- **Run each case three times and take the majority answer.** Smooths randomness but does not remove it on near-tie cases, and triples the on-device time of a run that is already slow on modest hardware.
- **Pin the cloud model's sampling.** Not possible: Gemini 3.x models ignore `temperature`, `topP` and `topK`, according to the Firebase AI SDK.
- **Keep sampling as it is, and make every comparison like with like.** Chosen.

### User's Chosen Architecture

The project owner chose to keep Nano's default sampling and make comparisons honest. "Suggest a fix" needs a live run: in replay it is disabled with a reason, so before and after always come from the same device. The fix request lists the cases Nano already answers correctly as cases that must stay correct. When a re-run scores lower, the card says so and makes "Discard" the primary action. The results say that Nano's answers can vary slightly between runs. The bundled recordings stay as recorded on 2026-11-29.

### Explicit Trade-offs Accepted

- Two live runs of the same suite can differ by about one case; a single run is a hint, not a benchmark.
- A fix can still look better or worse by chance alone; the card shows per-case changes so the reader can judge.
- Visitors on a replayed sample must run live before they can try a fix.
