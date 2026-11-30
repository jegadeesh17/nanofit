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

1. A verdict card shows the recommended `InferenceMode` (or "Can't measure"), a one-line reason that cites the scores and says how many Nano answers were not graded, if any, and a small-sample caveat ("Based on N cases; answers can vary between runs, so treat as a hint, not a benchmark").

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

### J10. Try the recommendation in hybrid mode

Starts from the existing Use it step, which shows the verdict's snippet (J8) for a replayed sample or a finished live run.

1. The user clicks "Try it in hybrid mode".
2. A note says this checks where answers run, not whether they are right: nothing is graded and no score is shown.
3. NanoFit runs every case of the suite on screen once, one at a time, through Firebase AI Logic with the recommended `InferenceMode`: `PREFER_ON_DEVICE` when the verdict is `PREFER_ON_DEVICE`, otherwise `PREFER_IN_CLOUD`. It uses the current suite prompt and schema, the same ones the snippet shows.
4. Each case shows its answer in the existing answer pane and a source tag: "On-device", "Cloud", or "Cloud fallback" when the mode is `PREFER_ON_DEVICE` and the answer came from the cloud.
5. When every case has finished, a summary line says how many answers ran on the device and how many in the cloud, for example "6 of 8 answered on-device, 2 in the cloud".
6. On a machine without Nano, a sample whose verdict is `PREFER_ON_DEVICE` shows every answer as "Cloud fallback", which is how hybrid inference behaves for that visitor.

### J11. Pick from ten recorded samples and read the fit map

Starts from the existing sample picker (J2 step 1) and replay mode (J9), which today hold three samples.

1. The user opens "Start from a sample" and sees ten samples as a list. Each row shows the sample name, its task type and its recorded verdict.
2. They pick one; it opens in replay (J9) with zero model calls.
3. On a phone-width screen (390 px) the list stays readable and every row can be picked.
4. A reader of the README finds a "Where Gemini Nano is good enough" table: one row per sample with its task type, Nano score, cloud score and verdict, and a caveat that each row is a hint, not a benchmark.
5. In the app, the user follows "Compare all 10 samples" on the welcome screen, or "Compare all samples" above the Set up sample list, and sees the fit map: a read-only table titled "Where Gemini Nano is good enough" with a caveat that it covers 10 tasks of 4 to 8 cases each, recorded on one PC, and is a hint, not a benchmark.
6. The table has one row per sample, grouped as "Nano is good enough", "Borderline" and "Use the cloud", each with its count. A row shows the sample name, task type, Nano score and cloud score (each a number with a small bar), the gap in points and the verdict. Opening and reading it makes no model calls.
7. The user picks "Open result" on a row and lands on that sample's recorded result on the Results step, in replay (J9).
8. The fit map is not one of the five steps; its Back control returns the user to where they came from.

## 3. Acceptance criteria

### J1. Device status badge

- AC-1: Given the on-device model reports available, When the page loads, Then the badge shows "Ready".
- AC-2: Given the on-device model reports downloadable, When the page loads, Then the badge shows "Needs download" with a Download button.
- AC-3: Given the badge shows "Needs download", When the user clicks Download, Then the badge shows download progress, and when the model reports available it shows "Ready".
- AC-4: Given the on-device model reports unavailable or the browser lacks the on-device API, When the page loads, Then the badge shows "Not available" with a reason and a link to enable instructions.

### J2. Choose a sample suite or author a suite

