import { readFileSync } from 'node:fs';
import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { Grade } from '../grade/types';
import type { CaseOutput } from '../models/types';
import { buildReport } from '../report/report';
import { cellMark, type MarkKind } from '../run/view';
import { validateSuite } from '../suite/validate';
import { Gauge } from './Gauge';

const ok = (): CaseOutput => ({ status: 'ok', text: 'x', parsed: undefined, latencyMs: 900, source: 'in_cloud' });
const bad = (status: CaseOutput['status']): CaseOutput => ({ status, text: null, parsed: undefined, latencyMs: null, source: null });
const many = <T,>(n: number, make: () => T): T[] => Array.from({ length: n }, make);
const pass = (): Grade => ({ result: 'pass' });
const fail = (): Grade => ({ result: 'fail' });

/** Builds the report for a cloud side and draws the cloud gauge from the same outputs, as the results screen does. */
function renderCloud(cloud: CaseOutput[], grades: Grade[]) {
  const r = validateSuite({
    id: 's',
    name: 's',
    prompt: 'p',
    schemaText: '',
    cases: cloud.map((_, i) => ({ id: `c${i}`, input: `in${i}`, expected: 'a' })),
  });
  if (!r.ok) throw new Error('bad fixture');
  const nano = cloud.map(ok);
  const report = buildReport({
    suite: r.suite,
    outputs: { nano, cloud },
    grades: { nano: nano.map(pass), cloud: grades },
  });
  const marks = cloud.map((output, i) => cellMark({ status: 'final', output }, grades[i], null, i));
  render(<Gauge side="cloud" title="CLOUD" engine="Gemini" marks={marks} caseCount={cloud.length} summary={report.cloud} />);
  return { report, gauge: screen.getByLabelText('CLOUD gauge') };
}

describe('the gauge and the verdict agree on how many cases ran (AC-66)', () => {
  it('cloud 8 ok + 1 timeout + 1 limit reached: both say ran 9 of 10', () => {
    const { report, gauge } = renderCloud([...many(8, ok), bad('timeout'), bad('quota')], [...many(8, pass), fail(), fail()]);
    expect(within(gauge).getByText('Partial')).toBeInTheDocument();
    expect(gauge).toHaveTextContent(/ran\s9 of 10/);
    expect(report.verdict.reason).toContain('ran 9 of 10 cases');
  });

  it('cloud 2 errors + 8 offline: a Partial gauge, ran 2 of 10, numeral 0%, and no "cloud comparison missing"', () => {
    const { report, gauge } = renderCloud([bad('error'), bad('error'), ...many(8, () => bad('offline'))], many(10, fail));
    expect(within(gauge).getByText('Partial')).toBeInTheDocument();
    expect(gauge).toHaveTextContent(/ran\s2 of 10/);
    expect(gauge).toHaveTextContent('0%');
    expect(gauge).not.toHaveTextContent('No cloud result');
    expect(gauge.querySelector('[data-band]')).toBeNull();
    expect(report.verdict.reason).toContain('ran 2 of 10 cases');
    expect(report.verdict.reason).not.toContain('cloud comparison missing');
  });

  it('cloud 9 ok + 1 timeout: a full gauge with a band, and the reason does not say "ran 9 of 10"', () => {
    const { report, gauge } = renderCloud([...many(9, ok), bad('timeout')], [...many(9, pass), fail()]);
    expect(within(gauge).queryByText('Partial')).not.toBeInTheDocument();
    expect(gauge.querySelector('[data-band]')).not.toBeNull();
    expect(gauge).not.toHaveTextContent(/ran\s\d+ of/);
    expect(report.verdict.reason).not.toMatch(/ran \d+ of/);
  });
});

