import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CONFIG } from './config';
import { verdictText } from './test/helpers';
import { renderApp } from './test/harness';

beforeEach(() => localStorage.clear());
afterEach(() => vi.useRealTimers());

describe('results screen: recorded replay', () => {
  it('AC-40, AC-41, AC-42: shows the recorded verdict and label with zero model calls', async () => {
    const { client } = renderApp({ step: 'results' });
    expect(await screen.findByText('Recorded on Chrome 158 · 29 Nov 2026')).toBeInTheDocument();
    expect(screen.getByText('replay')).toBeInTheDocument();
    expect(document.querySelector('[data-verdict]')).toHaveAttribute('data-verdict', 'BORDERLINE');
    expect(verdictText()).toContain('Nano passed 75% (cloud 88%)');
    expect(verdictText()).toContain('Based on 8 cases; answers can vary between runs, so treat as a hint, not a benchmark');
    expect(client.counts()).toEqual({ nano: 0, cloud: 0 });
    expect(screen.getByRole('button', { name: 'Next: Fix' })).toBeEnabled();
  });

  it('lists the failed cases under "Cases Nano got wrong" and keeps Passed collapsed', async () => {
    renderApp({ step: 'results' });
    const opp = await screen.findByRole('region', { name: /Cases Nano got wrong/ });
    expect(within(opp).getByText('2 cases failed on-device')).toBeInTheDocument();
    expect(within(opp).getAllByRole('listitem')).toHaveLength(2);
    const passed = screen.getByRole('button', { name: /Passed \(6\)/ });
    expect(passed).toHaveAttribute('aria-expanded', 'false');
  });

  it('AC-21: expanding a failed case shows input, expected, and both answers side by side', async () => {
    const user = userEvent.setup();
    renderApp({ step: 'results' });
    await user.click(await screen.findByRole('button', { name: /Case 5/ }));
    const row = document.querySelector('[data-case="5"]') as HTMLElement;
    expect(within(row).getByText('Input')).toBeVisible();
    expect(within(row).getByText('Expected')).toBeVisible();
    expect(within(row).getByText('{"category": "bug"}')).toBeVisible();
    expect(row.querySelector('[data-side="On-device"]')).not.toBeNull();
    expect(row.querySelector('[data-side="Cloud"]')).not.toBeNull();
  });

  it('AC-41: shows the recorded Chrome version and date on a recorded sample, and no synthetic label', async () => {
    renderApp({ sample: 'receipt-extract', step: 'results' });
    expect(await screen.findByText('Recorded on Chrome 158 · 29 Nov 2026')).toBeInTheDocument();
    expect(screen.queryByText(/Synthetic demo data/)).not.toBeInTheDocument();
    expect(screen.queryByText(/were not produced by any model/)).not.toBeInTheDocument();
  });

  it('status is never colour-only: every mark and score band has a shape and a text label', async () => {
    const user = userEvent.setup();
    renderApp({ step: 'results' });
    await user.click(await screen.findByRole('button', { name: /Passed \(6\)/ }));
    const marks = [...document.querySelectorAll('[data-mark], [data-band]')];
    expect(marks.length).toBeGreaterThan(10);
    for (const m of marks) {
      expect(m.querySelector('svg')).not.toBeNull();
      expect((m.textContent ?? '').trim().length).toBeGreaterThan(2);
    }
    const labels = new Set(marks.map((m) => m.textContent?.trim()));
    expect(labels).toContain('Pass');
    expect(labels).toContain('Fail');
    expect(labels).toContain('Borderline');
  });
});

