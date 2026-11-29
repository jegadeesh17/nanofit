---
name: NanoFit
description: A fitness audit for one prompt. Two segmented gauges, on-device and cloud, over the same cases, ending in a mode verdict you can defend.
colors:
  ground: "#ffffff"
  ink: "#1d1f23"
  ink-soft: "#4b515c"
  ink-faint: "#646b77"
  rule: "#e3e5e8"
  control: "#767c87"
  wash: "#f4f5f7"
  focus: "#1b4fd8"
  on-ink: "#ffffff"
  on-ink-soft: "#c5cad3"
  on-ink-rule: "#3a3e46"
  band-pass: "#18a058"
  band-borderline: "#e8a317"
  band-fail: "#d9433a"
typography:
  display:
    fontFamily: "'JetBrains Mono', ui-monospace, 'Cascadia Mono', 'SFMono-Regular', Consolas, monospace"
    fontSize: "clamp(1.9375rem, 5.2vw, 3.0625rem)"
    fontWeight: 600
    lineHeight: 1.12
    letterSpacing: "-0.03em"
  headline:
    fontFamily: "'Onest', ui-sans-serif, system-ui, 'Segoe UI', 'Helvetica Neue', sans-serif"
    fontSize: "1.5625rem"
    fontWeight: 600
    lineHeight: 1.3
  body:
    fontFamily: "'Onest', ui-sans-serif, system-ui, 'Segoe UI', 'Helvetica Neue', sans-serif"
    fontSize: "1rem"
    fontWeight: 400
    lineHeight: 1.5
  label:
    fontFamily: "'Onest', ui-sans-serif, system-ui, 'Segoe UI', 'Helvetica Neue', sans-serif"
    fontSize: "0.8125rem"
    fontWeight: 600
    letterSpacing: "0.08em"
  data:
    fontFamily: "'JetBrains Mono', ui-monospace, 'Cascadia Mono', 'SFMono-Regular', Consolas, monospace"
    fontSize: "2.4375rem"
    fontWeight: 600
    letterSpacing: "-0.03em"
rounded:
  sm: "4px"
  md: "8px"
  lg: "14px"
spacing:
  s-1: "4px"
  s-2: "8px"
  s-3: "12px"
  s-4: "16px"
  s-6: "24px"
  s-8: "32px"
  s-12: "48px"
  s-16: "64px"
  s-24: "96px"
components:
  button-primary:
    backgroundColor: "{colors.ink}"
    textColor: "{colors.ground}"
    rounded: "{rounded.md}"
    padding: "0 24px"
    height: "44px"
  button-primary-hover:
    backgroundColor: "{colors.ink-soft}"
  button-secondary:
    backgroundColor: "{colors.ground}"
    textColor: "{colors.ink}"
    rounded: "{rounded.md}"
    padding: "0 24px"
    height: "44px"
  button-secondary-hover:
    backgroundColor: "{colors.wash}"
  input:
    backgroundColor: "{colors.ground}"
    textColor: "{colors.ink}"
    rounded: "{rounded.md}"
    padding: "8px 12px"
    height: "44px"
  code-block:
    backgroundColor: "{colors.wash}"
    textColor: "{colors.ink}"
    rounded: "{rounded.sm}"
    padding: "24px"
---

# Design System: NanoFit

## Overview

**Creative north star: "The audit report."** NanoFit reads like a fitness audit for a single prompt, one page of the report per step, not a console. The page is a white report ground. Sections are divided by hairline rules and space, never by shadowed cards. The audience is a sceptical web developer at a desktop, in Chrome, with their editor open beside the page; they want evidence they can defend, so the design shows its working: the sample size, the warm-up, the grading method and the provenance of every number are one click behind a Details toggle on the screen that shows the verdict.

The app is a sequence of separate screens, one job each: Welcome, then 1 Set up, 2 Run, 3 Results, 4 Fix, 5 Use it. Back and Next move between them, and a step bar under the top bar does too (finished and visited steps open, steps not reached yet are disabled). Plain words come first on every screen; model ids, latency medians and the grading method sit behind closed-by-default Details toggles and are set in mono.

It refuses the category default of a dark multi-panel console and the KPI-tile dashboard. Mode: operate (scanability, density and consistency outrank expression; the brand lives in the gauges, the verdict and the type).

## Colors

One white ground, one ink, one cool-tinted neutral ramp, and three score bands. There is no brand accent colour: the ink-filled primary button and the ink verdict panel are the accent.