describe('the gauge side column sets only the numbers in mono (DESIGN.md, Mono-Means-Data Rule)', () => {
  const monoText = (gauge: HTMLElement) => Array.from(gauge.querySelectorAll('.num')).map((n) => n.textContent);

  it('a full score: "4 of 8 passed" has two mono numbers and plain words', () => {
    const { gauge } = renderCloud([...many(4, ok), ...many(4, ok)], [...many(4, pass), ...many(4, fail)]);
    expect(gauge).toHaveTextContent('4 of 8 passed');
    expect(monoText(gauge)).toEqual(expect.arrayContaining(['4', '8']));
    expect(monoText(gauge)).not.toContain('4 of 8');
  });

  it('a partial run: "ran 2 of 10" keeps "ran" and "of" out of mono', () => {
    const { gauge } = renderCloud([bad('error'), bad('error'), ...many(8, () => bad('offline'))], many(10, fail));
    expect(gauge).toHaveTextContent(/ran\s2 of 10/);
    expect(monoText(gauge)).toEqual(expect.arrayContaining(['2', '10']));
    expect(monoText(gauge).some((t) => /[a-z]/i.test(t ?? '') && !t?.endsWith('%'))).toBe(false);
  });
});

describe('the tally line under a gauge with no score (AC-64)', () => {
  const drawn = (marks: MarkKind[], pending: boolean) => {
    render(<Gauge side="cloud" title="CLOUD" engine="Gemini" marks={marks} caseCount={marks.length} summary={null} pending={pending} />);
    return screen.getByLabelText('CLOUD gauge');
  };
  const offline = (): MarkKind[] => Array<MarkKind>(8).fill('offline');

  it('while the side is running it reads "so far", with not-run cases counted as fails', () => {
    expect(drawn(['pass', 'fail', 'offline', 'queued'], true)).toHaveTextContent('1 pass · 2 fail so far');
  });

  it('a finished side with every case offline reads "0 pass · 8 offline", not "fail so far"', () => {
    const gauge = drawn(offline(), false);
    expect(gauge).toHaveTextContent('0 pass · 8 offline');
    expect(gauge).not.toHaveTextContent('so far');
    expect(gauge).not.toHaveTextContent(/\d fail/);
  });

  it('a finished side keeps "fail" for real fails and uses the cell word for the rest', () => {
    expect(drawn(['pass', 'fail', 'timeout', 'quota'], false)).toHaveTextContent('1 pass · 2 fail · 1 limit reached');
  });
});

describe('a side that was not run again (unchangedNote)', () => {
  const drawn = (unchangedNote?: string) => {
    render(<Gauge side="cloud" title="CLOUD" engine="Gemini" marks={['pass', 'fail']} caseCount={2} summary={null} unchangedNote={unchangedNote} />);
    return screen.getByLabelText('CLOUD gauge');
  };

  it('shows the note as visible text and marks the gauge data-unchanged when the prop is set', () => {
    const gauge = drawn('Cloud answers unchanged');
    expect(gauge).toHaveAttribute('data-unchanged', 'true');
    expect(within(gauge).getByText('Cloud answers unchanged')).toBeVisible();
    // The note sits outside the dimmed ring, so its contrast is not reduced.
    expect(within(gauge).getByText('Cloud answers unchanged').closest('[data-intro]')).toBeNull();
  });

  it('dims only the drawn dial: the numeral, unit and note are not inside the dimmed element', () => {
    const summary = { score: 88, passed: 7, total: 8, ran: 8, medianLatencyMs: 900, latencyCount: 8 };
    render(<Gauge side="cloud" title="CLOUD" engine="Gemini" marks={many(8, () => 'pass' as MarkKind)} caseCount={8} summary={summary} unchangedNote="Cloud answers unchanged" />);
    const gauge = screen.getByLabelText('CLOUD gauge');
    const dial = gauge.querySelector('svg') as SVGElement;
    const unit = within(gauge).getByText('%');
    expect(dial.contains(unit)).toBe(false);
    expect(dial.contains(within(gauge).getByText('Cloud answers unchanged'))).toBe(false);

    // The stylesheet puts the opacity on the dial (`.ring svg`) and never on the whole ring, which holds the centre text.
    const rule = /\.gauge\[data-unchanged='true'\]([^{]*)\{([^}]*)\}/.exec(readFileSync('src/ui/Gauge.module.css', 'utf-8'));
    expect(rule, 'a rule dims the unchanged gauge').not.toBeNull();
    expect(rule![1]?.trim()).toBe('.ring svg');
    expect(rule![2] ?? '').toMatch(/opacity:\s*0\.\d+/);
  });

  it('shows no note and no data-unchanged attribute without the prop', () => {
    const gauge = drawn();
    expect(gauge).not.toHaveAttribute('data-unchanged');
    expect(gauge).not.toHaveTextContent('Cloud answers unchanged');
  });
});
