import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { runReady } from './test/helpers';
import { renderApp } from './test/harness';

beforeEach(() => localStorage.clear());
afterEach(() => vi.useRealTimers());

const stepBar = () => screen.getByRole('navigation', { name: 'Steps' });
const step = (name: string | RegExp) => within(stepBar()).getByRole('button', { name });
const heading = (name: string) => screen.findByRole('heading', { level: 1, name });
const currentStep = () => stepBar().querySelector('[aria-current="step"]')?.textContent ?? null;
const addressStep = () => new URLSearchParams(window.location.search).get('step');

describe('welcome screen choices', () => {
  it('"See an example result" lands on Results with the recorded replay, in one click and with no model calls', async () => {
    const user = userEvent.setup();
    const { client } = renderApp();
    await user.click(await screen.findByRole('button', { name: 'See an example result' }));

    expect(await heading('How Nano did')).toBeInTheDocument();
    expect(screen.getByText('Recorded on Chrome 158 · 29 Nov 2026')).toBeInTheDocument();
    expect(screen.getByText('replay')).toBeInTheDocument();
    expect(document.querySelector('[data-verdict]')).toHaveAttribute('data-verdict', 'BORDERLINE');
    expect(client.counts()).toEqual({ nano: 0, cloud: 0 });
    expect(addressStep()).toBe('results');
  });

  it('"Test my own prompt" goes to Set up', async () => {
    const user = userEvent.setup();
    renderApp();
    await user.click(await screen.findByRole('button', { name: 'Test my own prompt' }));
    expect(await heading('Choose what to test')).toBeInTheDocument();
    expect(addressStep()).toBe('setup');
  });

  it('the step bar is not shown on the welcome screen', async () => {
    renderApp();
    await screen.findByRole('heading', { level: 1 });
    expect(screen.queryByRole('navigation', { name: 'Steps' })).not.toBeInTheDocument();
  });
});

describe('Back and Next', () => {
  it('every step has a Back button, and each Next button goes to the next step in order', async () => {
    const user = userEvent.setup();
    renderApp({ step: 'setup' });
    await heading('Choose what to test');
    expect(screen.getByRole('button', { name: 'Back' })).toBeEnabled();

    await user.click(screen.getByRole('button', { name: 'Next: Run' }));
    await heading('Run the test');
    expect(screen.getByRole('button', { name: 'Back' })).toBeEnabled();
    await user.click(screen.getByRole('button', { name: 'Back' }));
    await heading('Choose what to test');

    await user.click(screen.getByRole('button', { name: 'Next: Run' }));
    await user.click(screen.getByRole('button', { name: 'Back' }));
    await user.click(screen.getByRole('button', { name: 'Back' }));
    expect(await screen.findByRole('heading', { level: 1, name: /good enough for your prompt/ })).toBeInTheDocument();
  });

  it('walks Results, Fix and Use it with Next and Back, and Start over returns to the welcome screen', async () => {
    const user = userEvent.setup();
    renderApp({ step: 'results' });
    await heading('How Nano did');
    expect(screen.getByRole('button', { name: 'Back' })).toBeEnabled();

    await user.click(screen.getByRole('button', { name: 'Next: Fix' }));
    await heading('Fix the prompt');
    expect(screen.getByRole('button', { name: 'Back' })).toBeEnabled();
    // Skipping the fix is allowed.
    await user.click(screen.getByRole('button', { name: 'Skip' }));
    await heading('Use it in your app');
    expect(screen.getByLabelText('Code snippet')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Back' }));
    await heading('Fix the prompt');
    await user.click(screen.getByRole('button', { name: 'Skip' }));

    await user.click(screen.getByRole('button', { name: 'Start over' }));
    expect(await screen.findByRole('button', { name: 'See an example result' })).toBeInTheDocument();
    expect(addressStep()).toBeNull();
  });

  it('on Run, Next is open for the recorded sample, disabled during a live run, and open again once it is done', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const user = userEvent.setup({ advanceTimers: (ms) => vi.advanceTimersByTime(ms) });
    renderApp({ step: 'run' });
    await runReady();
    expect(screen.getByRole('button', { name: 'Next: Results' })).toBeEnabled();

    await user.click(screen.getByRole('button', { name: 'Run live' }));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2000);
    });
    expect(screen.getByRole('button', { name: 'Next: Results' })).toBeDisabled();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(40_000);
    });
    expect(screen.getByRole('button', { name: 'Next: Results' })).toBeEnabled();
  });

  it('on Set up, Next is disabled with the reason written beside it when the suite cannot run', async () => {
    const user = userEvent.setup();
    renderApp({ step: 'setup' });
    await user.click(await screen.findByRole('button', { name: 'New suite…' }));
    await user.keyboard('{Escape}');
    const next = await screen.findByRole('button', { name: 'Next: Run' });
    expect(next).toBeDisabled();
    expect(screen.getByText(/Next is disabled:/)).toBeInTheDocument();
    expect(next).toHaveAccessibleDescription(/Next is disabled/);
  });
});

