import { act, screen, within } from '@testing-library/react';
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

describe('results screen: wording for cases a model could not answer', () => {
  it('AC-64: with the cloud offline, the Passed group names the cell word and does not say the cases failed', async () => {
    await resultsOf({ scenario: 'offline' });
    const passed = screen.getByRole('button', { name: /Passed \(6\)/ });
    expect(passed).toHaveTextContent('6 cases: cloud offline');
    expect(passed).not.toHaveTextContent(/failed only in the cloud/);
    // The real fails are still described as failed.
    expect(within(screen.getByRole('region', { name: /Cases Nano got wrong/ })).getByText('2 cases failed on-device')).toBeInTheDocument();
  });

  it('AC-64: with the cloud limit reached, the sub-label says "limit reached"', async () => {
    await resultsOf({ scenario: 'quota' });
    expect(screen.getByRole('button', { name: /Passed \(6\)/ })).toHaveTextContent('4 cases: cloud limit reached');
  });

  it('AC-66: a cloud that ran 2 of 8 cases is a partial gauge with no band colour or band mark, and its numeral stays passed over N', async () => {
    await resultsOf({ scenario: 'quota' });
    const cloud = gauge('CLOUD');
    expect(within(cloud).getByText('Partial')).toBeInTheDocument();
    expect(cloud).toHaveTextContent(/ran\s2 of 8/);
    expect(cloud.querySelector('[data-band]')).toBeNull();
    for (const word of ['Pass', 'Borderline', 'Fail']) expect(within(cloud).queryByText(word)).not.toBeInTheDocument();
    expect(cloud).toHaveTextContent('25%');
    // Partial is its own shape and word, not a band: the other gauge keeps its band mark.
    expect(cloud.querySelector('[data-mark="partial"] svg')).not.toBeNull();
    expect(gauge('ON-DEVICE').querySelector('[data-band="borderline"]')).not.toBeNull();
  });

  it('AC-66: a cloud that ran nothing has no band colour or mark and is labelled with its cell word', async () => {
    await resultsOf({ scenario: 'offline' });
    const cloud = gauge('CLOUD');
    expect(within(cloud).getAllByText('Offline').length).toBeGreaterThan(0);
    expect(cloud.querySelector('[data-band]')).toBeNull();
    expect(cloud.querySelector('[data-mark="partial"]')).toBeNull();
    expect(cloud).not.toHaveTextContent('No cloud result');
    expect(cloud).not.toHaveTextContent('Fail');
  });

  it('AC-65 and AC-30: offline, ungraded Nano answers are counted in the verdict reason next to the Nano percentage', async () => {
    await resultsOf({ scenario: 'offline', sample: 'receipt-extract' });
    // All five receipts get a Nano answer, and with no cloud comparison none of them can be graded.
    expect(verdictText()).toContain("Nano passed 0% (cloud comparison missing). Nano's 5 answers were not graded (offline).");
    expect(verdictText()).toContain('Based on 5 cases; answers can vary between runs, so treat as a hint, not a benchmark');
    expect(screen.getAllByText(/Not graded \(offline\)/, { selector: 'span' }).length).toBeGreaterThan(0);
  });

  it('AC-65: when grading is incomplete, the clause names that cause', async () => {
    await resultsOf({ scenario: 'judge-invalid' }, 90_000);
    expect(verdictText()).toContain("Nano's 5 answers were not graded (grading incomplete).");
  });
});

describe('results screen: the Passed group', () => {
  it('AC-19: shows no Passed toggle when Nano passed no case', async () => {
    // Offline with a judged suite: Nano answers every case but none can be graded, so none passes.
    await resultsOf({ scenario: 'offline', sample: 'receipt-extract' });
    expect(screen.getByRole('region', { name: /Cases Nano got wrong/ })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Passed/ })).not.toBeInTheDocument();
    expect(screen.queryByText('Nano passed no case.')).not.toBeInTheDocument();
    // The other groups stay.
    expect(screen.getByRole('button', { name: 'Latency details' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'How this was measured' })).toBeInTheDocument();
  });

  it('AC-19: shows "Passed (N)" when N cases passed', async () => {
    await resultsOf({ scenario: 'mixed' });
    expect(screen.getByRole('button', { name: /^Passed \(6\)/ })).toBeInTheDocument();
  });
});

describe('results screen: a timed-out answer', () => {
  it('says "No answer within" once in the answer pane, with the mark reading "Timed out"', async () => {
    const user = await resultsOf({ scenario: 'timeouts' }, 120_000);
    const timedOut = document.querySelector('button [data-mark="timeout"]') as HTMLElement;
    expect(timedOut).not.toBeNull();
    await user.click(timedOut.closest('button') as HTMLElement);
    const row = timedOut.closest('li') as HTMLElement;
    const pane = row.querySelector('[data-side="On-device"]') as HTMLElement;
    expect(within(pane).getByText('Timed out')).toBeInTheDocument();
    expect(pane.textContent?.match(/No answer within/g)).toHaveLength(1);
  });
});
