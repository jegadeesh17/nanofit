# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Stack

Vite + React 19 + TypeScript, single-page app, Firebase JS SDK (AI Logic, App Check), deployed to Firebase Hosting. Desktop Chrome is the target browser, because on-device Gemini Nano runs only there.

## Users

The primary user is a web developer adding Firebase AI Logic to an app. They are deciding whether to trust on-device Gemini Nano (`PREFER_ON_DEVICE`) for one specific prompt, or to send it to the cloud model. They arrive with a prompt they have already written and a handful of real inputs with known right answers. They are sceptical and want evidence, not marketing.

Hackathon judges are Firebase and Chrome developers. They get the same experience as the primary user. Most will spend only a few minutes, and many may not have a Nano-capable PC.

## Product Purpose

NanoFit measures whether Gemini Nano is good enough for *your* prompt. It runs the same test cases on Nano (on-device) and on cloud Gemini through Firebase AI Logic, then grades both and gives a verdict: the `InferenceMode` to use and why. It also suggests a prompt fix and gives ready-to-paste code.

Success means the developer leaves with a decision they can defend, backed by numbers from their own cases.

## Positioning

Google advises evaluating prompts on each Nano version, but there is no web tool for it. Firebase's docs describe the four inference modes but give no way to choose between them. NanoFit is the measuring instrument for that choice. It runs both sides through the real Firebase AI Logic SDK on the user's own machine, warms Nano up before timing it (otherwise cold start makes Nano look much worse), and ends in a concrete mode recommendation, not a chart.

## Operating Context

The user works at a desktop in Chrome, often with their own code editor open alongside, switching between NanoFit and their app. A run takes about 10–30 seconds once Nano is warm, plus a one-time warm-up of up to about a minute. The output is copied into their codebase as a `getGenerativeModel(...)` snippet.

The app opens on a finished sample run (replay mode, recorded results, clearly labelled), so a first-time visitor sees a verdict at once. They can then run it live or edit it for their own prompt.

## Capabilities and Constraints

- **Test suites:** text test cases only, 1–10 per suite, each with an expected answer. A JSON schema is optional.
- **Nano:** single-turn calls only, 9,216 tokens at most. Nano needs desktop Chrome with the on-device model available. The model must be downloaded and warmed up after a user click.
- **Cloud:** `gemini-3.5-flash-lite` on the free tier, which allows about 15 calls a minute and 500 a day across all visitors. Sample suites open in replay mode, which makes zero cloud calls.
- **Grading:** exact match for label answers; one batched LLM-as-judge call otherwise.
- **Verdict:** Nano at 90% or more → `PREFER_ON_DEVICE`. 60–89% → Borderline (try the fix). Below 60% → `PREFER_IN_CLOUD`. With at most 10 cases this is a strong hint, not proof, and the UI says so.
- **Not in scope:** accounts, image inputs, cloud-saved suites, multi-turn chat, CSV upload, a mobile-optimised layout.

## Brand Commitments

The name is **NanoFit**. The voice is candid and evidence-first: it states what was measured, on what, and how sure we can be, and it never overstates a small sample.

## Evidence on Hand

Real measurements from the builder's PC (Chrome 158, GTX 1650, 2026-11-27) on an 8-case support-ticket classifier:
- Warm Nano: about 0.9 s per call, against about 1.35 s for the cloud.
- Accuracy: Nano 6/8, cloud 7/8.
- Cold start: the first call took about 42 s, and skipping the warm-up drops Nano to 4/8.
- One stable disagreement: "card declined … locked me out" is labelled bug by Nano and billing by the cloud.

The sample suites must use real recorded runs only. No invented benchmarks, users or testimonials.

## Product Principles

1. **The verdict is the product.** Every screen moves toward a mode decision the user can defend.
2. **Measure honestly.** Warm up before timing, count timeouts and invalid output as failures, label recorded results as recorded, and show the sample size.
3. **Value before effort.** Show a finished result first, and let editing come second.
4. **Same cases, both sides.** Every comparison is per case, side by side, never an aggregate alone.
5. **Leave with code.** The run ends in something the developer can paste.

## Accessibility & Inclusion

WCAG 2.2 AA: full keyboard operation, visible focus, and contrast that meets AA. Status is never shown by colour alone (pass, fail, timeout and invalid each also get a text label or icon).
