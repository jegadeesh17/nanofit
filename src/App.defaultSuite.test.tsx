import { act, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CONFIG } from './config';
import { DEFAULT_SAMPLE_ID, loadSample } from './samples';
import { loadDraft, saveDraft } from './storage';
import { runLiveThenFix } from './test/helpers';
import { renderApp } from './test/harness';
import type { Suite } from './suite/types';

// Several tests here run the suite live before suggesting a fix, which takes longer than the default limit on a slow machine.
vi.setConfig({ testTimeout: 20_000 });

beforeEach(() => localStorage.clear());
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const sample = () => loadSample(DEFAULT_SAMPLE_ID).suite;
const chosenSuite = () => screen.getByRole('radio', { checked: true });
const heading = (name: string) => screen.findByRole('heading', { level: 1, name });

const ownSuite = (): Suite => ({
  id: 'own-1',
  name: 'Refund triage',
  prompt: 'Sort each refund request into one of three labels.',
  schemaText: '',
  cases: [{ id: 'c1', input: 'Where is my money?', expected: 'billing' }],
});

/** A copy of the sample as it is made when a kept fix is saved: new prompt, copy name. */
const keptFixCopy = (): Suite => ({
  ...sample(),
  id: 'kept-1',
  name: `${sample().name} (copy)`,
  prompt: `${sample().prompt}\nAnswer with the label only.`,
  cases: sample().cases.map((c, i) => ({ ...c, id: `k${i}` })),
});

async function openSetup(user: ReturnType<typeof userEvent.setup>) {
  await user.click(await screen.findByRole('button', { name: 'Test my own prompt' }));
  await heading('Choose what to test');
}

describe('the suite on screen at load', () => {
  it('opens a saved suite the user wrote, selected in Set up', async () => {
    saveDraft(ownSuite());
    const user = userEvent.setup();
    renderApp();
    await openSetup(user);

    expect(chosenSuite()).toHaveAccessibleName('Refund triage');
    expect(screen.getByRole('heading', { level: 2, name: 'Refund triage' })).toBeInTheDocument();
    expect(screen.getByText('Sort each refund request into one of three labels.')).toBeInTheDocument();
    expect(screen.getByText('1 case · your suite')).toBeInTheDocument();
  });

  it('opens a copy saved by keeping a prompt fix, not the original sample', async () => {
    saveDraft(keptFixCopy());
    const user = userEvent.setup();
    renderApp();
    await openSetup(user);

    expect(chosenSuite()).toHaveAccessibleName(`${sample().name} (copy)`);
    expect(screen.getByText(/Answer with the label only\./)).toBeInTheDocument();
  });

  it('opens the fix kept in the previous visit after a remount', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const user = userEvent.setup({ advanceTimers: (ms) => vi.advanceTimersByTime(ms) });
    const advance = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));

    const first = renderApp({ scenario: 'fix-improves', step: 'fix' });
    await runLiveThenFix(user, advance);
    await user.click(screen.getByRole('button', { name: 'Suggest a fix' }));
    await advance(5000);
    await user.click(screen.getByRole('button', { name: 'Re-run on Nano' }));
    await advance(30_000);
    await user.click(screen.getByRole('button', { name: 'Keep new prompt' }));
    const kept = loadDraft();
    expect(kept?.name).toBe(`${sample().name} (copy)`);
    first.unmount();

    renderApp({ scenario: 'fix-improves' });
    await openSetup(user);
    expect(chosenSuite()).toHaveAccessibleName(`${sample().name} (copy)`);
    expect(screen.getByRole('heading', { level: 2, name: `${sample().name} (copy)` })).toBeInTheDocument();
  });

  it('keeps the first-time default, the sample, when nothing is saved', async () => {
    const user = userEvent.setup();
    renderApp();
    await openSetup(user);

    expect(chosenSuite()).toHaveAccessibleName(sample().name);
    expect(screen.queryByRole('radio', { name: /\(copy\)/ })).not.toBeInTheDocument();
  });

  it('keeps the sample when the saved suite is blank', async () => {
    saveDraft({ id: 'blank-1', name: 'My suite', prompt: '', schemaText: '', cases: [] });
    const user = userEvent.setup();
    renderApp();
    await openSetup(user);

    expect(chosenSuite()).toHaveAccessibleName(sample().name);
  });

  it('keeps the sample when the saved suite is an unedited copy of a sample', async () => {
    saveDraft({ ...sample(), id: 'copy-1', name: `${sample().name} (copy)`, cases: sample().cases.map((c, i) => ({ ...c, id: `u${i}` })) });
    const user = userEvent.setup();
    renderApp();
    await openSetup(user);

    expect(chosenSuite()).toHaveAccessibleName(sample().name);
    expect(screen.getByRole('radio', { name: `${sample().name} (copy)` })).toBeInTheDocument();
  });

  it('keeps the sample when the saved data is not a suite', async () => {
    localStorage.setItem(CONFIG.draftKey, '{"not":"a suite"}');
    const user = userEvent.setup();
    renderApp();
    await openSetup(user);

    expect(chosenSuite()).toHaveAccessibleName(sample().name);
  });
});

describe('addresses and the example, with a saved suite', () => {
  it('"See an example result" still opens the recorded sample on Results', async () => {
    saveDraft(ownSuite());
    const user = userEvent.setup();
    const { client } = renderApp();
    await user.click(await screen.findByRole('button', { name: 'See an example result' }));

    expect(await heading('How Nano did')).toBeInTheDocument();
    expect(screen.getByText('replay')).toBeInTheDocument();
    expect(document.querySelector('[data-verdict]')).toHaveAttribute('data-verdict', 'BORDERLINE');
    expect(client.counts()).toEqual({ nano: 0, cloud: 0 });
  });

  it('a ?step= link to Results still shows the recorded sample', async () => {
    saveDraft(ownSuite());
    renderApp({ step: 'results' });

    expect(await heading('How Nano did')).toBeInTheDocument();
    expect(document.querySelector('[data-verdict]')).toHaveAttribute('data-verdict', 'BORDERLINE');
  });

  it('a ?step=setup link opens the saved suite', async () => {
    saveDraft(ownSuite());
    renderApp({ step: 'setup' });

    await heading('Choose what to test');
    expect(chosenSuite()).toHaveAccessibleName('Refund triage');
  });

  it('a ?sample= link opens that sample even with a saved suite', async () => {
    saveDraft(ownSuite());
    renderApp({ step: 'setup', sample: DEFAULT_SAMPLE_ID });

    await heading('Choose what to test');
    expect(chosenSuite()).toHaveAccessibleName(sample().name);
  });
});
