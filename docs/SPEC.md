# NanoFit product specification

This document defines what NanoFit does, as user journeys and testable acceptance criteria.

## 1. Summary

**Vision.** NanoFit is a desktop-Chrome web app that lets a developer check whether Gemini Nano (on-device, via Firebase AI Logic hybrid inference) is good enough for their prompt compared with cloud Gemini (`gemini-3.5-flash-lite`). The developer supplies a prompt, an optional JSON schema and 1-10 test cases with expected answers. NanoFit runs each case on Nano (`ONLY_ON_DEVICE`) and on the cloud model (`ONLY_IN_CLOUD`), grades both, and returns accuracy, latency, failed cases, a recommended Firebase AI Logic `InferenceMode`, a suggested prompt fix and a copy-paste code snippet. Built-in sample suites let anyone try it without a Nano-capable PC.

**Posture.** Prototype. Built for the #BuildHybridAI 2026 hackathon; deployed to Firebase Hosting on the Spark (free) plan with App Check enabled.

**Target persona.** A web developer adding an AI feature with Firebase AI Logic who would like to use `PREFER_ON_DEVICE` but does not know whether Nano is good enough for their task. Secondary audience: hackathon judges (Firebase and Chrome developers), who may not have a Nano-capable machine.

**Constraints that shape behavior.**
- Free tier only: no Cloud Functions, no Search grounding. All model calls happen in the browser through Firebase AI Logic.
- Nano is single-turn, text only in NanoFit, supports JSON and enum structured output, and accepts at most 9,216 tokens per call.
- Nano is slow on modest hardware (about 9 s per long text call on a 4 GB GPU) and can stall on long unattended batches, so runs are capped at 10 cases, every Nano call has a timeout, and nothing loops unattended.

**Testing approach.** Real Nano behavior is verified manually in desktop Chrome (Chrome 158) on a Nano-capable machine. Automated tests replace both the on-device and cloud models with a fake model that returns scripted answers, delays, errors (timeout, 429, offline, invalid JSON) and availability states. Every criterion below is written so it can be checked against that fake.

### Terms

- **Case:** one test input plus its expected answer.
- **Suite:** a prompt, an optional JSON schema and 1-10 cases.
- **Score:** passed cases divided by cases in the run, as a whole-number percentage. Timed-out, invalid-output and errored cases count as fails.
- **Exact-match suite:** a suite whose schema is an enum, or whose expected answers are all single labels (one token, no whitespace, at most 32 characters). Graded locally, case-insensitive after trimming.
- **Token estimate:** `ceil(characters / 4)` of the prompt, schema and one case input combined, computed per case.

## 2. User journeys

### J1. Device status badge

1. The user opens NanoFit in desktop Chrome.
2. A badge in the header shows the Nano status: **Ready**, **Needs download** (with a Download button), or **Not available**.
3. If they click Download, the badge shows download progress and changes to Ready when the model is available.
4. Not available shows a short reason and a link to how to enable Nano in Chrome.

### J2. Choose a sample suite or author a suite

1. The user picks one of the built-in sample suites from a list, or chooses "New suite".
2. For a new suite they enter a prompt, an optional JSON schema, and 1-10 cases, each with an input and an expected answer. They can add and remove cases.
3. The editor shows the case count and the largest per-case token estimate against the 9,216 limit.
4. An authored suite is kept in the browser and is restored when the page is reloaded.

### J3. Run with live progress

1. The user clicks Run.
2. Cases run one at a time: case 1 on Nano, then case 1 on the cloud model, then case 2 on Nano, and so on. Nano and cloud calls do not overlap, with one exception: a Nano call that has timed out and is still stuck after a further 20 s is abandoned, and the run moves on while it finishes in the background and does not wait for it again (see AC-63).
3. Each case row shows its live status per model: queued, running, done, timed out, invalid output, or error.
4. When all cases have finished, grading starts.

### J4. Grading

1. For an exact-match suite, NanoFit compares each answer to the expected answer locally. No cloud call is made.
2. Otherwise, NanoFit sends one batched cloud call (LLM-as-judge) that grades every Nano and cloud answer at once and returns pass or fail per answer.
3. Each answer is marked pass or fail.

### J5. Results table

