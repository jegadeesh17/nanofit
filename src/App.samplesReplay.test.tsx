import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { listSamples, loadSample, provenanceLabel } from './samples';
import { renderApp } from './test/harness';

beforeEach(() => localStorage.clear());
afterEach(() => vi.useRealTimers());

const stepBar = () => within(screen.getByRole('navigation', { name: 'Steps' }));

/** Passed cases on one side of a recording, counted from its stored grades. */
const passedOf = (grades: { result: string }[]) => grades.filter((g) => g.result === 'pass').length;

describe('every bundled sample replays as a finished recording (AC-85)', () => {
  it.each(listSamples().map((s) => [s.id]))('AC-85: %s shows its recording with zero model calls', async (id) => {
    const { client } = renderApp({ sample: id, step: 'results' });
    const rec = loadSample(id);
    const cases = rec.suite.cases.length;

    // AC-41, AC-85: the recording label and the verdict are shown at once.
    expect(await screen.findByText(provenanceLabel(rec))).toBeInTheDocument();
    expect(document.querySelector('[data-verdict]')).toHaveAttribute('data-verdict', rec.verdict);

    // AC-85, AC-86: both scores are the stored pass counts over the case count.
    expect(screen.getByLabelText('ON-DEVICE gauge')).toHaveTextContent(`${passedOf(rec.grades.nano)} of ${cases} passed`);
    expect(screen.getByLabelText('CLOUD gauge')).toHaveTextContent(`${passedOf(rec.grades.cloud)} of ${cases} passed`);

    // AC-85: every recorded case is listed.
    expect(document.querySelectorAll('li[data-case]')).toHaveLength(cases);

    // AC-42, AC-85: showing the recording makes no model call.
    expect(client.counts()).toEqual({ nano: 0, cloud: 0 });
    expect(client.hybridCalls()).toBe(0);
  });
});

describe('choosing a sample from the chooser (AC-40, AC-42)', () => {
  it('AC-40: after a sample is chosen, its recorded results are reachable without clicking Run', async () => {
    const user = userEvent.setup();
    renderApp({ step: 'setup' });
    const row = (await screen.findAllByRole('radio')).find((r) => r.getAttribute('value') === 'support-triage');
    if (!row) throw new Error('no chooser row for support-triage');
    await user.click(row);

    // Today the Results step stays locked in replay mode: the only route to the recording is a deep link.
    const results = stepBar().getByRole('button', { name: /^Results/ });
    expect(results).toBeEnabled();
    await user.click(results);
    expect(await screen.findByText(provenanceLabel(loadSample('support-triage')))).toBeInTheDocument();
  });

  it('AC-40, AC-43: on Run, the chosen sample still offers Run live and Next: Results opens the recording with zero calls', async () => {
    const user = userEvent.setup();
    const { client } = renderApp({ step: 'setup' });
    const row = (await screen.findAllByRole('radio')).find((r) => r.getAttribute('value') === 'support-triage');
    if (!row) throw new Error('no chooser row for support-triage');
    await user.click(row);
    await user.click(await screen.findByRole('button', { name: 'Next: Run' }));

    expect(await screen.findByRole('button', { name: 'Run live' })).toBeEnabled();
    await user.click(screen.getByRole('button', { name: /^Next: Results/ }));
    expect(await screen.findByText(provenanceLabel(loadSample('support-triage')))).toBeInTheDocument();
    expect(client.counts()).toEqual({ nano: 0, cloud: 0 });
    expect(client.hybridCalls()).toBe(0);
  });

  it('AC-40: editing the suite after choosing a sample locks Results again', async () => {
    const user = userEvent.setup();
    renderApp({ step: 'setup' });
    await user.click(await screen.findByRole('button', { name: 'New suite…' }));
    await user.keyboard('{Escape}');
    expect(stepBar().getByRole('button', { name: /^Results/ })).toBeDisabled();
  });
});

describe('an unknown sample id from the address bar (invalid input)', () => {
  it('AC-85: falls back to the default recording with zero model calls, and the recorded verdict shows', async () => {
    const { client } = renderApp({ sample: 'no-such-sample', step: 'results' });
    expect(await screen.findByText(provenanceLabel(loadSample('support-triage')))).toBeInTheDocument();
    expect(document.querySelector('[data-verdict]')).toHaveAttribute('data-verdict', 'BORDERLINE');
    expect(client.counts()).toEqual({ nano: 0, cloud: 0 });
  });
});
