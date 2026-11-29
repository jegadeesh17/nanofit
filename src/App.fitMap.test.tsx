import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import { fitMapRows } from './samples/fitMap';
import { loadSample, provenanceLabel } from './samples';
import { renderApp } from './test/harness';

beforeEach(() => {
  localStorage.clear();
  window.history.replaceState(null, '', '/');
});

const heading = () => screen.findByRole('heading', { level: 1, name: 'Where Gemini Nano is good enough' });

describe('the fit map in the app (AC-96 to AC-106)', () => {
  it('AC-96: the welcome screen keeps its two buttons and adds the "Compare all 10 samples" link, which opens the fit map', async () => {
    const user = userEvent.setup();
    renderApp();
    const buttons = (await screen.findAllByRole('button')).map((b) => b.textContent);
    expect(buttons).toEqual(expect.arrayContaining(['See an example result', 'Test my own prompt']));
    expect(screen.getByRole('button', { name: 'See an example result' }).compareDocumentPosition(screen.getByRole('button', { name: 'Test my own prompt' }))).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING,
    );
    await user.click(screen.getByRole('link', { name: 'Compare all 10 samples' }));
    await heading();
  });

  it('AC-96: the Set up step shows "Compare all samples" above the sample list, and it opens the fit map', async () => {
    const user = userEvent.setup();
    renderApp({ step: 'setup' });
    const link = await screen.findByRole('link', { name: 'Compare all samples' });
    const list = screen.getByRole('group', { name: 'Start from a sample' });
    expect(link.compareDocumentPosition(list)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    await user.click(link);
    await heading();
  });

  it('AC-97, AC-98: shows the title, the caveat, ten rows and no step bar or Next button', async () => {
    renderApp({ step: 'fitmap' });
    await heading();
    expect(screen.getByText('Covers 10 tasks with 4 to 8 cases each, recorded on one PC. A hint, not a benchmark.')).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: /^Open result: / })).toHaveLength(fitMapRows().length);
    expect(screen.queryByRole('navigation', { name: 'Steps' })).toBeNull();
    expect(screen.queryByRole('button', { name: /^Next/ })).toBeNull();
    expect(document.title).toBe('Fit map · NanoFit');
  });

  it('AC-103: Back returns to the welcome screen when the fit map was opened from there', async () => {
    const user = userEvent.setup();
    renderApp();
    await user.click(await screen.findByRole('link', { name: 'Compare all 10 samples' }));
    await heading();
    await user.click(screen.getByRole('button', { name: 'Back' }));
    expect(await screen.findByRole('button', { name: 'See an example result' })).toBeInTheDocument();
  });

  it('AC-103: Back returns to Set up, with its sample list as it was, when the fit map was opened from there', async () => {
    const user = userEvent.setup();
    renderApp({ step: 'setup' });
    const radios = await screen.findAllByRole('radio');
    const other = radios.find((r) => r.getAttribute('value') === 'polite-rewrite');
    if (!other) throw new Error('no polite-rewrite row');
    await user.click(other);
    await user.click(screen.getByRole('link', { name: 'Compare all samples' }));
    await heading();
    await user.click(screen.getByRole('button', { name: 'Back' }));
    expect(await screen.findByRole('group', { name: 'Start from a sample' })).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: 'Polite rewrite' })).toBeChecked();
  });

  it('AC-103: with no origin (an address or a reload) Back goes to the welcome screen', async () => {
    const user = userEvent.setup();
    renderApp({ step: 'fitmap' });
    await heading();
    await user.click(screen.getByRole('button', { name: 'Back' }));
    expect(await screen.findByRole('button', { name: 'Test my own prompt' })).toBeInTheDocument();
  });

  it('AC-102: "Open result" shows that sample on Results in replay with its recording label', async () => {
    const user = userEvent.setup();
    renderApp({ step: 'fitmap' });
    await heading();
    const target = fitMapRows()[4];
    if (!target) throw new Error('no row');
    await user.click(screen.getByRole('button', { name: `Open result: ${target.name}` }));
    expect(await screen.findByRole('heading', { level: 1, name: 'How Nano did' })).toBeInTheDocument();
    expect(screen.getByText(provenanceLabel(loadSample(target.id)))).toBeInTheDocument();
    expect(document.querySelector('[data-verdict]')).toHaveAttribute('data-verdict', target.verdict);
    expect(screen.queryByRole('button', { name: 'Run live' })).toBeNull();
    // The fit map is not a step, so opening a result from it leaves Results as the only reached step.
    const bar = within(screen.getByRole('navigation', { name: 'Steps' }));
    expect(bar.getByRole('button', { name: /^Results/ })).toHaveAttribute('aria-current', 'step');
  });

  it.each(['mixed', 'nano-unavailable'])('AC-104: opening, reading, Back and Open result make no model call (%s)', async (scenario) => {
    const user = userEvent.setup();
    const { client } = renderApp({ scenario });
    await user.click(await screen.findByRole('link', { name: 'Compare all 10 samples' }));
    await heading();
    expect(client.counts()).toEqual({ nano: 0, cloud: 0 });
    await user.click(screen.getByRole('button', { name: 'Back' }));
    await screen.findByRole('button', { name: 'See an example result' });
    expect(client.counts()).toEqual({ nano: 0, cloud: 0 });
    await user.click(screen.getByRole('link', { name: 'Compare all 10 samples' }));
    await heading();
    const target = fitMapRows()[0];
    if (!target) throw new Error('no row');
    await user.click(screen.getByRole('button', { name: `Open result: ${target.name}` }));
    await screen.findByRole('heading', { level: 1, name: 'How Nano did' });
    expect(client.counts()).toEqual({ nano: 0, cloud: 0 });
    expect(client.hybridCalls()).toBe(0);
  });
});
