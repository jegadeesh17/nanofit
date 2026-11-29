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
