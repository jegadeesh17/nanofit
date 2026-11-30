import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { loadSample } from './samples';
import { runLive as runSuiteLive } from './test/helpers';
import { renderApp } from './test/harness';

// Several tests here run the suite live before suggesting a fix, which takes longer than the default limit on a slow machine.
vi.setConfig({ testTimeout: 20_000 });

beforeEach(() => localStorage.clear());
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

function setup() {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  return userEvent.setup({ advanceTimers: (ms) => vi.advanceTimersByTime(ms) });
}

async function advance(ms: number) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

type User = ReturnType<typeof userEvent.setup>;

const START = { name: 'Try it in hybrid mode' };
const SUMMARY = /answered on-device, \d+ in the cloud/;
const startButton = () => screen.getByRole('button', START);
const stepBar = () => within(screen.getByRole('navigation', { name: 'Steps' }));

/** Waits for the device status, which is when the app knows whether Nano is ready. */
const hybridReady = () => waitFor(() => expect(startButton()).toBeEnabled());

const goTo = (user: User, label: string) => user.click(stepBar().getByRole('button', { name: new RegExp(label) }));

/** From the results screen, on through Fix to Use it, as a visitor who has not been there yet. */
async function walkToUse(user: User) {
  await user.click(screen.getByRole('button', { name: 'Next: Fix' }));
  await user.click(screen.getByRole('button', { name: 'Skip' }));
}

/** The text the results screen shows, so two visits can be compared. */
const resultsText = () => document.querySelector('main')?.textContent ?? '';
const snippetText = () => screen.getByLabelText('Code snippet').textContent ?? '';

