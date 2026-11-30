import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { runLiveThenFix } from './test/helpers';
import { renderApp } from './test/harness';
import { IDLE_FIX } from './run/reducer';
import { FixPanel } from './ui/FixPanel';

// Several tests here run the suite live before suggesting a fix, which takes longer than the default limit on a slow machine.
vi.setConfig({ testTimeout: 20_000 });

beforeEach(() => localStorage.clear());
afterEach(() => vi.useRealTimers());

async function advance(ms: number) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

function setup() {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  return userEvent.setup({ advanceTimers: (ms) => vi.advanceTimersByTime(ms) });
}

/** Runs the recorded support-ticket suite live, suggests a fix and re-runs Nano until the re-run is graded. */
async function rerunGraded(user: ReturnType<typeof userEvent.setup>) {
  renderApp({ scenario: 'fix-improves', step: 'fix' });
  await runLiveThenFix(user, advance);
  await user.click(screen.getByRole('button', { name: 'Suggest a fix' }));
  await advance(5000);
  await user.click(screen.getByRole('button', { name: 'Re-run on Nano' }));
  await advance(30_000);
  expect(screen.getByRole('button', { name: 'Keep new prompt' })).toBeEnabled();
  return document.querySelector('[data-fix]') as HTMLElement;
}

const gauge = (name: 'ON-DEVICE' | 'CLOUD') => screen.getByLabelText(`${name} gauge`);

describe('the per-case list agrees with the before and after Nano scores (AC-34, AC-35)', () => {
  it('the changed cases plus the unchanged count cover the suite, and the changes account for the move from 75% to 100%', async () => {
    const user = setup();
    const panel = await rerunGraded(user);
    const items = within(within(panel).getByRole('list', { name: 'Per case' })).getAllByRole('listitem');
    const unchanged = Number(/^(\d+) cases? unchanged$/.exec(within(panel).getByText(/cases? unchanged$/).textContent ?? '')?.[1]);
    const total = items.length + unchanged;
    expect(total).toBe(8);

    // The list shows only cases that moved, and each moved from fail to pass: 6 of 8 passed before, 8 of 8 after.
    const gained = items.filter((item) => /fail\s*→\s*to\s*pass$/.test(item.textContent ?? '')).length;
    expect(gained).toBe(items.length);
    expect(Math.round(((total - gained) / total) * 100)).toBe(75);
    expect(within(panel).getByText('75%')).toBeInTheDocument();
    expect(within(panel).getByText('100%')).toBeInTheDocument();
  });

  it('a case that did not pass before and passes after is the only kind of change the list shows', async () => {
    const user = setup();
    const panel = await rerunGraded(user);
    const items = within(within(panel).getByRole('list', { name: 'Per case' })).getAllByRole('listitem');
    expect(items).toHaveLength(2);
    for (const item of items) {
      expect(item).toHaveAttribute('data-changed', 'true');
      expect(item.textContent).toMatch(/fail\s*→\s*to\s*pass$/);
    }
    expect(within(panel).getByText(/cases unchanged$/)).toHaveTextContent('6 cases unchanged');
  });
});

describe('after the re-run is kept or discarded (AC-33, AC-35)', () => {
  it('Keep new prompt leaves the comparison, the per-case list and the unchanged note in place, as the cloud answers still belong to the original run', async () => {
    const user = setup();
    const panel = await rerunGraded(user);
    const listBefore = within(panel).getByRole('list', { name: 'Per case' }).querySelectorAll('li').length;

    await user.click(screen.getByRole('button', { name: 'Keep new prompt' }));
    await advance(1000);
    expect(within(panel).getByText('On-device score, same cases')).toBeInTheDocument();
    expect(within(within(panel).getByRole('list', { name: 'Per case' })).getAllByRole('listitem')).toHaveLength(listBefore);
    await user.click(screen.getByRole('button', { name: 'Back' }));
    expect(gauge('CLOUD')).toHaveAttribute('data-unchanged', 'true');
    expect(within(gauge('CLOUD')).getByText('Cloud answers unchanged')).toBeInTheDocument();
    expect(gauge('ON-DEVICE')).not.toHaveAttribute('data-unchanged');
  });

  it('Discard after the re-run removes the per-case list and the unchanged note', async () => {
    const user = setup();
    const panel = await rerunGraded(user);
    expect(within(panel).getByRole('list', { name: 'Per case' })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Discard' }));
    await advance(1000);
    expect(document.querySelector('[data-fix]')).toBeNull();
    expect(screen.queryByRole('list', { name: 'Per case' })).not.toBeInTheDocument();
    expect(screen.queryByText(/Cloud answers unchanged/)).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Back' }));
    expect(gauge('CLOUD')).not.toHaveAttribute('data-unchanged');
    expect(screen.queryByText(/Cloud answers unchanged/)).not.toBeInTheDocument();
  });
});

describe('the card is honest about a re-run that did not improve (AC-35)', () => {
  const props = { originalPrompt: 'Classify.', rerunDone: 4, caseCount: 4, savedCopyOf: null, notSaved: false, onRerun() {}, onKeep() {}, onDiscard() {}, onRetry() {} };
  const done = (before: number, after: number) => (
    <FixPanel {...props} fix={{ ...IDLE_FIX, status: 'done', prompt: 'Answer with one word.', nanoBefore: { score: before } as never }} after={{ score: after } as never} />
  );
  const isPrimary = (name: string) => /primary/.test(screen.getByRole('button', { name }).className);

  it('says the new prompt scored lower and makes Discard the primary action', () => {
    render(done(75, 50));
    expect(screen.getByText('The new prompt scored lower. Keep your original prompt.')).toBeInTheDocument();
    expect(isPrimary('Discard')).toBe(true);
    expect(isPrimary('Keep new prompt')).toBe(false);
    expect(screen.getByRole('button', { name: 'Keep new prompt' })).toBeEnabled();
  });

  it('says there is no change in score when the scores are equal', () => {
    render(done(75, 75));
    expect(screen.getByText('No change in score.')).toBeInTheDocument();
    expect(screen.queryByText(/scored lower/)).not.toBeInTheDocument();
  });

  it('adds no message and keeps Keep new prompt primary when the score went up', () => {
    render(done(50, 75));
    expect(screen.queryByText(/scored lower|No change in score/)).not.toBeInTheDocument();
    expect(isPrimary('Keep new prompt')).toBe(true);
    expect(isPrimary('Discard')).toBe(false);
  });

  it('puts the message above the Keep and Discard buttons', () => {
    render(done(75, 50));
    const message = screen.getByText('The new prompt scored lower. Keep your original prompt.');
    expect(message.compareDocumentPosition(screen.getByRole('button', { name: 'Keep new prompt' })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});
