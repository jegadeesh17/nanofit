import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildReport } from '../report/report';
import { listSamples, loadSample } from '../samples';
import { validateSuite } from '../suite/validate';
import { VERDICT_TEXT } from '../ui/VerdictBlock';

// Vitest runs from the project root (scripts/vitest.mjs sets the working directory).
const ROOT = process.cwd();
const read = (rel: string) => readFileSync(path.join(ROOT, rel), 'utf-8');
const README = read('README.md');
const pkg = JSON.parse(read('package.json')) as { scripts: Record<string, string> };

/** The anchor GitHub gives a heading: lower case, punctuation dropped, spaces turned into hyphens. */
const slugOf = (heading: string) =>
  heading
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s_-]/gu, '')
    .replace(/\s/g, '-');

const anchorsOf = (markdown: string) =>
  new Set(
    [...markdown.matchAll(/^#{1,6}\s+(.+)$/gm)].map((m) => slugOf(m[1] ?? '')),
  );

/** Every link and image target in the README, without the surrounding markup. */
const targets = [...README.matchAll(/\]\(([^)\s]+)\)/g)].map((m) => m[1] ?? '');
const relativeTargets = targets.filter((t) => !/^(https?:|mailto:)/.test(t));

describe('README links', () => {
  it('has relative links and image paths', () => {
    expect(relativeTargets.length).toBeGreaterThan(10);
  });

  it.each(relativeTargets.map((t) => [t]))('%s points at a file that exists', (target) => {
    const [file = '', anchor] = (target as string).split('#');
    if (file === '') return;
    expect(existsSync(path.join(ROOT, file)), `${file} exists`).toBe(true);
    if (anchor) {
      expect(anchorsOf(read(file)), `${file} has a heading for #${anchor}`).toContain(anchor);
    }
  });

  it('links only to the public documents and to images in docs/images', () => {
    const publicDocs = new Set(['LICENSE', 'CHANGELOG.md', 'DESIGN.md', 'docs/README.md', 'docs/SPEC.md', 'docs/ARCHITECTURE.md', 'docs/DECISIONS.md', 'docs/DEPLOYMENT.md']);
    for (const target of relativeTargets) {
      const file = (target.split('#')[0] ?? '');
      if (file === '') continue;
      const isImage = /^docs\/images\/[\w.-]+\.png$/.test(file);
      expect(publicDocs.has(file) || isImage, target).toBe(true);
    }
  });

  it('does not mention local AI configuration or working folders', () => {
    for (const name of ['.claude', '.agents', 'superpowers', '.screenshots']) expect(README, name).not.toContain(name);
  });
});

