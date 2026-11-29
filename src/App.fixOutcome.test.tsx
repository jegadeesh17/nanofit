import { act, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fixReady } from './test/helpers';
import { renderApp } from './test/harness';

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

/** Suggests a fix on the recorded support-ticket suite and re-runs Nano until the re-run is graded. */
async function rerunGraded(user: ReturnType<typeof userEvent.setup>) {
  renderApp({ scenario: 'fix-improves', step: 'fix' });
  await fixReady();
  await user.click(screen.getByRole('button', { name: 'Suggest a fix' }));
  await advance(5000);
  await user.click(screen.getByRole('button', { name: 'Re-run on Nano' }));
  await advance(30_000);
  expect(screen.getByRole('button', { name: 'Keep new prompt' })).toBeEnabled();
  return document.querySelector('[data-fix]') as HTMLElement;
}

const gauge = (name: 'ON-DEVICE' | 'CLOUD') => screen.getByLabelText(`${name} gauge`);

describe('the per-case list agrees with the before and after Nano scores (AC-34, AC-35)', () => {
  it('the number of cases that passed before and after matches the percentages shown in the comparison', async () => {
    const user = setup();
    const panel = await rerunGraded(user);
    const items = within(within(panel).getByRole('list', { name: 'Per case' })).getAllByRole('listitem');
    const total = items.length;
    const passedBefore = items.filter((item) => /: pass → /.test(item.textContent ?? '')).length;
    const passedAfter = items.filter((item) => /→ pass$/.test(item.textContent ?? '')).length;

    // The comparison shows the Nano score before and after the re-run; the list must count the same cases.
    expect(within(panel).getByText('On-device score, same cases')).toBeInTheDocument();
    expect(Math.round((passedBefore / total) * 100)).toBe(75);
    expect(Math.round((passedAfter / total) * 100)).toBe(100);
    expect(within(panel).getByText('75%')).toBeInTheDocument();
    expect(within(panel).getByText('100%')).toBeInTheDocument();
  });

  it('a case that did not pass before and passes after is the only kind of change the list shows as changed', async () => {
    const user = setup();
    const panel = await rerunGraded(user);
    const items = within(within(panel).getByRole('list', { name: 'Per case' })).getAllByRole('listitem');
    const changed = items.filter((item) => item.hasAttribute('data-changed'));
    expect(changed.length).toBe(2);
    for (const item of changed) expect(item.textContent).toMatch(/: fail → pass$/);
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
