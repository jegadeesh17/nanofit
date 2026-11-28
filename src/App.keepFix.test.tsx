import { act, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_SAMPLE_ID, loadSample } from './samples';
import { loadDraft, saveDraft } from './storage';
import { fixReady } from './test/helpers';
import { renderApp } from './test/harness';
import type { Suite } from './suite/types';

beforeEach(() => localStorage.clear());
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const sample = () => loadSample(DEFAULT_SAMPLE_ID).suite;
const KEPT_SAVED = /Kept\. Saved as your copy of “.+”\. The sample stays unchanged\./;
const NOT_SAVED = /Not saved\. Your saved suite and the sample are unchanged\./;

/** A suite the user wrote themselves, so replacing it must be confirmed. */
const ownSuite = (): Suite => ({
  id: 'own-1',
  name: 'Refund triage',
  prompt: 'Sort each refund request into one of three labels.',
  schemaText: '',
  cases: [{ id: 'c1', input: 'Where is my money?', expected: 'billing' }],
});

async function advance(ms: number) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

/** Suggests a fix on the suite on screen and re-runs it until the Keep button appears. */
async function reachKeep(user: ReturnType<typeof userEvent.setup>) {
  await fixReady();
  await user.click(screen.getByRole('button', { name: 'Suggest a fix' }));
  await advance(5000);
  await user.click(screen.getByRole('button', { name: 'Re-run on Nano' }));
  await advance(30_000);
  expect(screen.getByRole('button', { name: 'Keep new prompt' })).toBeEnabled();
}

function setup() {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  return userEvent.setup({ advanceTimers: (ms) => vi.advanceTimersByTime(ms) });
}

/** The suggested prompt as shown in the panel (the first preformatted block). */
const suggestedPrompt = () => document.querySelector('[data-fix] pre')?.textContent ?? '';