1. After grading, a table shows the Nano score and cloud score, and the median latency of each model.
2. Below the scores, failed cases are listed with the input, expected answer, Nano answer and cloud answer side by side.
3. If a model could not run every case (for example the cloud limit was reached part-way), its score is labelled "Partial" with "ran X of N" instead of a pass or fail band, and case groups describe those cases with the same word as their cells ("Offline", "Limit reached"), not as failed.

### J6. Verdict card

1. A verdict card shows the recommended `InferenceMode` (or "Can't measure"), a one-line reason that cites the scores and says how many Nano answers were not graded, if any, and a small-sample caveat ("Based on N cases; treat as a hint, not a benchmark").

### J7. Suggest a fix and re-run Nano

1. The user clicks "Suggest a fix".
2. The cloud model rewrites the prompt using the failed cases. The rewritten prompt is shown next to the original.
3. The user clicks "Re-run on Nano". Only Nano runs, on the same cases, with the rewritten prompt.
4. The answers are graded as in J4, and the card shows the Nano score before and after. The verdict is recomputed from the new Nano score and the original cloud score.
5. The user can keep the rewritten prompt as the suite prompt or discard it.

### J8. Copy the code snippet

1. The results view shows a `getGenerativeModel` snippet configured with the recommended `InferenceMode` and the suite prompt (and schema, if any).
2. The user clicks Copy and the snippet is on the clipboard.

### J9. Replay mode for sample suites

1. When the user opens a sample suite, it opens in replay mode: recorded Nano and cloud answers, grades, latencies and verdict are shown immediately.
2. A label reads "Recorded on Chrome <version>, <YYYY-MM-DD>".
3. Replay makes zero model calls.
4. A "Run live" button starts a normal live run (J3) on the same suite.

## 3. Acceptance criteria

### J1. Device status badge

- AC-1: Given the on-device model reports available, When the page loads, Then the badge shows "Ready".
- AC-2: Given the on-device model reports downloadable, When the page loads, Then the badge shows "Needs download" with a Download button.
- AC-3: Given the badge shows "Needs download", When the user clicks Download, Then the badge shows download progress, and when the model reports available it shows "Ready".
- AC-4: Given the on-device model reports unavailable or the browser lacks the on-device API, When the page loads, Then the badge shows "Not available" with a reason and a link to enable instructions.

### J2. Choose a sample suite or author a suite

- AC-5: Given the app is loaded, When the user opens the suite picker, Then at least one sample suite and a "New suite" option are listed.
- AC-6: Given a new suite with fewer than 10 cases, When the user clicks "Add case", Then a new empty case row is added.
- AC-7: Given a suite with 10 cases, When the user looks at the editor, Then "Add case" is disabled.
- AC-8: Given a suite with at least one case, When the user removes a case, Then the case count decreases by one.
- AC-9: Given the user has edited a suite, When they reload the page, Then the prompt, schema and cases are restored from browser storage.
- AC-10: Given the editor is open, When the user edits any field, Then the displayed case count and the largest per-case token estimate update.

### J3. Run with live progress

- AC-11: Given a valid suite, When the user clicks Run, Then calls are made in the order Nano case 1, cloud case 1, Nano case 2, cloud case 2, and so on, and each call starts only after the previous call has returned or settled, so no two model calls are in flight at once; the only exception is an abandoned Nano call (AC-63).
- AC-12: Given a run is in progress, When a call starts or finishes, Then that case's status for that model changes to running, then to done, timed out, invalid output, or error.
- AC-13: Given a run is in progress, When the user looks at the Run button, Then it is disabled until the run finishes.
- AC-14: Given Nano calls are made, When a request is sent, Then it uses `InferenceMode` `ONLY_ON_DEVICE`; and cloud calls use `ONLY_IN_CLOUD` with model `gemini-3.5-flash-lite`.

### J4. Grading

- AC-15: Given an exact-match suite, When all cases finish, Then each answer is graded by trimmed, case-insensitive comparison and no grading cloud call is made.
- AC-16: Given a suite that is not exact-match, When all cases finish, Then exactly one grading cloud call is made, covering every Nano and cloud answer that produced output.
- AC-17: Given the grading call returns valid JSON with a pass or fail per answer, When grading completes, Then each answer shows its grade.
- AC-18: Given the grading call returns invalid JSON or omits an answer, When grading completes, Then the affected answers show "not graded", stay in the score denominator and count as fails, and a message says grading was incomplete.

### J5. Results table

