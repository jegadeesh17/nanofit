# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added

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

### Changed

- `?autorun=1` only works in the fake build.
- A stuck on-device call is abandoned after a settle cap, and each abandoned call is waited on at most once (ADR-0012).

### Fixed

- Settings are read statically, so the App Check debug token never reaches the production bundle.
- Answers that could not be graded offline are labelled "Not graded (offline)" (AC-61).
- Keyboard focus is no longer hidden under the sticky Back and Next row (WCAG 2.2 SC 2.4.11).
- Details toggles show their full focus ring.
- The gauge and the verdict reason now count a case as run by the same rule.
- The timeout message appears once in the answer pane.
- The "Copy code" button lines up with the code block on narrow screens.