describe('keeping a fix on a sample suite', () => {
  it('saves a copy of the sample with the suggested prompt, and it is still there after a reload', async () => {
    const user = setup();
    const { unmount } = renderApp({ scenario: 'fix-improves', step: 'fix' });
    await reachKeep(user);
    const suggested = suggestedPrompt();
    expect(suggested.length).toBeGreaterThan(0);

    await user.click(screen.getByRole('button', { name: 'Keep new prompt' }));
    expect(screen.getByText(KEPT_SAVED)).toBeInTheDocument();
    expect(screen.queryByText(/until you reload/)).not.toBeInTheDocument();

    // Stored at once, before the draft's own delayed save could have run.
    const saved = loadDraft();
    expect(saved).not.toBeNull();
    expect(saved?.prompt).toBe(suggested);
    expect(saved?.name).toBe(`${sample().name} (copy)`);
    expect(saved?.id).not.toBe(sample().id);
    expect(saved?.cases.map((c) => [c.input, c.expected])).toEqual(sample().cases.map((c) => [c.input, c.expected]));

    // A reload: the page is gone, a new one starts from storage alone.
    unmount();
    renderApp({ scenario: 'fix-improves', step: 'setup' });
    expect(await screen.findByRole('option', { name: `${sample().name} (copy)` })).toBeInTheDocument();
    await user.selectOptions(screen.getByLabelText('Suite'), `${sample().name} (copy)`);
    await user.click(screen.getByRole('button', { name: 'Edit suite' }));
    expect((screen.getByLabelText('Prompt') as HTMLTextAreaElement).value).toBe(suggested);
  });

  it('keeps the results consistent: the suite on screen is the copy and its results are not stale', async () => {
    const user = setup();
    renderApp({ scenario: 'fix-improves', step: 'fix' });
    await reachKeep(user);
    await user.click(screen.getByRole('button', { name: 'Keep new prompt' }));
    await user.click(screen.getByRole('button', { name: 'Next: Use it' }));
    expect(screen.getByLabelText('Code snippet')).toBeInTheDocument();
    expect(screen.getByText('PREFER_ON_DEVICE', { selector: 'p' })).toBeInTheDocument();
    expect(screen.queryByText(/changed the suite after the last run/)).not.toBeInTheDocument();
  });

  it('replaces an unedited copy of a sample without asking', async () => {
    const user = setup();
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    saveDraft({ ...sample(), id: 'copy-1', name: `${sample().name} (copy)` });
    renderApp({ scenario: 'fix-improves', step: 'fix' });
    await reachKeep(user);
    await user.click(screen.getByRole('button', { name: 'Keep new prompt' }));
    expect(confirm).not.toHaveBeenCalled();
    expect(screen.getByText(KEPT_SAVED)).toBeInTheDocument();
    expect(loadDraft()?.id).not.toBe('copy-1');
  });

  it('asks before replacing a saved suite, and accepting replaces it', async () => {
    const user = setup();
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
    saveDraft(ownSuite());
    renderApp({ scenario: 'fix-improves', step: 'fix' });
    await reachKeep(user);
    await user.click(screen.getByRole('button', { name: 'Keep new prompt' }));

    expect(confirm).toHaveBeenCalledTimes(1);
    expect(confirm.mock.calls[0]?.[0]).toBe(
      `Save the suggested prompt as your suite? This replaces your saved suite, “Refund triage”, with a copy of “${sample().name}”.`,
    );
    expect(screen.getByText(KEPT_SAVED)).toBeInTheDocument();
    expect(loadDraft()?.name).toBe(`${sample().name} (copy)`);
    expect(loadDraft()?.cases.length).toBe(sample().cases.length);
  });

  it('declining leaves the saved suite untouched, says the prompt was not saved, and keeps the prompt on screen', async () => {
    const user = setup();
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    saveDraft(ownSuite());
    renderApp({ scenario: 'fix-improves', step: 'fix' });
    await reachKeep(user);
    const suggested = suggestedPrompt();
    await user.click(screen.getByRole('button', { name: 'Keep new prompt' }));

    expect(confirm).toHaveBeenCalledTimes(1);
    expect(loadDraft()).toEqual(ownSuite());
    expect(screen.getByText(NOT_SAVED)).toBeInTheDocument();
    expect(screen.queryByText(KEPT_SAVED)).not.toBeInTheDocument();
    expect(document.querySelector('[data-fix="done"]')).not.toBeNull();
    expect(suggestedPrompt()).toBe(suggested);

    // The choice stays open: keeping again and accepting saves it.
    confirm.mockReturnValue(true);
    await user.click(screen.getByRole('button', { name: 'Keep new prompt' }));
    expect(screen.getByText(KEPT_SAVED)).toBeInTheDocument();
    expect(screen.queryByText(NOT_SAVED)).not.toBeInTheDocument();
    expect(loadDraft()?.prompt).toBe(suggested);
  });
});

describe('keeping a fix on the own suite', () => {
  it('saves the prompt into that suite with no confirmation and no copy note', async () => {
    const user = setup();
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    saveDraft({ ...sample(), id: 'own-2', name: 'My support tickets', prompt: `${sample().prompt} Be brief.` });
    renderApp({ scenario: 'fix-improves', step: 'setup' });
    await user.selectOptions(await screen.findByLabelText('Suite'), 'My support tickets');
    await user.click(screen.getByRole('button', { name: 'Next: Run' }));
    await vi.waitFor(() => expect(screen.getByRole('button', { name: 'Run live' })).toBeEnabled());
    await user.click(screen.getByRole('button', { name: 'Run live' }));
    await advance(40_000);
    await user.click(screen.getByRole('button', { name: 'Next: Results' }));
    await user.click(screen.getByRole('button', { name: 'Next: Fix' }));
    await reachKeep(user);
    const suggested = suggestedPrompt();

    await user.click(screen.getByRole('button', { name: 'Keep new prompt' }));
    expect(confirm).not.toHaveBeenCalled();
    expect(screen.getByText('Kept. The suite prompt is now the suggested prompt.')).toBeInTheDocument();
    expect(screen.queryByText(/Saved as your copy/)).not.toBeInTheDocument();
    await advance(400);
    expect(loadDraft()?.id).toBe('own-2');
    expect(loadDraft()?.name).toBe('My support tickets');
    expect(loadDraft()?.prompt).toBe(suggested);
  });
});