describe('step bar', () => {
  it('AC-40: on Set up with a recorded sample chosen, Run and Results are open and Fix and Use it are not', async () => {
    renderApp({ step: 'setup' });
    await heading('Choose what to test');
    expect(currentStep()).toContain('Set up');
    expect(stepBar().querySelectorAll('[aria-current]')).toHaveLength(1);
    for (const name of [/Set up/, /Run/, /Results/]) expect(step(name)).toBeEnabled();
    for (const name of [/Fix/, /Use it/]) expect(step(name)).toBeDisabled();
  });

  it('on Set up with a new, empty suite, only Set up is open', async () => {
    const user = userEvent.setup();
    renderApp({ step: 'setup' });
    await user.click(await screen.findByRole('button', { name: 'New suite…' }));
    await user.keyboard('{Escape}');
    await heading('Choose what to test');
    expect(step(/Set up/)).toBeEnabled();
    for (const name of [/Run/, /Results/, /Fix/, /Use it/]) expect(step(name)).toBeDisabled();
  });

  it('on Results the earlier steps can be opened, later ones cannot, and a visited step stays open', async () => {
    const user = userEvent.setup();
    renderApp({ step: 'results' });
    await heading('How Nano did');
    expect(step(/Results/)).toHaveAttribute('aria-current', 'step');
    expect(step('Set up, done')).toBeEnabled();
    expect(step('Run, done')).toBeEnabled();
    expect(step(/Fix/)).toBeDisabled();
    expect(step(/Use it/)).toBeDisabled();

    await user.click(step('Set up, done'));
    await heading('Choose what to test');
    expect(addressStep()).toBe('setup');
    // Results was already visited, so it can be opened again; steps never reached stay disabled.
    expect(step(/Results/)).toBeEnabled();
    expect(step(/Fix/)).toBeDisabled();
    await user.click(step(/Results/));
    await heading('How Nano did');
  });

  it('opens the next step once it has been reached with Next', async () => {
    const user = userEvent.setup();
    renderApp({ step: 'results' });
    await heading('How Nano did');
    await user.click(screen.getByRole('button', { name: 'Next: Fix' }));
    await heading('Fix the prompt');
    expect(step(/Use it/)).toBeDisabled();
    await user.click(step('Results, done'));
    await heading('How Nano did');
    expect(step(/Fix/)).toBeEnabled();
  });

  it('works from the keyboard: a done step takes focus and Enter opens it', async () => {
    const user = userEvent.setup();
    renderApp({ step: 'results' });
    await heading('How Nano did');
    const setUp = step('Set up, done');
    setUp.focus();
    expect(setUp).toHaveFocus();
    await user.keyboard('{Enter}');
    expect(await heading('Choose what to test')).toBeInTheDocument();
  });
});