### Ink and ground
- **Report ground** (`#ffffff`): the page and every surface except the verdict panel. Inputs and buttons sit on it too.
- **Ink** (`#1d1f23`): all primary text, the primary button fill and the verdict panel. 16.5:1 on the ground.
- **Ink soft** (`#4b515c`, 8.0:1) for secondary text; **ink faint** (`#646b77`, 5.4:1) for tertiary text, placeholders and disabled labels. Both are tinted toward the ink's cool hue, never plain grey.
- **Rule** (`#e3e5e8`): hairlines and empty gauge tracks. **Control** (`#767c87`, 4:1): borders of buttons, selects and fields, so control edges meet 3:1. **Wash** (`#f4f5f7`): code blocks, answer panes, the sample chooser and row hover.
- **On ink** (`#ffffff`) and **on-ink soft** (`#c5cad3`, 10:1 on ink): text on the verdict panel; secondary text there is a tint of the ink hue, not grey. **On-ink rule** (`#3a3e46`) draws disabled borders on the panel.
- **Focus** (`#1b4fd8`, 6.7:1): the focus ring only, 2 px with a 2 px offset. On the ink panel the ring turns white, because the blue does not reach 3:1 there.

### Score bands
- **Pass** (`#18a058`), **borderline** (`#e8a317`), **fail** (`#d9433a`). Used only on gauge segments, case marks and score band marks. Never on text, buttons or backgrounds.
- **The Shape-And-Word Rule.** A band colour never appears alone. Pass is a circle, borderline a square, fail a triangle, and each sits next to a text label ("Pass", "Borderline", "Fail", "Timed out", "Invalid output", "Not graded", "Offline", "Limit reached", "Not available"). A gauge for a model that ran only some of the cases is not a score band, so it has its own neutral mark: a hollow diamond (no fill) beside the word "Partial". Marks carry a 1.5 px ink outline so the shape edge meets 3:1 even where the fill (amber) does not.
- **The Engine-By-Position Rule.** On-device is always the left gauge and cloud always the right. Engine identity is never carried by a band colour.

## Typography

**Sans: Onest** (variable, 400 to 600 used), a clear, slightly warm grotesque with distinct letterforms, chosen as the workhorse face because it reads well at 14 px in dense rows and holds its shape at 44 px in the hero. **Mono: JetBrains Mono** (variable), the face developers already read their code in, for data and code only. Both are self-hosted as Latin subsets in `public/fonts/` (SIL Open Font License) with `font-display: swap`, and fall back to the system UI and monospace stacks. Two families, three weights (400, 500 for small controls, 600 for emphasis).

**Character:** a report set in a confident, tightly tracked sans, so the hero and verdict feel authored, with mono kept for what is data or code: scores, latencies, counts, the `InferenceMode` verdict, model names, answers and the snippet.

### Hierarchy
- **Verdict** (mono, 600, clamp 31 to 49 px, tracking -0.03em, line height 1.12): `PREFER_IN_CLOUD` and its kin. The largest text on the page.
- **Hero** (sans, 600, clamp 32 to 44 px, tracking -0.03em, line height 1.12): "Is Gemini Nano good enough for your prompt?"
- **Data** (mono, 600, 39 px): the gauge score numeral.
- **Section** (sans, 600, 25 px, tracking -0.02em): suite name and section titles.
- **Lead** (sans, 400, 18 px, line height 1.5): the line under the hero.
- **Body** (sans, 400, 16 px, line height 1.55): prose, capped at 68 characters.
- **Hint and small** (sans, 14 and 13 px): stage hints, meta lines, field help.
- **Label** (sans, 600, 13 px, +0.08em, caps): the two gauge names only.
- Scale ratio 1.25 (13, 14, 16, 18, 20, 25, 31, 39, 49 px). Figures use tabular numerals and a non-breaking space before units.

### Named rules
- **The Mono-Means-Data Rule.** Mono is never used to look technical. If it is not a number, a mode name, a model name, an answer or code, it is sans.

## Layout

A single 72 rem column with 32 px side padding, left-aligned text, and a 4 px spacing base (4, 8, 12, 16, 24, 32, 48, 64, 96). Sections divide by hairlines and 48 to 64 px of space.

Each screen is its own composition with at most one primary action and about three groups of information: a small kicker ("Step 3 of 5"), the screen's h1, one plain sentence, the content, and a Back and Next row at the bottom (Back quiet on the left, the way forward on the right).