describe('Nano status chip', () => {
  it('AC-1: ready', async () => {
    renderApp({ device: 'ready' });
    const chip = await screen.findByRole('status', { name: 'Gemini Nano status' });
    await waitFor(() => expect(chip).toHaveTextContent('Ready'));
  });

  it('AC-2 and AC-3: needs download, then progress, then ready', async () => {
    const user = userEvent.setup();
    renderApp({ device: 'downloadable' });
    const chip = await screen.findByRole('status', { name: 'Gemini Nano status' });
    await waitFor(() => expect(chip).toHaveTextContent('Needs download'));
    await user.click(within(chip).getByRole('button', { name: 'Download model' }));
    await waitFor(() => expect(chip).toHaveTextContent('Ready'));
  });

  it('AC-4: not available shows the reason and a link to enable instructions', async () => {
    renderApp({ device: 'no-api' });
    const chip = await screen.findByRole('status', { name: 'Gemini Nano status' });
    await waitFor(() => expect(chip).toHaveTextContent('Not available'));
    expect(screen.getByText(/no on-device model API/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'How to enable Nano' })).toHaveAttribute('href', CONFIG.nanoHelpUrl);
  });

  it('AC-44: with Nano unavailable the recorded Nano results are still shown with the replay label', async () => {
    renderApp({ scenario: 'nano-unavailable', step: 'results' });
    expect(await screen.findByText('Recorded on Chrome 158 · 29 Nov 2026')).toBeInTheDocument();
    expect(document.querySelector('[data-verdict]')).toHaveAttribute('data-verdict', 'BORDERLINE');
  });
});

describe('Suggest a fix availability', () => {
  it('AC-31: disabled with a reason when Nano is not available', async () => {
    renderApp({ scenario: 'nano-unavailable', step: 'fix' });
    const fix = await screen.findByRole('button', { name: 'Suggest a fix' });
    expect(fix).toBeDisabled();
    expect(screen.getByText('Nano is not available on this device.', { selector: 'p#fix-hint' })).toBeInTheDocument();
  });

  it('AC-62: disabled with "Needs a connection" while offline', async () => {
    renderApp({ scenario: 'offline', step: 'fix' });
    const fix = await screen.findByRole('button', { name: 'Suggest a fix' });
    await waitFor(() => expect(fix).toBeDisabled());
    expect(screen.getByText('Needs a connection.')).toBeInTheDocument();
  });

  it('AC-31: on a replayed sample it is disabled and says to run live first, so before and after come from the same device', async () => {
    renderApp({ step: 'fix' });
    const fix = await screen.findByRole('button', { name: 'Suggest a fix' });
    expect(fix).toBeDisabled();
    expect(screen.getByText('Run live first, so before and after are measured on this device.', { selector: 'p#fix-hint' })).toBeInTheDocument();
    expect(fix).toHaveAccessibleDescription('Run live first, so before and after are measured on this device.');
    expect(document.querySelector('[data-fix]')).toBeNull();
  });

  it('AC-27: a borderline verdict points to the fix, and the Fix screen shows it with the reason it waits for a live run', async () => {
    const user = userEvent.setup();
    renderApp({ step: 'results' });
    expect(await screen.findByText(/Try Suggest a fix/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Next: Fix' }));
    expect(screen.getByText('Nano got 2 of 8 cases wrong.')).toBeInTheDocument();
    expect(await screen.findByText('Run live first, so before and after are measured on this device.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Suggest a fix' })).toBeDisabled();
  });
});

describe('copy the snippet', () => {
  it('AC-37, AC-38, AC-39: copies exactly the displayed snippet and confirms', async () => {
    const user = userEvent.setup();
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    renderApp({ step: 'use' });
    const code = await screen.findByLabelText('Code snippet');
    expect(screen.getByText('PREFER_IN_CLOUD', { selector: 'p' })).toBeInTheDocument();
    expect(code.textContent).toContain('InferenceMode.PREFER_IN_CLOUD');
    expect(code.textContent).toContain('// On-device accuracy was borderline');
    expect(code.textContent).toContain("model: 'gemini-3.5-flash-lite'");
    await user.click(screen.getByRole('button', { name: 'Copy code' }));
    expect(writeText).toHaveBeenCalledWith(code.textContent);
    expect(await screen.findByText('Copied')).toBeInTheDocument();
  });
});