describe('README content', () => {
  it('does not name the temporary lab project or its mode', () => {
    expect(README).not.toMatch(/\blab\b/i);
    expect(README).not.toMatch(/\.env\.lab|:lab\b/);
  });

  it('states the hackathon rules: Apache-2.0, Firebase AI Logic at runtime and App Check', () => {
    expect(README).toMatch(/Apache-2\.0/);
    expect(README).toMatch(/Firebase AI Logic/);
    expect(README).toMatch(/App Check/);
  });

  it('documents the fake and live dev commands, and the test command, that package.json defines', () => {
    for (const script of ['dev', 'dev:fake', 'test', 'test:all']) {
      expect(README, `npm run ${script}`).toContain(script === 'test' ? 'npm test' : `npm run ${script}`);
      expect(pkg.scripts[script], `package.json defines ${script}`).toBeTruthy();
    }
  });

  it('names only npm scripts that package.json defines', () => {
    const named = [...README.matchAll(/npm run ([\w:-]+)/g)].map((m) => m[1] ?? '');
    expect(named.length).toBeGreaterThan(0);
    for (const script of named) expect(pkg.scripts[script], `npm run ${script}`).toBeTruthy();
  });

  it('names only scripts under scripts/ that exist', () => {
    const named = [...README.matchAll(/node (scripts\/[\w.-]+)/g)].map((m) => m[1] ?? '');
    for (const file of named) expect(existsSync(path.join(ROOT, file)), file).toBe(true);
  });

  it('discloses AI assistance once, in the How this was built section', () => {
    const headings = [...README.matchAll(/^## (.+)$/gm)].map((m) => m[1]);
    expect(headings.filter((h) => h === 'How this was built')).toHaveLength(1);
    expect(README.match(/Claude/g)?.length ?? 0).toBeLessThanOrEqual(1);
    expect(README).not.toMatch(/Co-Authored-By|Generated with/i);
  });
});

const LF_README = README.replace(/\r\n/g, '\n');

/** The text of a "## <heading>" section, up to the next "## " heading. */
function sectionOf(heading: string): string {
  const start = LF_README.indexOf(`\n## ${heading}\n`);
  expect(start, `README has a "${heading}" section`).toBeGreaterThanOrEqual(0);
  const rest = LF_README.slice(start + 1);
  const next = rest.indexOf('\n## ', 3);
  return next === -1 ? rest : rest.slice(0, next);
}

const cellsOf = (line: string) => line.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim());

/** The rows of the first table in a section as trimmed cell arrays: the header first, then the body (divider skipped). */
function tableUnder(heading: string): { header: string[]; body: string[][] } {
  const lines = sectionOf(heading).split('\n').filter((l) => l.trim().startsWith('|'));
  return { header: cellsOf(lines[0] ?? ''), body: lines.slice(2).map(cellsOf) };
}

const code = (id: string) => `\`${id}\``;

/** What the bundled recording of a sample shows, computed the way the results screen does. */
function recordedReport(id: string) {
  const rec = loadSample(id);
  const valid = validateSuite(rec.suite);
  if (!valid.ok) throw new Error(`invalid sample ${id}`);
  return buildReport({ suite: valid.suite, outputs: rec.outputs, grades: rec.grades });
}

describe('README fit map (AC-89)', () => {
  const heading = 'Where Gemini Nano is good enough';
  const { header, body } = tableUnder(heading);

  it('AC-89: the header names the five columns', () => {
    expect(header).toEqual(['Sample', 'Task type', 'Nano score', 'Cloud score', 'Verdict']);
  });

  it('AC-89: has exactly one row per bundled sample, in catalog order', () => {
    expect(body.map((r) => r[0])).toEqual(listSamples().map((s) => code(s.id)));
  });

  it('AC-89: every row equals its sample recording: task type, scores and verdict label', () => {
    expect(body).toHaveLength(listSamples().length);
    for (const s of listSamples()) {
      const report = recordedReport(s.id);
      const row = body.find((r) => r[0] === code(s.id));
      expect(row, s.id).toEqual([code(s.id), s.taskType, `${report.nano?.score}%`, `${report.cloud?.score}%`, VERDICT_TEXT[report.verdict.kind]]);
    }
  });

  it('AC-89: states that each row is 4 to 8 cases on one PC and is a hint, not a benchmark', () => {
    expect(sectionOf(heading)).toContain("Each row is 4 to 8 cases on one PC with Chrome's built-in Gemini Nano, so it is a hint, not a benchmark.");
  });

  it('AC-89: the claimed 4 to 8 cases holds for every recording', () => {
    for (const s of listSamples()) {
      const n = loadSample(s.id).suite.cases.length;
      expect(n, s.id).toBeGreaterThanOrEqual(4);
      expect(n, s.id).toBeLessThanOrEqual(8);
    }
  });

  it('AC-89: a missing section or a drifted row would be caught (parser rejects an unknown heading)', () => {
    expect(() => sectionOf('A heading the README does not have')).toThrow();
  });
});

describe('README bundled samples', () => {
  it('lists every bundled sample once, in catalog order, with the date it was recorded', () => {
    expect(tableUnder('Bundled samples').body).toEqual(listSamples().map((s) => [code(s.id), loadSample(s.id).recordedOn?.date ?? '']));
  });

  it('says ten samples', () => {
    expect(listSamples()).toHaveLength(10);
    expect(README).toMatch(/Ten sample suites are recorded from real runs/);
  });
});

describe('LICENSE', () => {
  it('is the Apache License, Version 2.0 full text', () => {
    const license = read('LICENSE');
    expect(license.split('\n')[0]?.trim()).toBe('Apache License');
    expect(license).toContain('Version 2.0, January 2004');
    expect(license).toContain('TERMS AND CONDITIONS FOR USE, REPRODUCTION, AND DISTRIBUTION');
  });

  it('names the same copyright holder as the README', () => {
    expect(read('LICENSE')).toMatch(/Copyright 2026 jegadeesh17/);
    expect(README).toMatch(/Copyright 2026 jegadeesh17/);
  });
});