describe('deep links: ?step=', () => {
  it.each([
    ['setup', 'Choose what to test'],
    ['run', 'Run the test'],
    ['results', 'How Nano did'],
    ['fix', 'Fix the prompt'],
    ['use', 'Use it in your app'],
  ])('?step=%s opens "%s" directly, with the recorded sample loaded', async (id, title) => {
    renderApp({ step: id });
    expect(await heading(title)).toBeInTheDocument();
  });

  it('an unknown step falls back to the welcome screen', async () => {
    renderApp({ step: 'checkout' });
    expect(await screen.findByRole('heading', { level: 1, name: /good enough for your prompt/ })).toBeInTheDocument();
    expect(screen.queryByRole('navigation', { name: 'Steps' })).not.toBeInTheDocument();
  });

  it('a screen with nothing to show says what is missing and offers the first action', async () => {
    const user = userEvent.setup();
    renderApp({ step: 'setup' });
    await user.click(await screen.findByRole('button', { name: 'New suite…' }));
    await user.keyboard('{Escape}');
    window.history.pushState(null, '', '/?step=results');
    act(() => {
      fireEvent(window, new PopStateEvent('popstate'));
    });
    expect(await screen.findByText('No results to show')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Go to Run' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Next: Fix' })).toBeDisabled();
  });

  it('?scenario= and ?step= combine: the quota scenario on Run with autorun runs and shows the limit message', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const { client } = renderApp({ scenario: 'quota', step: 'run', autorun: true });
    await heading('Run the test');
    await act(async () => {
      await vi.advanceTimersByTimeAsync(40_000);
    });
    expect(client.counts().cloud).toBe(3);
    expect(screen.getAllByText('Cloud limit reached, try again in a minute').length).toBeGreaterThan(0);
    expect(addressStep()).toBeNull();
  });

  it('moving between screens updates the address and keeps the other parameters', async () => {
    window.history.replaceState(null, '', '/?scenario=mixed&autorun=1');
    const user = userEvent.setup();
    renderApp();
    await user.click(await screen.findByRole('button', { name: 'Test my own prompt' }));
    await waitFor(() => expect(addressStep()).toBe('setup'));
    expect(new URLSearchParams(window.location.search).get('scenario')).toBe('mixed');
    expect(new URLSearchParams(window.location.search).has('autorun')).toBe(false);
  });

  it("the browser's Back button returns to the previous screen", async () => {
    const user = userEvent.setup();
    renderApp();
    await user.click(await screen.findByRole('button', { name: 'See an example result' }));
    await heading('How Nano did');
    act(() => window.history.back());
    expect(await screen.findByRole('heading', { level: 1, name: /good enough for your prompt/ })).toBeInTheDocument();
  });
});

describe('screen transition and focus', () => {
  it('moves focus to the new screen heading when the screen changes, but not on first load', async () => {
    const user = userEvent.setup();
    renderApp();
    const first = await screen.findByRole('heading', { level: 1 });
    expect(first).not.toHaveFocus();

    await user.click(screen.getByRole('button', { name: 'Test my own prompt' }));
    expect(await heading('Choose what to test')).toHaveFocus();

    await user.click(screen.getByRole('button', { name: 'Next: Run' }));
    expect(await heading('Run the test')).toHaveFocus();

    await user.click(screen.getByRole('button', { name: 'Back' }));
    expect(await heading('Choose what to test')).toHaveFocus();
  });

  it('marks the direction of travel so the screen slides in from the matching side', async () => {
    const user = userEvent.setup();
    renderApp({ step: 'setup' });
    await heading('Choose what to test');
    await user.click(screen.getByRole('button', { name: 'Next: Run' }));
    await heading('Run the test');
    expect(document.querySelector('[data-screen="run"]')).toHaveAttribute('data-dir', 'forward');
    await user.click(screen.getByRole('button', { name: 'Back' }));
    await heading('Choose what to test');
    expect(document.querySelector('[data-screen="setup"]')).toHaveAttribute('data-dir', 'back');
  });

  it('names the screen in the tab title', async () => {
    const user = userEvent.setup();
    renderApp();
    await screen.findByRole('heading', { level: 1 });
    await user.click(screen.getByRole('button', { name: 'See an example result' }));
    await heading('How Nano did');
    expect(document.title).toBe('Results · NanoFit');
  });
});

describe('details on the results screen', () => {
  it('keeps passed cases, latency and the measuring method behind Details toggles, closed at first', async () => {
    const user = userEvent.setup();
    renderApp({ step: 'results' });
    await heading('How Nano did');
    for (const name of [/Passed \(6\)/, 'Latency details', 'How this was measured']) {
      const toggle = screen.getByRole('button', { name });
      expect(toggle).toHaveAttribute('aria-expanded', 'false');
    }
    const latency = screen.getByRole('button', { name: 'Latency details' });
    await user.click(latency);
    expect(latency).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getAllByText(/Median/).length).toBe(2);
    await user.click(screen.getByRole('button', { name: 'How this was measured' }));
    expect(screen.getByText('Verdict rule')).toBeVisible();
  });
});