describe('the hybrid-mode test on the Use it screen', () => {
  it('AC-67, AC-68: offers the test with a note and names the mode used', async () => {
    setup();
    renderApp({ step: 'use' });
    await hybridReady();
    expect(screen.getByText(/checks where answers run, not whether they are right/)).toBeInTheDocument();
    // The recorded support-triage verdict is borderline, so the cloud is tried first.
    expect(screen.getByText('PREFER_IN_CLOUD', { selector: 'span' })).toBeInTheDocument();
  });

  it('AC-75: opening a sample in replay makes no model call, and the click makes one call per case', async () => {
    const user = setup();
    const { client } = renderApp({ step: 'use' });
    await hybridReady();
    expect(client.hybridCalls()).toBe(0);
    expect(client.counts()).toEqual({ nano: 0, cloud: 0 });
    expect(screen.queryByText(SUMMARY)).not.toBeInTheDocument();

    await user.click(startButton());
    await advance(30_000);
    expect(await screen.findByText(SUMMARY)).toBeInTheDocument();
    expect(client.hybridCalls()).toBe(8);
    // The hybrid test never touches the counters of the measured sides.
    expect(client.counts()).toEqual({ nano: 0, cloud: 0 });
  });

  it('AC-75: the button works the same after a live run', async () => {
    const user = setup();
    const { client } = renderApp({ step: 'run' });
    await user.click(await screen.findByRole('button', { name: 'Run live' }));
    await advance(120_000);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Next: Results' })).toBeEnabled());
    const measured = { ...client.counts() };
    expect(measured.nano).toBeGreaterThan(0);
    expect(client.hybridCalls()).toBe(0);

    await user.click(screen.getByRole('button', { name: 'Next: Results' }));
    await walkToUse(user);
    await hybridReady();
    await user.click(startButton());
    await advance(30_000);
    expect(await screen.findByText(SUMMARY)).toBeInTheDocument();
    expect(client.hybridCalls()).toBe(8);
    expect(client.counts()).toEqual(measured);
  });

  it('AC-71, AC-73: tags each answer with where it ran and sums them up', async () => {
    const user = setup();
    renderApp({ step: 'use', scenario: 'hybrid-fallback' });
    await hybridReady();
    await user.click(startButton());
    await advance(30_000);
    // PREFER_IN_CLOUD on a sample whose verdict is borderline: cases 3 and 6 are answered on the device instead.
    expect(await screen.findByText('2 of 8 answered on-device, 6 in the cloud')).toBeInTheDocument();
    const rows = screen.getAllByRole('listitem').filter((li) => li.textContent?.startsWith('Case '));
    expect(rows).toHaveLength(8);
    expect(within(rows[0] as HTMLElement).getByText('Cloud')).toBeInTheDocument();
    expect(within(rows[2] as HTMLElement).getByText('On-device')).toBeInTheDocument();
  });

  it('AC-74: the report, verdict, scores and snippet are the same after a hybrid test', async () => {
    const user = setup();
    renderApp({ step: 'results' });
    await screen.findByLabelText('ON-DEVICE gauge');
    const resultsBefore = resultsText();

    await walkToUse(user);
    await hybridReady();
    const snippetBefore = snippetText();
    await user.click(startButton());
    await advance(30_000);
    expect(await screen.findByText(SUMMARY)).toBeInTheDocument();
    expect(snippetText()).toBe(snippetBefore);

    // Nothing in the hybrid rows is graded.
    const panel = screen.getByRole('region', { name: 'Check where answers run' });
    expect(within(panel).queryByText(/\b(pass|fail|score|grade|graded)\b/i, { selector: 'li *' })).not.toBeInTheDocument();
    expect(panel.textContent).not.toMatch(/\d+%/);

    await goTo(user, 'Results');
    await screen.findByLabelText('ON-DEVICE gauge');
    expect(resultsText()).toBe(resultsBefore);
  });

  it('AC-76: while a fix request is in progress the button is disabled and says why', async () => {
    const user = setup();
    renderApp({ step: 'use', scenario: 'fix-improves' });
    await hybridReady();
    await runSuiteLive(user, advance);
    await goTo(user, 'Fix');
    await user.click(await screen.findByRole('button', { name: 'Suggest a fix' }));
    await goTo(user, 'Use it');
    const button = startButton();
    expect(button).toBeDisabled();
    expect(screen.getByText('Wait for the fix to finish.')).toBeInTheDocument();
    expect(button).toHaveAccessibleDescription('Wait for the fix to finish.');

    // Once the fix is proposed, nothing is running and the test can start.
    await advance(6000);
    await waitFor(() => expect(startButton()).toBeEnabled());
    expect(screen.queryByText('Wait for the fix to finish.')).not.toBeInTheDocument();
  });

  it('AC-76: while the hybrid-mode test runs the button is disabled with its own reason', async () => {
    const user = setup();
    renderApp({ step: 'use' });
    await hybridReady();
    await user.click(startButton());
    expect(startButton()).toBeDisabled();
    expect(startButton()).toHaveAccessibleDescription('The hybrid-mode test is running.');
    await advance(30_000);
    expect(await screen.findByText(SUMMARY)).toBeInTheDocument();
    expect(startButton()).toBeEnabled();
  });

  it('AC-77: Run live, Suggest a fix and Re-run on Nano are disabled while the test runs, and come back after', async () => {
    const user = setup();
    renderApp({ step: 'use', scenario: 'fix-improves' });
    await hybridReady();
    await runSuiteLive(user, advance);
    await goTo(user, 'Fix');
    await user.click(await screen.findByRole('button', { name: 'Suggest a fix' }));
    await advance(6000);
    await screen.findByRole('button', { name: 'Re-run on Nano' });

    await goTo(user, 'Use it');
    await hybridReady();
    await user.click(startButton());
    const wait = 'Wait for the hybrid-mode test to finish.';

    await goTo(user, 'Run');
    // The suite was run live above, so the Run screen offers "Run again".
    const runAgain = screen.getByRole('button', { name: 'Run again' });
    expect(runAgain).toBeDisabled();
    expect(screen.getByText(`Run is disabled: ${wait}`)).toBeInTheDocument();

    await goTo(user, 'Fix');
    expect(screen.getByRole('button', { name: 'Re-run on Nano' })).toBeDisabled();
    expect(screen.getByText(wait)).toBeInTheDocument();

    await advance(30_000);
    await goTo(user, 'Use it');
    expect(await screen.findByText(SUMMARY)).toBeInTheDocument();
    await goTo(user, 'Fix');
    expect(screen.getByRole('button', { name: 'Re-run on Nano' })).toBeEnabled();
    await goTo(user, 'Run');
    expect(screen.getByRole('button', { name: 'Run again' })).toBeEnabled();
  });

  it('AC-77: Suggest a fix is disabled with the same reason while the test runs', async () => {
    const user = setup();
    renderApp({ step: 'use' });
    await hybridReady();
    await runSuiteLive(user, advance);
    await goTo(user, 'Use it');
    await hybridReady();
    await user.click(startButton());
    await goTo(user, 'Fix');
    expect(screen.getByRole('button', { name: 'Suggest a fix' })).toBeDisabled();
    expect(screen.getByText('Wait for the hybrid-mode test to finish.')).toBeInTheDocument();
    await advance(30_000);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Suggest a fix' })).toBeEnabled());
  });

  it('AC-78: with autorun=1 no hybrid-mode call is made and the test stays idle', async () => {
    const user = setup();
    const { client } = renderApp({ step: 'run', autorun: true });
    // The run starts by itself once the device status is known.
    await waitFor(() => expect(client.counts().nano).toBeGreaterThan(0));
    await advance(150_000);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Next: Results' })).toBeEnabled());
    expect(client.counts().nano).toBeGreaterThan(0);
    expect(client.hybridCalls()).toBe(0);

    await user.click(screen.getByRole('button', { name: 'Next: Results' }));
    await walkToUse(user);
    await hybridReady();
    expect(screen.queryByText(SUMMARY)).not.toBeInTheDocument();
    expect(screen.queryByText(/^Case \d+$/)).not.toBeInTheDocument();
    expect(client.hybridCalls()).toBe(0);
  });
});

