import { act, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { runReady, verdictText } from './test/helpers';
import { renderApp, type HarnessOptions } from './test/harness';

beforeEach(() => localStorage.clear());
afterEach(() => vi.useRealTimers());

async function advance(ms: number) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

/** Runs the scripted suite to the end and opens Results. */
async function resultsOf(opts: HarnessOptions, ms = 60_000) {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  const user = userEvent.setup({ advanceTimers: (t) => vi.advanceTimersByTime(t) });
  renderApp({ ...opts, step: 'run' });
  await runReady();
  await user.click(screen.getByRole('button', { name: 'Run live' }));
  await advance(ms);
  await user.click(screen.getByRole('button', { name: 'Next: Results' }));
  return user;
}

const gauge = (name: 'ON-DEVICE' | 'CLOUD') => screen.getByLabelText(`${name} gauge`);

describe('a judged run whose grading reply is incomplete (AC-18, AC-65)', () => {
  it('a grading reply that omits one answer names the one ungraded answer in the verdict reason, and the other side keeps its clause out', async () => {
    await resultsOf({ scenario: 'judge-missing', sample: 'receipt-extract' }, 90_000);
    const reason = verdictText();
    // The scripted reply drops the last answer of the batch: here that is one cloud answer.
    expect(reason).toContain("Cloud's 1 answer was not graded (grading incomplete).");
    expect(reason).not.toMatch(/Nano's \d+ answers? (was|were) not graded/);
    // The Nano percentage stays in the reason, and the caveat is still there.
    expect(reason).toMatch(/Nano passed \d+% \(cloud \d+%\)\./);
    expect(verdictText()).toContain('Based on 5 cases; answers can vary between runs, so treat as a hint, not a benchmark');
    // The cloud side is scored over all five cases: the ungraded answer counts as a fail, so the denominator is 5.
    expect(gauge('CLOUD')).toHaveTextContent(/4 of 5 passed/);
  });

  it('a grading reply that is not JSON leaves both sides ungraded: the reason names Nano first, then cloud, each with its count', async () => {
    await resultsOf({ scenario: 'judge-invalid', sample: 'receipt-extract' }, 90_000);
    const reason = verdictText();
    const nanoClause = "Nano's 5 answers were not graded (grading incomplete).";
    const cloudClause = "Cloud's 5 answers were not graded (grading incomplete).";
    expect(reason).toContain(nanoClause);
    expect(reason).toContain(cloudClause);
    expect(reason.indexOf(nanoClause)).toBeLessThan(reason.indexOf(cloudClause));
    // Ungraded answers count as fails (AC-18), so neither side can show a pass.
    expect(gauge('CLOUD')).toHaveTextContent(/0 of 5 passed/);
    expect(gauge('ON-DEVICE')).toHaveTextContent(/0 of 5 passed/);
  });

  it('a judged run with a complete grading reply has no ungraded clause at all', async () => {
    await resultsOf({ scenario: 'mixed', sample: 'receipt-extract' }, 90_000);
    expect(verdictText()).not.toMatch(/were not graded|was not graded/);
  });
});