- AC-5: Given the app is loaded, When the user opens the suite picker, Then at least one sample suite is listed and a "New suite" button is shown.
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
- AC-21: Given a graded run, When the results table renders, Then every case whose Nano cell counts as a fail (a graded fail, "Not graded", "Timed out", "Invalid output", an error, "Not available", "Limit reached" or "Offline") is listed under "Cases Nano got wrong", and every other case, including a case only the cloud model missed, is listed in the collapsed "Passed (N)" group, whose sub-label counts the cloud-only misses; each case row shows the On-device and Cloud marks, and expanding it shows input, expected answer, Nano answer and cloud answer side by side.
- AC-22: Given a graded run where no case's Nano cell counts as a fail (cloud misses do not matter), When the results table renders, Then the "Cases Nano got wrong" area says "Nano got every case right."
- AC-64: Given a run where some cases' cells for a model read "Offline", "Limit reached", "Not available" or "Not graded", When a results group sub-label describes those cases, Then it uses the same word as the cells with the count (for example "4 cases: cloud offline" or "2 cases: cloud limit reached") and never says those cases "failed"; and cases whose cell is a graded fail, "Timed out", "Invalid output" or an error are still described as failed, each kind with its own count.
- AC-66: Given a run of N cases where a model ran X cases with 0 < X < N (a case counts as run when that model's call was made and returned or settled; cells marked "Limit reached", "Offline" or "Not available" were not run), When its gauge renders, Then the gauge is labelled "Partial" with "ran X of N", shows no pass, borderline or fail band colour and no "Pass", "Borderline" or "Fail" mark, and its score numeral still equals passed cases divided by N as in AC-19; and Given the model ran 0 cases, Then its gauge shows no band colour and no score band mark, and is labelled with the word on its cells (for example "Offline" or "Limit reached"); when its cells carry more than one of those words, the label is the word on the most cells, and a tie goes to the first in the order "Not available", "Limit reached", "Offline".

### J6. Verdict card and verdict rule

- AC-23: Given the Nano status is Not available, When a run completes, Then the verdict is "Can't measure" with the reason that Nano is not available on this device.
- AC-24: Given Nano ran and Nano score >= 90%, When the verdict is computed, Then it recommends `PREFER_ON_DEVICE` whatever the cloud score (ADR-0007).
- AC-25: Given Nano score exactly 90% and cloud score 100%, When the verdict is computed, Then it recommends `PREFER_ON_DEVICE` (lower boundary of the on-device threshold; the cloud score does not change the verdict, ADR-0007).
- AC-26: Given Nano scores of exactly 89%, 60% and 59%, When the verdict is computed for each, Then the results are "Borderline", "Borderline" and `PREFER_IN_CLOUD` respectively (threshold boundaries).
- AC-27: Given Nano score from 60% to 89%, When the verdict is computed, Then the verdict is "Borderline", the reason suggests running "Suggest a fix", and the "Suggest a fix" button is highlighted.
- AC-28: Given Nano score below 60%, When the verdict is computed, Then it recommends `PREFER_IN_CLOUD`.
- AC-29: Given no cloud score is available for the run (every cloud call failed with offline or 429), When the verdict is computed, Then the verdict is based on the Nano thresholds alone and the reason says the cloud comparison is missing.
- AC-30: Given any verdict, When the card renders, Then it shows a one-line reason citing both scores (or the missing one), plus the not-graded clause when AC-65 applies, and the caveat "Based on N cases; answers can vary between runs, so treat as a hint, not a benchmark".
- AC-65: Given a run where Nano ran and K of its answers (1 <= K <= N) show "Not graded", offline (AC-61) or because grading was incomplete (AC-18), When the verdict card renders, Then the one-line reason keeps the Nano pass percentage and adds one clause with K and the cause, for example "Nano's 4 answers were not graded (offline)" or "Nano's 1 answer was not graded (grading incomplete)"; and Given the cloud ran and K of its answers show "Not graded" (offline or grading incomplete), Then the reason likewise adds one clause with K and the cause, for example "Cloud's 10 answers were not graded (grading incomplete)"; and in both cases the verdict, scores and gauge band are unchanged by this clause: they still follow ADR-0007, AC-18 and AC-19, with not graded counted as a fail and score = passed / N.

### J7. Suggest a fix and re-run Nano

- AC-31: Given a graded live run with at least one Nano fail and Nano available, When the results render, Then the "Suggest a fix" button is enabled; otherwise it is disabled with a reason. In replay mode the reason is "Run live first, so before and after are measured on this device", so the before and after scores always come from the same device.
- AC-32: Given the user clicks "Suggest a fix", When the cloud call returns, Then the rewritten prompt is shown next to the original prompt.
- AC-33: Given a rewritten prompt is shown, When the user clicks "Re-run on Nano", Then only Nano calls are made, one per case, using the rewritten prompt, and no cloud generation calls are made.
- AC-34: Given the Nano re-run finishes, When it is graded, Then grading follows AC-15 and AC-16 for the Nano answers only.
- AC-35: Given the re-run is graded, When the card renders, Then it shows the Nano score before and after, and the verdict is recomputed from the new Nano score and the original cloud score. When the after score is lower than the before score, the card says "The new prompt scored lower. Keep your original prompt." and "Discard" is the primary action; when the scores are equal, it says "No change in score."
- AC-36: Given a re-run has finished, When the user clicks "Keep new prompt", Then the suite prompt is replaced by the rewritten prompt; and When they click "Discard", Then the original prompt is kept.

### J8. Copy the code snippet

- AC-37: Given a verdict of `PREFER_ON_DEVICE` or `PREFER_IN_CLOUD`, When the snippet renders, Then it is a `getGenerativeModel` call with that `InferenceMode`, model `gemini-3.5-flash-lite`, and the suite prompt, and includes the response schema when the suite has one.
- AC-38: Given a verdict of "Borderline" or "Can't measure", When the snippet renders, Then it uses `PREFER_IN_CLOUD` and a comment explains why.
- AC-39: Given the snippet is shown, When the user clicks Copy, Then the clipboard contains exactly the displayed snippet text and a "Copied" confirmation appears.

### J9. Replay mode for sample suites

- AC-40: Given the user opens a sample suite, When it loads, Then recorded answers, grades, scores and verdict are shown without the user clicking Run, and the recorded latencies are available on the Results step in the "Latency details" section (which may start closed) without a run.
- AC-41: Given a sample suite is in replay mode, When it is displayed, Then a label reads "Recorded on Chrome <version> · <D Mon YYYY>" (for example "Recorded on Chrome 158 · 29 Nov 2026") with the values from the recording.
- AC-42: Given a sample suite is opened and viewed in replay mode, When the model call counters are inspected, Then zero on-device and zero cloud calls were made.
- AC-43: Given a sample suite is in replay mode, When the user clicks "Run live", Then a live run starts as in AC-11, and the replay label is removed when it finishes.
- AC-44: Given the Nano status is Not available, When the user opens a sample suite, Then the recorded Nano results are shown with the replay label, so the comparison is visible without Nano.

### J10. Try the recommendation in hybrid mode

- AC-67: Given the Use it step shows a verdict for the suite on screen (replayed or live), When it renders, Then it shows a "Try it in hybrid mode" button and a note that says the test checks where answers run, not whether they are right, and that nothing is graded.
- AC-68: Given the verdict is `PREFER_ON_DEVICE`, When the user clicks "Try it in hybrid mode", Then every call uses `InferenceMode` `PREFER_ON_DEVICE`; and Given the verdict is `PREFER_IN_CLOUD`, "Borderline" or "Can't measure", Then every call uses `PREFER_IN_CLOUD`; in both cases the cloud model is `gemini-3.5-flash-lite` and the screen names the mode used.
- AC-69: Given a suite of N cases, When the user clicks "Try it in hybrid mode" once, Then at most N model calls are made in total (at most one per case, none for grading, judging or retries), one at a time in case order, each starting only after the previous one has returned or settled, using the current suite prompt and schema.
- AC-70: Given hybrid-mode calls are made under the existing pacing of 12 cloud calls per rolling minute per tab, When a call is expected to run on the device (Nano is Ready and either the mode is PREFER_ON_DEVICE or the browser is offline), Then it starts without waiting while the rolling minute has a free cloud slot, and waits for a cloud slot like any other call when the window already holds 12 cloud calls; every other call waits for a cloud slot as in a run, even if the SDK then answers it on the device; and a call that did not wait but is answered in the cloud is still counted in the rolling minute, so no 60-second window ever holds more than 12 cloud calls.
- AC-71: Given a hybrid-mode call returns an answer, When its row renders, Then the answer text is shown in the existing answer pane (truncated as elsewhere) with a source tag taken from the SDK's reported inference source: "On-device" for on-device, "Cloud" for cloud under `PREFER_IN_CLOUD`, and "Cloud fallback" for cloud under `PREFER_ON_DEVICE`.
- AC-72: Given a hybrid-mode call returns an answer but the SDK reports no inference source, When its row renders, Then the tag reads "Source unknown" and the answer counts as neither on-device nor cloud in the summary.
- AC-73: Given every case of a hybrid-mode test has finished, When the summary renders, Then it reads "<k> of <n> answered on-device, <m> in the cloud" (for example "1 of 8 answered on-device, 7 in the cloud"), where k counts "On-device" tags and m counts "Cloud" and "Cloud fallback" tags; and when u answers have "Source unknown" or e cases produced no answer, it appends ", <u> source unknown" and ", <e> not answered" respectively, each only when its count is above 0.
- AC-74: Given a hybrid-mode test has run, When the user looks at the results, verdict, scores, snippet and call-free replay of the suite, Then none of them changed: no grade, score, pass or fail mark is shown for the hybrid answers, and the recorded or live run results stay as they were.
- AC-75: Given a sample suite in replay, When it is opened and viewed, Then no hybrid-mode call is made (AC-42 still holds); hybrid-mode calls start only when the user clicks "Try it in hybrid mode", and the button works the same in replay and after a live run.
- AC-76: Given the Use it step has no current results (no run has finished, a run is in progress, or the suite changed since the last run), When the user opens Use it, Then the existing notice ("Run the test first" or "You changed the suite after the last run") is shown instead of the hybrid panel and no hybrid-mode call can start; and Given the panel is shown and a "Suggest a fix" call, a Nano re-run, grading or a hybrid-mode test is in progress, When the user looks at "Try it in hybrid mode", Then it is disabled with a reason shown in the existing disabled-reason pattern.
- AC-77: Given a hybrid-mode test is in progress, When the user looks at Run, "Run live", "Suggest a fix" and "Re-run on Nano", Then they are disabled with a reason until the test finishes, so no two model calls from different actions are in flight at once.
- AC-78: Given the app is opened with `autorun=1` in the fake-model build, When the automatic run finishes, Then no hybrid-mode call has been made and the hybrid-mode test has not started.

**Hybrid-mode errors**
- AC-79: Given a hybrid-mode call returns HTTP 429, When the error is received, Then the message "Cloud limit reached, try again in a minute" is shown, that case and every remaining case show "Limit reached" with no further calls, the answers already shown are kept, and the summary counts the stopped cases as not answered.
- AC-80: Given the browser is offline and the mode is `PREFER_ON_DEVICE`, When the user clicks "Try it in hybrid mode", Then each case's call is still made, and a case answered on the device shows its answer with the "On-device" tag.
- AC-81: Given the browser is offline, the mode is `PREFER_IN_CLOUD` and the Nano status is Ready, When the user clicks "Try it in hybrid mode", Then each case's call is still made, and a case the SDK answers on the device shows its answer with the "On-device" tag; and Given the Nano status is not Ready, Then no call is made for any case and every case shows "Offline".
- AC-82: Given a hybrid-mode call has not returned after 20 s, When the timeout elapses, Then the case shows "Timed out" without a source tag and the test moves on under the settle cap of AC-63; no second call is made for that case.
- AC-83: Given a hybrid-mode call fails with any other error, or the suite has a schema and the answer is not valid JSON or does not match it, When its row renders, Then the case shows the same cell word a run would show for that outcome (for example "Invalid output"); an "Invalid output" answer keeps its source tag and counts by its source in the summary, and an errored case counts as not answered.

### J11. Samples and fit map

- AC-84: Given the app is built, When the bundled samples are listed, Then there are exactly 10: the three existing samples (`support-triage`, `receipt-extract`, `polite-rewrite`, with their current case counts) and seven new samples of 8 cases each: sentiment (exact-match label), intent routing (exact-match label), contact details to JSON (JSON schema), one-sentence summary (judged), PII redaction (judged), arithmetic word problems (exact-match number) and two-step reasoning (judged).
- AC-85: Given any of the 10 samples, When the user opens it, Then AC-40, AC-41, AC-42 and AC-44 hold for it: recorded answers, grades, scores and verdict show at once with the recording label, the recorded latencies are available on the Results step in the "Latency details" section (which may start closed) without a run, and zero on-device and zero cloud calls are made.
- AC-86: Given any of the 10 sample recordings, When its stored verdict is compared with the verdict rule (AC-23 to AC-29) applied to its stored scores and Nano status, Then they agree, and its stored scores equal passed cases divided by its case count (AC-19).
- AC-87: Given the user opens "Start from a sample", When the chooser renders, Then it shows all 10 samples as a list, each row with the sample name, its task type and its recorded verdict, plus the "New suite" button of AC-5 as a separate control outside the list, so moving through the list with arrow keys never starts a new suite; this replaces the chooser's previous layout, and AC-5 still holds.
- AC-88: Given a 390 px wide viewport, When the sample chooser is open, Then the page has no horizontal scroll, every row's name, task type and verdict are visible without truncating the name, and every row can be selected.
- AC-89: Given README.md, When the "Where Gemini Nano is good enough" section is read, Then it has a table with exactly one row per bundled sample and the columns sample, task type, Nano score, cloud score and verdict, each value equal to that sample's recording; and the section states that each row is 4 to 8 cases on one PC and is a hint, not a benchmark.

**Fit map in the app**
- AC-96: Given the welcome screen, When it renders, Then it shows a "Compare all 10 samples" link in addition to its two existing buttons, which keep their labels, order and behaviour; and Given the Set up step's sample list, When it renders, Then a "Compare all samples" link is shown above the list; and When either link is activated, Then the fit map opens.
- AC-97: Given the fit map is open, When it renders, Then it shows the title "Where Gemini Nano is good enough" and a caveat line stating that it covers 10 tasks with 4 to 8 cases each, recorded on one PC, and is a hint, not a benchmark; and no control in it edits, adds or removes a row.
- AC-98: Given the fit map is open, When its rows are counted, Then there is exactly one row per bundled sample (10), and each row shows the sample name, task type, Nano score, cloud score, gap and verdict, where the name, task type, scores and verdict equal that sample's recording and the same values as its README row (AC-89).
- AC-99: Given a fit map row, When its scores and gap are read, Then each score is shown as a whole-number percentage with a bar whose length is proportional to that score, and the gap is the shown Nano score minus the shown cloud score in percentage points, shown with its sign (for example "-13 pts", "0 pts", "+5 pts").
- AC-100: Given the fit map is open, When its groups are read top to bottom, Then the rows are grouped by recorded verdict in the order "Nano is good enough" (`PREFER_ON_DEVICE`), "Borderline", "Use the cloud" (`PREFER_IN_CLOUD`), each group heading shows the number of rows in it, a group with no rows is shown with a count of 0 or omitted, and within a group the rows are sorted by Nano score descending with ties in the sample list order (AC-87).
- AC-101: Given the fit map is open, When its controls are inspected, Then it offers no column sorting, filtering or search, and activating a column header does not reorder the rows.
- AC-102: Given a fit map row, When the user activates its "Open result" action, Then that sample opens on the Results step in replay mode with the replay label (AC-41), and AC-40, AC-42 and AC-44 hold for it.
- AC-103: Given the fit map is open, When it is viewed, Then it is not shown as one of the five steps in the step indicator, and it has a Back control that returns to the welcome screen when the fit map was opened from there, to the Set up step with its sample list when opened from there, and to the welcome screen otherwise (for example after a reload).
- AC-104: Given any Nano status, including Not available, When the user opens the fit map, reads it and goes Back, Then the model call counters show zero on-device and zero cloud calls.
- AC-105: Given a 390 px wide viewport, When the fit map is open, Then the page has no horizontal scroll, every row's sample name, Nano score, cloud score and verdict are visible without truncating the name (the task type may sit under the name and the verdict may show as a compact chip), and every row's "Open result" action can be activated.
- AC-106: Given the fit map is open, When its accessibility tree is inspected, Then it is a table element with a caption and column header cells, each group heading is exposed as a heading or a header row that a screen reader announces with its count, the score bars are hidden from assistive technology so each score's accessible value is its number, and each verdict is shown as text (not only by colour).

**Sample quality**
- AC-90: Given the sentiment and intent routing samples, When their cases are inspected, Then the prompt lists a fixed label set, every expected answer is one label from that set, the suite is exact-match (see Terms), and no two cases share an input.
- AC-91: Given the arithmetic word problems sample, When its cases are inspected, Then every expected answer is a whole number written with digits only (no units, separators or words), and the suite is exact-match.
- AC-92: Given the contact details to JSON sample, When its cases are inspected, Then the schema is valid (AC-56 does not fire) and every expected answer is valid JSON that matches the schema.
- AC-93: Given the one-sentence summary, PII redaction and two-step reasoning samples, When their cases are inspected, Then each expected answer is a single reference answer (not a list of alternatives), and the prompt states the rule a grader needs (for example which details must be redacted and with what placeholder).
- AC-94: Given the 10 sample recordings, When their verdicts are tallied, Then at least one is `PREFER_ON_DEVICE`, at least one is "Borderline" and at least one is `PREFER_IN_CLOUD`.
- AC-95: Given any bundled sample, When its prompt, cases and recorded answers are scanned, Then every email address uses a reserved domain (`example.com`, `example.org` or `example.net`), every phone number is in a range reserved for fiction (for example `555-01XX` in North America or `+44 7700 900XXX` in the UK), and names, addresses and other identifiers are invented.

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
- No grading, score or verdict for the hybrid-mode test; it shows where answers ran, not whether they were right.
- The fit map is not a benchmark: it is one recording per sample on one PC.
- No interactive sorting, filtering or user-added rows in the fit map.
- No share links and no suite import or export.

## 5. Open questions

Each question lists the assumption this spec makes until it is settled.

1. **Verdict gap.** Resolved by [ADR-0007](DECISIONS.md#adr-0007-verdict-rule-uses-nano-score-thresholds-only): the "Nano >= cloud - 10 points" clause could never fail with scores capped at 100%, so it was dropped and the rule uses Nano score thresholds only (AC-24, AC-25).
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
13. **Timeout for hybrid-mode calls.** NanoFit cannot know in advance whether a hybrid call will run on the device or in the cloud. Assumption: every hybrid call gets the 20 s timeout and the AC-63 settle cap, and a timed-out case is not retried in the other mode, which keeps the cost at one call per case (AC-82).
14. **`PREFER_IN_CLOUD` while offline.** We expect the SDK to fall back to the on-device model when the cloud is unreachable. Assumption: NanoFit makes the call when Nano is Ready and shows whatever source the SDK reports; if the SDK fails instead of falling back, the case shows "Offline" (AC-81). This must be checked by hand in Chrome.
15. **Tag for an on-device answer under `PREFER_IN_CLOUD`.** The tags name the source, and "Cloud fallback" is the only fallback tag. Assumption: an on-device answer under `PREFER_IN_CLOUD` is tagged "On-device", not "On-device fallback".
16. **Missing inference source.** The SDK may not report a source for every response. Assumption: such answers are tagged "Source unknown" and counted separately (AC-72).
17. **Invalid output in the hybrid test.** The test is not graded, but a schema suite can still return text that is not valid JSON. Assumption: it shows "Invalid output" as in a run and still counts by where it ran, because the test measures where answers run (AC-83).
18. **Hybrid results lifetime.** Assumption: hybrid-test answers are shown until the suite on screen changes, a new run starts or the page reloads; they are not saved in browser storage.
19. **Spread of verdicts (AC-94).** The spread depends on what Nano actually does when the samples are recorded. Assumption: the task types were chosen so that some should pass (labels), some be borderline (JSON extraction, summary, redaction) and some fail (arithmetic, multi-step reasoning). Recordings are never edited to force a verdict; if a live recording does not produce the spread, the project owner decides whether to replace a sample or relax AC-94.
20. **Unambiguous expected answers.** "Unambiguous to a careful human reader" cannot be fully checked by a test. Assumption: AC-90 to AC-93 check the parts a test can (label sets, digit-only numbers, schema validity, one reference answer, a stated redaction rule), and every new sample's cases are also read through by hand before recording.
21. **Recording cost.** Recording seven samples of 8 cases costs about 60 to 70 cloud calls, within the free tier's daily limit, under the 12-per-minute pacing. Assumption: each sample is recorded once; a failed recording is re-run only after the pacing window clears.
22. **Fit map details.** The project owner approved the in-app fit map on 2026-11-29 without fixing three details. Assumptions: the gap subtracts the two whole-number scores as shown, so the row always adds up for a reader, even though the unrounded difference may be up to 1 point away (AC-99); a recording whose verdict is none of the three groups (for example "Can't measure") is not expected, because AC-94 and AC-86 hold for all 10 recordings, so no fourth group is specified; and after "Open result" the Results step behaves as for any opened sample, with no extra control to return to the fit map (the entry links of AC-96 reopen it).