describe('clearing the hybrid rows', () => {
  async function finishedTest(user: User) {
    const view = renderApp({ step: 'use' });
    await hybridReady();
    await user.click(startButton());
    await advance(30_000);
    await screen.findByText(SUMMARY);
    return view;
  }

  it('selecting another suite clears them, and they do not come back when the first one is selected again', async () => {
    const user = setup();
    await finishedTest(user);

    await goTo(user, 'Set up');
    await user.click(screen.getByRole('radio', { name: loadSample('receipt-extract').suite.name }));
    await user.click(screen.getByRole('radio', { name: loadSample('support-triage').suite.name }));
    await goTo(user, 'Use it');
    await hybridReady();
    expect(screen.queryByText(SUMMARY)).not.toBeInTheDocument();
    expect(screen.queryByText(/^Case \d+$/)).not.toBeInTheDocument();
  });

  it('starting a live run clears them', async () => {
    const user = setup();
    await finishedTest(user);

    await goTo(user, 'Run');
    await user.click(screen.getByRole('button', { name: 'Run live' }));
    await advance(150_000);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Next: Results' })).toBeEnabled());
    await goTo(user, 'Use it');
    await hybridReady();
    expect(screen.queryByText(SUMMARY)).not.toBeInTheDocument();
    expect(screen.queryByText(/^Case \d+$/)).not.toBeInTheDocument();
  });

  it('Start over clears them', async () => {
    const user = setup();
    await finishedTest(user);

    await user.click(screen.getByRole('button', { name: 'Start over' }));
    await user.click(await screen.findByRole('button', { name: /See an example result/ }));
    await user.click(screen.getByRole('button', { name: 'Next: Fix' }));
    await user.click(screen.getByRole('button', { name: 'Skip' }));
    await hybridReady();
    expect(screen.queryByText(SUMMARY)).not.toBeInTheDocument();
    expect(screen.queryByText(/^Case \d+$/)).not.toBeInTheDocument();
  });

  it('hides rows whose mode no longer matches the verdict on screen', async () => {
    const user = setup();
    await finishedTest(user);
    // Receipt extract is recorded as PREFER_ON_DEVICE, so its test would use another mode; its rows are not these.
    await goTo(user, 'Set up');
    await user.click(screen.getByRole('radio', { name: loadSample('receipt-extract').suite.name }));
    await goTo(user, 'Use it');
    await hybridReady();
    expect(screen.getByText('PREFER_ON_DEVICE', { selector: 'span' })).toBeInTheDocument();
    expect(screen.queryByText(SUMMARY)).not.toBeInTheDocument();
  });
});