- **Welcome:** the question as the h1, the one-sentence answer, the three-step strip as compact rows (drawing beside name and note), then two choices at the standard 48 px button size, on the same three columns as the steps ("See an example result" under step 1: primary, straight to Results with the recorded replay; "Test my own prompt" under step 2: secondary, to Set up), each with its helper line 12 px below. No step bar. The whole screen, footer included, fits one window without scrolling from 1366 by 625 px up: the headline, lead and spacing scale with the window height, and phones may scroll.
- **Set up:** the sample chooser, the prompt and the cases in plain words, "Edit suite" for the full editor drawer. Next: Run.
- **Run:** the live status line, the two gauges filling, the untimed Nano warm-up, a per-case ticker. "Run live" is primary until a run is done; Next: Results opens when it finishes.
- **Results:** the two gauges and the verdict panel as the focal moment, then "Cases Nano got wrong". Passed cases, latency details and "How this was measured" are Details toggles. Next: Fix.
- **Fix:** the suggested prompt, Re-run on Nano and the before and after score. Skipping is allowed. Next: Use it.
- **Use it:** the recommended mode in large type, the code snippet with Copy code, and Start over (back to Welcome).

A screen with nothing to show says what is missing and offers the way to get it (for example "Go to Run").

Below 64 rem the screen compositions stack; below 40 rem the gauges stack and the step bar keeps only the current step's name. The product targets desktop Chrome and stays readable at 390 px with no horizontal scroll, but is not mobile-optimised.

## Elevation & Depth

Flat, with two exceptions that genuinely sit above the report. The **verdict panel** is an ink surface with a soft three-layer shadow (`--shadow-raised`), because the verdict is the product. The **editor drawer** casts a soft shadow to the right (`--shadow-drawer`) over a 40% ink scrim. Everything else is separated by hairlines.

- **The No-Cards Rule.** No card chrome, no nested containers, no shadows outside the two above. Answer panes, the sample chooser and code blocks use a flat wash fill.

## Shapes

Radius is 4 px (`sm`: answer panes, notices), 8 px (`md`: buttons, selects, fields, code blocks, the status chip) or 14 px (`lg`: the verdict panel only). Gauges are thick-stroke rings (14 px stroke, 168 px) cut into one arc per case with a 6 degree gap.

## Motion

- 150 ms for hover and state feedback, ease-out. 240 ms for one gauge segment filling; when a gauge first appears its segments fill one after another (90 ms apart) in an intro sweep that lasts about two seconds, after which live results land at once.
- 440 ms for a screen change: the new screen slides in from the side the visitor is heading (from the left when going back) while its heading, content and Back and Next row rise one after another. 360 ms for the step bar: the current badge fills and the connector to it draws left to right.
- 560 ms fade and 12 px rise for the verdict when it first appears.
- The grading sweep is a thin arc circling the gauges while grading runs, the only looping motion, and it stops when grading ends.
- Only transform and opacity (and the stroke offset of a gauge arc) animate. With `prefers-reduced-motion`, every transition and animation collapses to an instant change and screens appear without sliding.

## Components

### Buttons
- **Primary** ("See an example result", "Run live", "Re-run on Nano", "Keep new prompt", the Next button when it is the main action): ink fill, white text, 48 px high, 8 px radius. Hover lightens to ink-soft, active to ink-faint and nudges down 1 px. Disabled is a wash fill with faint text and a rule border; the reason is always written next to it.
- **Secondary** ("Test my own prompt", "Edit suite", "Add case", "Copy code", Next buttons while another action is primary, the sample chooser): ground fill, 1 px control border. Hover fills wash and darkens the border to ink. Next buttons end with a drawn arrow pointing forward; Back is a quiet text button with an arrow pointing back.
- **On the verdict panel** "Suggest a fix" is an outlined button in white; on a borderline verdict it is the one filled (white) button, because the fix is the next step.
- All controls show a 2 px focus-blue ring on keyboard focus (white on the ink panel).

### Step bar
A sticky 48 px bar under the top bar, shown on the five numbered screens: an ordered list of five buttons (Set up, Run, Results, Fix, Use it), each with a 24 px numbered circle. The current step is an ink-filled circle with `aria-current="step"` and bold text, finished steps show a check and are announced as done, visited steps stay open, and steps not reached yet are disabled. Connectors between the steps fill with ink as the visitor advances. During a live run the work itself reaches steps: a finished run opens Results, and any fix opens Fix and Use it.

### Hero
On the Welcome screen: the question as the h1, one sentence saying what NanoFit does, and a three-step strip joined by a thin rail of circles. The two choices sit below it.

### Status chip (Gemini Nano)
Name plus a bordered state: Ready (circle), Needs download (dashed circle and an ink "Download model" button), Downloading (half circle, percentage and a progress bar), Warming up and not timed (half circle), Not available (hollow triangle, with the reason and a "How to enable Nano" link underneath).

