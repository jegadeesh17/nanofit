import { screen, waitFor, within } from '@testing-library/react';
import type userEvent from '@testing-library/user-event';
import { expect } from 'vitest';

/** Waits until the first Nano status has arrived, which is when a run can start. */
export const runReady = () => waitFor(() => expect(screen.getByRole('button', { name: 'Run live' })).toBeEnabled());
export const fixReady = () => waitFor(() => expect(screen.getByRole('button', { name: 'Suggest a fix' })).toBeEnabled());

export const verdictText = () => document.querySelector('[data-verdict]')?.textContent ?? '';

/**
 * Runs the suite live on the scripted model through the step bar and lets it finish, so the results are measured on
 * this device and a fix can be suggested; a recorded sample alone cannot (AC-31). Leaves the Run screen open.
 */
export async function runLive(user: ReturnType<typeof userEvent.setup>, advance: (ms: number) => Promise<void>) {
  await user.click(within(screen.getByRole('navigation', { name: 'Steps' })).getByRole('button', { name: /Run/ }));
  await runReady();
  await user.click(screen.getByRole('button', { name: 'Run live' }));
  await advance(40_000);
  await screen.findByRole('button', { name: 'Run again' });
}

/** A live run as above, then on through Results to the Fix screen with "Suggest a fix" ready. */
export async function runLiveThenFix(user: ReturnType<typeof userEvent.setup>, advance: (ms: number) => Promise<void>) {
  await runLive(user, advance);
  await user.click(screen.getByRole('button', { name: 'Next: Results' }));
  await user.click(screen.getByRole('button', { name: 'Next: Fix' }));
  await fixReady();
}
