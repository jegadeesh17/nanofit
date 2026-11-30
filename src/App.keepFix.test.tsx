import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_SAMPLE_ID, loadSample } from './samples';
import { loadDraft, saveDraft } from './storage';
import { fixReady, runLiveThenFix } from './test/helpers';
import { renderApp } from './test/harness';
import { FixPanel } from './ui/FixPanel';
import { IDLE_FIX } from './run/reducer';
import type { Suite } from './suite/types';

// Several tests here run the suite live before suggesting a fix, which takes longer than the default limit on a slow machine.
vi.setConfig({ testTimeout: 20_000 });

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

/**
 * Suggests a fix on the suite on screen and re-runs it until the Keep button appears. A fix needs a live run on this
 * device (AC-31), so unless the caller has already run live, this runs the suite first.
 */
async function reachKeep(user: ReturnType<typeof userEvent.setup>, { alreadyLive = false } = {}) {
  if (alreadyLive) await fixReady();
  else await runLiveThenFix(user, advance);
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
    await user.click(await screen.findByRole('radio', { name: `${sample().name} (copy)` }));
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
    await user.click(await screen.findByRole('radio', { name: 'My support tickets' }));
    await user.click(screen.getByRole('button', { name: 'Next: Run' }));
    await vi.waitFor(() => expect(screen.getByRole('button', { name: 'Run live' })).toBeEnabled());
    await user.click(screen.getByRole('button', { name: 'Run live' }));
    await advance(40_000);
    await user.click(screen.getByRole('button', { name: 'Next: Results' }));
    await user.click(screen.getByRole('button', { name: 'Next: Fix' }));
    await reachKeep(user, { alreadyLive: true });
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

describe('a Nano-only re-run shows the cloud side as unchanged (AC-33)', () => {
  const gauge = (name: 'ON-DEVICE' | 'CLOUD') => screen.getByLabelText(`${name} gauge`);

  it('says so in the Fix panel while the re-run is in progress, and on the cloud gauge only once it has finished', async () => {
    const user = setup();
    renderApp({ scenario: 'fix-improves', step: 'fix' });
    await runLiveThenFix(user, advance);
    await user.click(screen.getByRole('button', { name: 'Suggest a fix' }));
    await advance(5000);
    // A proposed fix has not started anything yet, so nothing is unchanged yet.
    expect(screen.queryByText(/Cloud answers unchanged/)).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Re-run on Nano' }));
    const panel = document.querySelector('[data-fix]') as HTMLElement;
    const line = await within(panel).findByText('Cloud answers unchanged: the re-run calls Nano only.');
    expect(line).toHaveAttribute('data-unchanged', 'true');

    await advance(30_000);
    expect(screen.getByRole('button', { name: 'Keep new prompt' })).toBeEnabled();
    expect(screen.queryByText(/Cloud answers unchanged/)).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Back' }));
    expect(gauge('CLOUD')).toHaveAttribute('data-unchanged', 'true');
    expect(within(gauge('CLOUD')).getByText('Cloud answers unchanged')).toBeInTheDocument();
    expect(gauge('ON-DEVICE')).not.toHaveAttribute('data-unchanged');
    expect(gauge('ON-DEVICE')).not.toHaveTextContent('Cloud answers unchanged');
  });

  it('a fresh run with no fix shows no such text on either screen', async () => {
    const user = setup();
    renderApp({ scenario: 'fix-improves', step: 'fix' });
    await runLiveThenFix(user, advance);
    expect(screen.queryByText(/Cloud answers unchanged/)).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Back' }));
    expect(gauge('CLOUD')).not.toHaveAttribute('data-unchanged');
    expect(screen.queryByText(/Cloud answers unchanged/)).not.toBeInTheDocument();
  });
});

describe('the Fix panel lists how each case changed after the re-run (AC-34, AC-35)', () => {
  // What a screen reader announces for a list item: the decorative arrow is hidden and the visually hidden "to" is read.
  const spoken = (item: Element) => {
    const copy = item.cloneNode(true) as Element;
    copy.querySelectorAll('[aria-hidden="true"]').forEach((node) => node.remove());
    return (copy.textContent ?? '').replace(/\s+/g, ' ').trim();
  };

  const rerunGraded = async () => {
    const user = setup();
    renderApp({ scenario: 'fix-improves', step: 'fix' });
    await runLiveThenFix(user, advance);
    await user.click(screen.getByRole('button', { name: 'Suggest a fix' }));
    await advance(5000);
    const panel = document.querySelector('[data-fix]') as HTMLElement;
    expect(within(panel).queryByRole('list', { name: 'Per case' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Re-run on Nano' }));
    expect(within(panel).queryByRole('list', { name: 'Per case' })).not.toBeInTheDocument();
    await advance(30_000);
    expect(screen.getByRole('button', { name: 'Keep new prompt' })).toBeEnabled();
    return panel;
  };

  it('has no list before the re-run is graded, then lists only the cases that changed, then counts the rest', async () => {
    const panel = await rerunGraded();
    const items = within(within(panel).getByRole('list', { name: 'Per case' })).getAllByRole('listitem');
    expect(items.length).toBeGreaterThan(0);
    expect(items.length).toBeLessThan(sample().cases.length);
    for (const item of items) {
      expect(spoken(item)).toMatch(/^Case \d+: (pass|fail|not graded) to (pass|fail|not graded)$/);
      const [from, to] = spoken(item).split(': ')[1]?.split(' to ') ?? [];
      expect(from).not.toBe(to);
      expect(item).toHaveAttribute('data-changed', 'true');
    }
    expect(items.filter((item) => spoken(item).endsWith('fail to pass')).length).toBeGreaterThan(0);

    // Every case that kept its result is one plain line, so the two add up to the whole suite.
    const unchanged = within(panel).getByText(/cases? unchanged$/);
    expect(unchanged.tagName).toBe('P');
    expect(items.length + Number(/^(\d+)/.exec(unchanged.textContent ?? '')?.[1])).toBe(sample().cases.length);
  });

  it('the arrow in a changed case is hidden from screen readers and a visually hidden "to" stands in for it', async () => {
    const panel = await rerunGraded();
    const item = within(within(panel).getByRole('list', { name: 'Per case' })).getAllByRole('listitem')[0] as HTMLElement;
    expect(item.querySelector('[aria-hidden="true"]')).toHaveTextContent('→');
    expect(item.querySelector('.sr-only')).toHaveTextContent('to');
  });

  it('Keep new prompt comes before the per-case list, straight after the before and after scores', async () => {
    const panel = await rerunGraded();
    const keep = screen.getByRole('button', { name: 'Keep new prompt' });
    const scores = within(panel).getByText('On-device score, same cases');
    const list = within(panel).getByRole('heading', { name: 'Per case' });
    expect(scores.compareDocumentPosition(keep) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(keep.compareDocumentPosition(list) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  describe('the per-case summary for given changes', () => {
    const fix = { ...IDLE_FIX, status: 'done' as const, prompt: 'Answer with one word.', nanoBefore: { score: 50 } as never };
    const after = { score: 75 } as never;
    const props = { fix, originalPrompt: 'Classify.', after, rerunDone: 4, caseCount: 4, savedCopyOf: null, notSaved: false, onRerun() {}, onKeep() {}, onDiscard() {}, onRetry() {} };

    it('shows no list when the panel has no per-case changes to report', () => {
      const { rerender } = render(<FixPanel {...props} changes={null} />);
      expect(screen.queryByRole('list', { name: 'Per case' })).not.toBeInTheDocument();
      rerender(<FixPanel {...props} changes={[]} />);
      expect(screen.queryByRole('heading', { name: 'Per case' })).not.toBeInTheDocument();
      rerender(<FixPanel {...props} changes={[{ index: 1, before: 'fail', after: 'pass' }]} />);
      expect(screen.getByRole('list', { name: 'Per case' })).toBeInTheDocument();
      expect(screen.getByText(/^Case/)).toHaveTextContent('Case 1: fail → to pass');
    });

    it('counts the unchanged cases, in the singular for one', () => {
      const changes = [
        { index: 1, before: 'fail' as const, after: 'pass' as const },
        { index: 2, before: 'pass' as const, after: 'pass' as const },
        { index: 3, before: 'pass' as const, after: 'pass' as const },
      ];
      const { rerender } = render(<FixPanel {...props} changes={changes} />);
      expect(screen.getAllByRole('listitem')).toHaveLength(1);
      expect(screen.getByText(/cases unchanged$/)).toHaveTextContent('2 cases unchanged');
      rerender(<FixPanel {...props} changes={changes.slice(0, 2)} />);
      expect(screen.getByText(/case unchanged$/)).toHaveTextContent('1 case unchanged');
    });

    it('says "No case changed." and draws no list when nothing moved', () => {
      const changes = [
        { index: 1, before: 'pass' as const, after: 'pass' as const },
        { index: 2, before: 'fail' as const, after: 'fail' as const },
      ];
      render(<FixPanel {...props} changes={changes} />);
      expect(screen.queryByRole('list', { name: 'Per case' })).not.toBeInTheDocument();
      expect(screen.getByText('No case changed.')).toBeInTheDocument();
    });

    it('has no unchanged line when every case changed', () => {
      render(<FixPanel {...props} changes={[{ index: 1, before: 'fail', after: 'pass' }]} />);
      expect(screen.queryByText(/unchanged$/)).not.toBeInTheDocument();
      expect(screen.queryByText('No case changed.')).not.toBeInTheDocument();
    });
  });
});

describe('Re-run on Nano without Nano on the device (AC-33, AC-44)', () => {
  it('on a replayed sample the fix cannot be started, so there is no Re-run button and no panel', async () => {
    renderApp({ scenario: 'nano-unavailable', step: 'fix' });
    const suggest = await screen.findByRole('button', { name: 'Suggest a fix' });
    expect(suggest).toBeDisabled();
    expect(screen.getByText('Nano is not available on this device.', { selector: 'p#fix-hint' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Re-run on Nano' })).not.toBeInTheDocument();
    expect(document.querySelector('[data-fix]')).toBeNull();
  });

  it('if a proposed fix is on screen anyway, the re-run is disabled with a one-line reason and never starts', async () => {
    const user = userEvent.setup();
    const onRerun = vi.fn();
    const fix = { ...IDLE_FIX, status: 'proposed' as const, prompt: 'Answer with one word.' };
    render(
      <FixPanel
        fix={fix}
        originalPrompt="Classify."
        after={null}
        rerunDone={0}
        caseCount={4}
        savedCopyOf={null}
        notSaved={false}
        rerunDisabledReason="Nano is not available on this device."
        onRerun={onRerun}
        onKeep={() => {}}
        onDiscard={() => {}}
        onRetry={() => {}}
      />,
    );
    const rerun = screen.getByRole('button', { name: 'Re-run on Nano' });
    expect(rerun).toBeDisabled();
    expect(rerun).toHaveAccessibleDescription('Nano is not available on this device.');
    await user.click(rerun);
    expect(onRerun).not.toHaveBeenCalled();
    expect(screen.queryByText(/No cloud answers are regenerated/)).not.toBeInTheDocument();
  });
});
