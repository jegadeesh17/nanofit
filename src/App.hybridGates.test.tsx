import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { runLive } from './test/helpers';
import { renderApp } from './test/harness';

// The gates in front of "Try it in hybrid mode" (AC-76). Without current results on Use it, the notice stands in for
// the hybrid panel and no hybrid-mode call can start. While the panel is shown, a fix call, a Nano re-run, the grading
// of a re-run or a hybrid-mode test disables the button and says why. The fix call and the hybrid-mode test are also
// covered in App.hybrid.test.tsx.

const RUN_NOTICE = 'Run the test first. It measures Nano and the cloud on your cases.';
const EDIT_NOTICE = 'You changed the suite after the last run. Run it again to see results for the new version.';
const FIX_WAIT = 'Wait for the fix to finish.';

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

const startButton = () => screen.getByRole('button', { name: 'Try it in hybrid mode' });
const stepBar = () => within(screen.getByRole('navigation', { name: 'Steps' }));
const goTo = (user: User, label: string) => user.click(stepBar().getByRole('button', { name: new RegExp(label) }));

/** Opens a step without letting fake time pass, so a status seen on screen is still there when the gate is read. */
const jumpTo = (label: string) => fireEvent.click(stepBar().getByRole('button', { name: new RegExp(label) }));

/** Advances fake time in small steps until a status region shows the text. */
async function advanceUntilStatus(text: RegExp) {
  for (let i = 0; i < 1000; i++) {
    if (screen.queryAllByRole('status').some((el) => text.test(el.textContent ?? ''))) return;
    await advance(50);
  }
  throw new Error(`The status ${text} never appeared`);
}

/** Use it shows neither the hybrid panel nor the code it would sit under. */
function expectNoPanel() {
  expect(screen.queryByRole('button', { name: 'Try it in hybrid mode' })).not.toBeInTheDocument();
  expect(screen.queryByLabelText('Code snippet')).not.toBeInTheDocument();
  expect(screen.getByText('No code yet')).toBeInTheDocument();
}

/** Replaces the prompt in the Edit suite dialog from Set up, then closes it. */
async function editPrompt(user: User, change: (prompt: HTMLElement) => Promise<void>) {
  await goTo(user, 'Set up');
  await user.click(await screen.findByRole('button', { name: 'Edit suite' }));
  const dialog = await screen.findByRole('dialog', { name: 'Edit suite' });
  await change(within(dialog).getByLabelText('Prompt'));
  await user.click(within(dialog).getByRole('button', { name: 'Close' }));
}

/**
 * Suggests a fix on the sample and starts the Nano re-run, leaving the Fix step on screen. Use it starts visited, so the
 * step bar lets the test open it while the re-run runs.
 */
async function startRerun(user: User) {
  const rendered = renderApp({ scenario: 'fix-improves', step: 'use' });
  await waitFor(() => expect(startButton()).toBeEnabled());
  await runLive(user, advance);
  await goTo(user, 'Fix');
  await user.click(await screen.findByRole('button', { name: 'Suggest a fix' }));
  await advance(5000);
  await user.click(await screen.findByRole('button', { name: 'Re-run on Nano' }));
  return rendered.client;
}

describe('without current results, Use it shows the notice instead of the hybrid panel (AC-76)', () => {
  it('AC-76: with no run finished, the run notice replaces the panel and no hybrid-mode call starts', async () => {
    const user = setup();
    const { client } = renderApp({ step: 'use' });
    await waitFor(() => expect(startButton()).toBeEnabled());

    await goTo(user, 'Set up');
    await user.click(await screen.findByRole('button', { name: 'New suite…' }));
    const dialog = await screen.findByRole('dialog', { name: 'Edit suite' });
    await user.click(within(dialog).getByRole('button', { name: 'Close' }));

    await goTo(user, 'Use it');
    expect(await screen.findByText(RUN_NOTICE)).toBeInTheDocument();
    expectNoPanel();
    await advance(30_000);
    expect(client.hybridCalls()).toBe(0);
  });

  it('AC-76: while a live run is in progress, the run notice replaces the panel and no hybrid-mode call starts', async () => {
    const user = setup();
    const { client } = renderApp({ step: 'use' });
    await waitFor(() => expect(startButton()).toBeEnabled());

    await goTo(user, 'Run');
    await waitFor(() => expect(screen.getByRole('button', { name: 'Run live' })).toBeEnabled());
    await user.click(screen.getByRole('button', { name: 'Run live' }));

    await goTo(user, 'Use it');
    expect(await screen.findByText(RUN_NOTICE)).toBeInTheDocument();
    expectNoPanel();
    expect(client.hybridCalls()).toBe(0);

    // When the run ends, the results come back and so does the panel.
    await goTo(user, 'Run');
    await advance(60_000);
    await goTo(user, 'Use it');
    await waitFor(() => expect(startButton()).toBeEnabled());
    expect(screen.queryByText(RUN_NOTICE)).not.toBeInTheDocument();
    expect(client.hybridCalls()).toBe(0);
  });

  it('AC-76: after the suite is edited, the edited-suite notice replaces the panel and no hybrid-mode call starts', async () => {
    const user = setup();
    const { client } = renderApp({ step: 'use' });
    await waitFor(() => expect(startButton()).toBeEnabled());

    await editPrompt(user, (prompt) => user.type(prompt, ' Answer in one word.'));

    await goTo(user, 'Use it');
    expect(await screen.findByText(EDIT_NOTICE)).toBeInTheDocument();
    expectNoPanel();
    await advance(30_000);
    expect(client.hybridCalls()).toBe(0);
  });

  it('AC-76: an edit that empties the prompt still gives the edited-suite notice, with no hybrid-mode call', async () => {
    const user = setup();
    const { client } = renderApp({ step: 'use' });
    await waitFor(() => expect(startButton()).toBeEnabled());

    await editPrompt(user, (prompt) => user.clear(prompt));

    await goTo(user, 'Use it');
    expect(await screen.findByText(EDIT_NOTICE)).toBeInTheDocument();
    expectNoPanel();
    await advance(30_000);
    expect(client.hybridCalls()).toBe(0);
  });
});

describe('with the panel shown, a Nano re-run or its grading disables the button with the fix reason (AC-76)', () => {
  it('AC-76: while a Nano re-run is in progress, the button is disabled with the fix reason and no hybrid-mode call starts', async () => {
    const user = setup();
    const client = await startRerun(user);
    await advanceUntilStatus(/Re-running on Nano/);

    jumpTo('Use it');
    expect(startButton()).toBeDisabled();
    expect(startButton()).toHaveAccessibleDescription(FIX_WAIT);
    expect(client.hybridCalls()).toBe(0);

    await advance(30_000);
    await waitFor(() => expect(startButton()).toBeEnabled());
    expect(client.hybridCalls()).toBe(0);
  });

  it('AC-76: while the grading of a Nano re-run is in progress, the button is disabled with the fix reason and no hybrid-mode call starts', async () => {
    const user = setup();
    const client = await startRerun(user);
    await advanceUntilStatus(/Grading the Nano answers/);

    jumpTo('Use it');
    expect(startButton()).toBeDisabled();
    expect(startButton()).toHaveAccessibleDescription(FIX_WAIT);
    expect(client.hybridCalls()).toBe(0);

    await advance(30_000);
    await waitFor(() => expect(startButton()).toBeEnabled());
    expect(client.hybridCalls()).toBe(0);
  });
});