- AC-19: Given a graded run of N cases, When the results table renders, Then each model's score equals passed cases divided by N, as a whole-number percentage.
- AC-20: Given a graded run, When the results table renders, Then each model's median latency is computed over its cases that returned output, and the count of those cases is shown.
- AC-21: Given a graded run, When the results table renders, Then every case that failed on either model is listed with input, expected answer, Nano answer and cloud answer side by side.
- AC-22: Given a graded run where no case failed, When the results table renders, Then the failed-cases area says "No failed cases".
- AC-64: Given a run where some cases' cells for a model read "Offline", "Limit reached", "Not available" or "Not graded", When a results group sub-label describes those cases, Then it uses the same word as the cells with the count (for example "4 cases: cloud offline" or "2 cases: cloud limit reached") and never says those cases "failed"; and cases whose cell is a graded fail, "Timed out", "Invalid output" or an error are still described as failed, each kind with its own count.
- AC-66: Given a run of N cases where a model ran X cases with 0 < X < N (a case counts as run when that model's call was made and returned or settled; cells marked "Limit reached", "Offline" or "Not available" were not run), When its gauge renders, Then the gauge is labelled "Partial" with "ran X of N", shows no pass, borderline or fail band colour and no "Pass", "Borderline" or "Fail" mark, and its score numeral still equals passed cases divided by N as in AC-19; and Given the model ran 0 cases, Then its gauge shows no band colour and no score band mark, and is labelled with the word on its cells (for example "Offline" or "Limit reached"); when its cells carry more than one of those words, the label is the word on the most cells, and a tie goes to the first in the order "Not available", "Limit reached", "Offline".

### J6. Verdict card and verdict rule

- AC-23: Given the Nano status is Not available, When a run completes, Then the verdict is "Can't measure" with the reason that Nano is not available on this device.
- AC-24: Given Nano score >= 90% and Nano score >= cloud score - 10 points, When the verdict is computed, Then it recommends `PREFER_ON_DEVICE`.
- AC-25: Given Nano score 90% and cloud score 100%, When the verdict is computed, Then it recommends `PREFER_ON_DEVICE` (boundary of the 10-point margin).
- AC-26: Given Nano scores of exactly 89%, 60% and 59%, When the verdict is computed for each, Then the results are "Borderline", "Borderline" and `PREFER_IN_CLOUD` respectively (threshold boundaries).
- AC-27: Given Nano score from 60% to 89%, When the verdict is computed, Then the verdict is "Borderline", the reason suggests running "Suggest a fix", and the "Suggest a fix" button is highlighted.
- AC-28: Given Nano score below 60%, When the verdict is computed, Then it recommends `PREFER_IN_CLOUD`.
- AC-29: Given no cloud score is available for the run (every cloud call failed with offline or 429), When the verdict is computed, Then the verdict is based on the Nano thresholds alone and the reason says the cloud comparison is missing.
- AC-30: Given any verdict, When the card renders, Then it shows a one-line reason citing both scores (or the missing one), plus the not-graded clause when AC-65 applies, and the caveat "Based on N cases; treat as a hint, not a benchmark".
- AC-65: Given a run where Nano ran and K of its answers (1 <= K <= N) show "Not graded", offline (AC-61) or because grading was incomplete (AC-18), When the verdict card renders, Then the one-line reason keeps the Nano pass percentage and adds one clause with K and the cause, for example "Nano's 4 answers were not graded (offline)" or "Nano's 1 answer was not graded (grading incomplete)"; and Given the cloud ran and K of its answers show "Not graded" (offline or grading incomplete), Then the reason likewise adds one clause with K and the cause, for example "Cloud's 10 answers were not graded (grading incomplete)"; and in both cases the verdict, scores and gauge band are unchanged by this clause: they still follow ADR-0007, AC-18 and AC-19, with not graded counted as a fail and score = passed / N.

### J7. Suggest a fix and re-run Nano

- AC-31: Given a graded run with at least one Nano fail and Nano available, When the results render, Then the "Suggest a fix" button is enabled; otherwise it is disabled with a reason.
- AC-32: Given the user clicks "Suggest a fix", When the cloud call returns, Then the rewritten prompt is shown next to the original prompt.
- AC-33: Given a rewritten prompt is shown, When the user clicks "Re-run on Nano", Then only Nano calls are made, one per case, using the rewritten prompt, and no cloud generation calls are made.
- AC-34: Given the Nano re-run finishes, When it is graded, Then grading follows AC-15 and AC-16 for the Nano answers only.
- AC-35: Given the re-run is graded, When the card renders, Then it shows the Nano score before and after, and the verdict is recomputed from the new Nano score and the original cloud score.
- AC-36: Given a re-run has finished, When the user clicks "Keep new prompt", Then the suite prompt is replaced by the rewritten prompt; and When they click "Discard", Then the original prompt is kept.

### J8. Copy the code snippet

- AC-37: Given a verdict of `PREFER_ON_DEVICE` or `PREFER_IN_CLOUD`, When the snippet renders, Then it is a `getGenerativeModel` call with that `InferenceMode`, model `gemini-3.5-flash-lite`, and the suite prompt, and includes the response schema when the suite has one.
- AC-38: Given a verdict of "Borderline" or "Can't measure", When the snippet renders, Then it uses `PREFER_IN_CLOUD` and a comment explains why.
- AC-39: Given the snippet is shown, When the user clicks Copy, Then the clipboard contains exactly the displayed snippet text and a "Copied" confirmation appears.

### J9. Replay mode for sample suites

- AC-40: Given the user opens a sample suite, When it loads, Then recorded answers, grades, latencies, scores and verdict are shown without the user clicking Run.
- AC-41: Given a sample suite is in replay mode, When it is displayed, Then a label reads "Recorded on Chrome <version> · <D Mon YYYY>" (for example "Recorded on Chrome 158 · 29 Nov 2026") with the values from the recording.
- AC-42: Given a sample suite is opened and viewed in replay mode, When the model call counters are inspected, Then zero on-device and zero cloud calls were made.
- AC-43: Given a sample suite is in replay mode, When the user clicks "Run live", Then a live run starts as in AC-11, and the replay label is removed when it finishes.
- AC-44: Given the Nano status is Not available, When the user opens a sample suite, Then the recorded Nano results are shown with the replay label, so the comparison is visible without Nano.

### Errors and edge cases

**Nano unavailable**
- AC-45: Given the Nano status is Not available, When the user clicks Run, Then only cloud calls are made, and every Nano cell says "Not available" with the reason and a link to enable instructions.

**Nano timeout**
- AC-46: Given a Nano call that has not returned after 20 s, When the timeout elapses, Then the case is marked "Timed out" for Nano and counts as a fail, and the run continues with the next call (in a full run, the cloud call for that case) once the Nano call settles or the settle cap elapses (AC-63).
- AC-47: Given a Nano call returns after 19.9 s, When it returns, Then it is not marked timed out.
- AC-63: Given a Nano call has been marked "Timed out" (AC-46) and is still running 20 s after the timeout (a settle cap, because an on-device prompt cannot be cancelled; see ADR-0012), When the settle cap elapses, Then the run continues and the next call (in a full run, the cloud call for that case) starts while the abandoned Nano call finishes in the background; no later call waits for that abandoned call again, even while it is still running, and a later Nano call that is abandoned gets its own single settle cap; and any answer the abandoned call later returns is discarded: the Nano cell stays "Timed out" and the answer is never graded, scored or shown.

**Invalid output**
- AC-48: Given a suite with a JSON schema, When a model returns text that is not valid JSON, Then that answer is marked "Invalid output" and counts as a fail without being sent for grading.
- AC-49: Given a suite with a JSON schema, When a model returns valid JSON that does not match the schema, Then that answer is marked "Invalid output" and counts as a fail without being sent for grading.

**Input validation (Run disabled with a message)**
- AC-50: Given the prompt is empty or whitespace only, When the user looks at Run, Then it is disabled and a message says the prompt is required.
- AC-51: Given the suite has 0 cases, When the user looks at Run, Then it is disabled and a message says at least 1 case is required.
- AC-52: Given the suite would have more than 10 cases (for example via restored or pasted data), When the user looks at Run, Then it is disabled and a message says the maximum is 10 cases.
- AC-53: Given a case with an empty input or empty expected answer, When the user looks at Run, Then it is disabled and a message names the incomplete case.
- AC-54: Given any case whose token estimate exceeds 9,216, When the user looks at Run, Then it is disabled and a message names the case and shows its estimate against the 9,216 limit.
- AC-55: Given a case whose token estimate is exactly 9,216, When the user looks at Run, Then the token rule does not disable it.
- AC-56: Given the schema field contains text that is not valid JSON or not a valid JSON Schema, When the user looks at Run, Then it is disabled and a message says the schema is invalid.
- AC-57: Given the schema field is empty, When the user looks at Run, Then the empty schema does not disable it.

**Cloud 429**
- AC-58: Given a cloud call returns HTTP 429 during a run, When the error is received, Then the message "Cloud limit reached, try again in a minute" is shown, that cloud cell and the remaining cloud cells are marked "Limit reached", the remaining Nano calls still run, and all results already collected are kept.
- AC-59: Given the grading call or the "Suggest a fix" call returns 429, When the error is received, Then the same message is shown, the run results stay on screen, and the user can retry that action.

**Offline**
- AC-60: Given the browser is offline, When the user clicks Run, Then Nano calls still run and every cloud cell shows "Offline".
- AC-61: Given the browser is offline and the suite is not exact-match, When cases finish, Then Nano answers show "Not graded (offline)"; and Given the suite is exact-match, Then Nano answers are graded locally as in AC-15.
- AC-62: Given the browser is offline, When the user looks at "Suggest a fix", Then it is disabled with the reason "Needs a connection".

## 4. Non-goals

- No accounts or logins.
- No image cases.
- No cloud-saved suites; suites are stored in the browser only.
- No multi-turn chat.
- No CSV upload.
- No mobile-optimised layout; it only has to stay readable at narrow widths.
- No Firestore.
- No paid tier.

## 5. Open questions

Each question lists the assumption this spec makes until it is settled.

1. **Verdict gap.** Nano >= 90% but more than 10 points below cloud is impossible with scores capped at 100%, so the "Nano >= cloud - 10 points" clause can never fail today and the rule has no gap. Assumption: keep the clause as written (AC-24, AC-25) and add no extra rule. If scoring ever changes, this needs revisiting.
2. **Verdict without cloud results.** The rule compares Nano with cloud, but offline or 429 can leave no cloud score. Assumption: fall back to the Nano thresholds alone and say so in the reason (AC-29).
3. **Snippet for Borderline or Can't measure.** The rule gives no mode. Assumption: the snippet uses `PREFER_IN_CLOUD`, the safe default, with an explanatory comment (AC-38).
4. **When grading is exact-match.** "Label or enum" is not defined precisely. Assumption: an enum schema, or every expected answer is one whitespace-free token of at most 32 characters (see Terms).
5. **Token estimate.** No tokenizer runs in the browser. Assumption: `ceil(characters / 4)` over prompt + schema + one case input, checked per case, with no reserve for output tokens.
6. **Median latency.** Assumption: computed over calls that returned output; timed-out and errored calls are excluded and the included count is shown (AC-20).
7. **Grading failures.** The judge call itself may return bad JSON. Assumption: affected answers show "not graded" and count as fails (AC-18); there is no automatic retry.
8. **429 during a run.** Assumption: after the first 429, NanoFit stops making cloud generation calls for the rest of that run instead of retrying, to protect the free-tier quota (AC-58).
9. **Browser storage of authored suites.** The scope says suites are browser only but does not require saving. Assumption: the current authored suite is kept in local storage and restored on reload (AC-9); there is no list of saved suites.
10. **Sample suite recordings.** Assumption: recordings are static files shipped with the app, made on Chrome 158, and include the verdict, so replay needs no computation beyond rendering.
11. **Next Nano call after an abandoned one.** AC-63 says no call waits for an abandoned Nano call after its settle cap, so the next case's Nano call starts in its normal turn even while the abandoned call is still running. The on-device runtime may still queue it behind the abandoned call. Assumption: the 20 s timeout in AC-46 counts from when NanoFit makes the call, so a queued call can time out and is then abandoned with its own settle cap.
12. **Results wording for cases a model could not answer.** The project owner approved three rules on 2026-11-28: group sub-labels use the cell word (AC-64), the verdict reason states ungraded Nano answers (AC-65), and a model that ran only some cases gets a "Partial" gauge (AC-66). The owner also confirmed these extensions the same day: AC-64 covers every cell word that is not a real fail ("Offline", "Limit reached", "Not available", "Not graded") on either model, not only the two cloud words named in the decision; a "Not graded" answer still counts as a fail in the score but is described as not graded; AC-65 applies to the recomputed verdict after a re-run as well; and when a model ran 0 of N cases, its gauge also drops the band colour and shows its cell word instead of "Partial" (AC-66), since "ran 0 of N" says nothing useful. If a run mixes both not-graded causes, the reason gives one count per cause.
