import { screen, waitFor } from '@testing-library/react';
import { expect } from 'vitest';

/** Waits until the first Nano status has arrived, which is when a run can start. */
export const runReady = () => waitFor(() => expect(screen.getByRole('button', { name: 'Run live' })).toBeEnabled());
export const fixReady = () => waitFor(() => expect(screen.getByRole('button', { name: 'Suggest a fix' })).toBeEnabled());

export const verdictText = () => document.querySelector('[data-verdict]')?.textContent ?? '';