### Gauge (signature component)
A 168 px ring with one arc per case, filled one segment at a time as results land: pass green, fail red, answered (not yet graded) ink, running a dashed faint arc, queued and not-run an empty track. A 10 px shape sits inside the ring at each finished segment. The score numeral sits in the centre. Beside the ring, left aligned: the engine name, the band mark, "6 of 8 passed", the median latency and how many answers it covers. The centre can instead say "Warming up Nano, not timed", or "Not available".

A case counts as run when the model's call was made and returned or settled. Cells marked "Limit reached", "Offline" or "Not available" were not run. Once a side is final, its gauge takes one of three forms by how many of its N cases ran:

- **Ran all N:** the band form above. The numeral is a percentage, with the band mark (circle, square or triangle plus its word) and "6 of 8 passed" beside the ring.
- **Partial (ran X of N, 0 < X < N):** the numeral is still passed cases divided by N, so a model that ran 2 of 10 and passed none reads "0%". The side column shows no band mark and no "Pass", "Borderline" or "Fail" word. It shows the hollow diamond with "Partial", then "ran X of N" (only the two numbers in mono), then the usual "P of T passed" line. The accessible label reads "score S percent, partial, ran X of N cases, P of T cases passed." The ring keeps its per-case colours: green and red arcs, and the shape inside each finished segment, are marks for single cases, not the score band, so a Partial gauge still shows which cases passed and failed. Cases that were not run stay an empty track with no inner shape.
- **Ran 0 of N:** "ran 0 of N" says nothing useful, so there is no "Partial" and no band. The ring is all empty tracks, the centre shows a faint en dash numeral ("–") with the cell word under it in small ink-soft type, and the side column shows no mark, score line or tally. The word is the one on the most cells, for example "Offline" or "Limit reached". A tie goes to the first of "Not available", "Limit reached", "Offline", so the label never depends on case order. The accessible label is the engine name and the word.

The tally line sits under a gauge that has no score yet and has at least one settled case. While that side runs it reads "1 pass · 2 fail so far", counting every case that did not pass as a fail. Once the side is done it drops "so far": real fails (including timed out, invalid output and errors) say "fail", and cases that were not run or not graded use the word on their cells, never "fail" ("0 pass · 8 offline", "1 pass · 2 fail · 1 limit reached"). Only the counts are set in mono; the words stay in sans.

### Audit rows
A heading-level toggle button per case: case number, one-line truncated input, an On-device mark and a Cloud mark (shape and word each), and a chevron. Expanded: the full input and expected answer, then the on-device and cloud answers side by side on wash panes with their marks. Rows are separated by hairlines.

### Verdict panel
An ink panel with the mode in white display mono, a one-line reason that cites both scores, the small-sample caveat, and "Suggest a fix" with its disabled reason when it is unavailable. Before there is a verdict it is a flat wash panel that says "No verdict yet" with what will happen next.

### Fields and drawer
Fields have visible labels above them, plain-language help, an example placeholder, a 1 px control border, a 44 px minimum height, and validate on blur. An invalid field gets a 2 px ink border and a written message, never colour alone. The suite editor is a full-height left drawer with a scrim, focus held inside, Escape to close, and a footer that lists every reason Run is disabled. It opens with a "Start from a sample" chooser (one button per sample; a synthetic one is tagged) that asks before replacing edits, then the prompt, the optional schema and the cases. "Expected answer" explains itself: a single short word is compared exactly, anything longer is judged by a cloud model for the same meaning.

### Code block
Wash fill, mono 14 px, scrolls horizontally rather than wrapping. "Copy code" confirms with the word "Copied".

## Do's and Don'ts

### Do
- Pair every score band colour with its shape and a text label.
- Keep on-device left and cloud right in every layout.
- State the sample size, warm-up, timeouts and grading method in plain words, one Details toggle away on the Results screen.
- Label recorded data with its Chrome version and date, and label synthetic data as synthetic wherever it appears.
- Name the reason next to any disabled control, and give every screen one job, a plain sentence and a clear way forward and back.

### Don't
- Don't wrap sections in shadowed cards or nest containers; elevation is for the verdict panel and the drawer only.
- Don't use band colours on text, buttons or backgrounds, or to tell the engines apart.
- Don't add gradients, glass, glow or decorative loops.
- Don't use all-caps beyond the two gauge names and the verdict mode.
- Don't invent metrics, users or benchmarks; sample suites are recordings or are marked synthetic.
