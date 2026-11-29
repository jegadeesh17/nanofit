# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added

- "Try it in hybrid mode" on Use it: sends each case once with the recommended `PREFER_ON_DEVICE` or `PREFER_IN_CLOUD` mode through Firebase AI Logic hybrid inference and tags each answer with where it ran (on-device, cloud, cloud fallback or source unknown), with a summary line; nothing is graded (ADR-0014).
- Hybrid-mode calls share the cloud pacing of 12 calls per rolling minute: a call expected to run on the device starts at once while a cloud slot is free, and any call that may have reached the cloud is counted (AC-70).
- Seven new bundled samples (sentiment, intent routing, contact details to JSON, one-sentence summary, PII redaction, arithmetic word problems, two-step reasoning), each a live recording, for ten in all.
- Sample chooser on Set up as a list showing each sample's task type and recorded verdict, with "New suite…" as a separate button.
- In-app fit map: a comparison table of Nano and cloud scores, gap and verdict for all ten samples, grouped by verdict, with each row opening its recorded result (ADR-0015).
- README section "Where Gemini Nano is good enough" with the fit map table, tested against the recordings.
- Live model path: runs a suite on Chrome's on-device Gemini Nano and on the cloud model through Firebase AI Logic, behind the same transport interface as the scripted fake.
- Firebase app and App Check initialisation, with a debug token for local development only.
- Mapping of Firebase SDK errors to the app's offline, limit reached, timeout and error states.
- Chrome on-device model probe that reports whether Nano is ready, downloading or not available, with a link to enable it.
- Contract tests for the model transport, run against both the fake and the Firebase adapter.
- `dev:lab` script for developing against a temporary Firebase project.
- Build guard (`check-dist`) that fails the production build if it contains the fake transport, the App Check debug token's setting name or value, or the temporary project's id.
- Playwright end-to-end tests and a `test:all` command covering unit, build and browser tests.
- Results wording for cases a model could not answer: group labels use the cell word ("cloud offline", "cloud limit reached") instead of "failed" (AC-64).
- Verdict reason states how many Nano answers were not graded and why (AC-65).
- "Partial" gauge with "ran X of N" for a model that ran only some cases (AC-66).
- Setup banner naming the real cause when the cloud rejects the App Check or Firebase configuration.
- Firebase Hosting configuration for the production project, with cache headers and a single-page rewrite, and a deploy runbook (`docs/DEPLOYMENT.md`).
- Development-only recording exporter and "Export recording" button, so a graded live run can become a replayable sample.

- README with the hackathon requirements, the verdict rule, quota guards and setup, and the Apache-2.0 license.
- Verdict reason states how many cloud answers were not graded and why (AC-65).
- Fix panel lists the cases whose Nano result changed after a re-run, and the cloud gauge is marked "Cloud answers unchanged" during a Nano-only re-run.
- Long answers show a scroll cue and are reachable by keyboard.
- Type-check test for the generated code snippet, and end-to-end tests for sample replay, the prompt fix, error states and step navigation.

### Changed

- Choosing a recorded sample on Set up makes its recorded result reachable without a run (AC-40).
- Use it shows its existing notice instead of the hybrid panel when there are no current results (AC-76).
- `?autorun=1` only works in the fake build.
- A stuck on-device call is abandoned after a settle cap, and each abandoned call is waited on at most once (ADR-0012).
- App Check attests with the reCAPTCHA Enterprise provider (ADR-0013).
- The receipt-extraction and polite-rewrite samples are now live recordings (Chrome 158, 2026-11-29) instead of synthetic demo data.
- The welcome screen fits the hero, the three steps and both entry buttons in one laptop window.

- Welcome entry buttons use the standard button size and sit on the same three columns as the steps.
- On desktop, the Results screen's Back and Next row no longer sticks over the verdict.
- Finished score tallies name unanswered cases by their cell word ("0 pass · 8 offline") and drop "so far".
- An empty "Passed" group is hidden, and a side with no timed answers reads "No answers to time."
- The setup banner says the cloud rejected at least one call, instead of claiming every call failed.

### Fixed

- The support-triage sample now holds a live recording instead of prototype demo data.
- Arrow keys in the sample list no longer open the editor and discard the chosen sample.
- A hybrid call that skipped the queue and ended without a reported source is counted in the cloud pacing window.
- Re-run on Nano is blocked with a reason when Nano is not ready.
- Dimmed gauge text during a Nano-only re-run keeps AA contrast.
- The recording exporter refuses runs whose answers hit a quota, offline, unavailable or error state, or whose grading did not finish.
- Settings are read statically, so the App Check debug token never reaches the production bundle.
- Answers that could not be graded offline are labelled "Not graded (offline)" (AC-61).
- Keyboard focus is no longer hidden under the sticky Back and Next row (WCAG 2.2 SC 2.4.11).
- Details toggles show their full focus ring.
- The gauge and the verdict reason now count a case as run by the same rule.
- The timeout message appears once in the answer pane.
- The "Copy code" button lines up with the code block on narrow screens.
