import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CaseOutput } from '../models/types';
import type { CaseRowData } from '../run/view';
import { CaseRow } from './CaseRow';

const output = (text: string): CaseOutput => ({ status: 'ok', text, parsed: undefined, latencyMs: 900, source: 'in_cloud' });

const row: CaseRowData = {
  index: 2,
  input: 'My card was declined and I am locked out',
  expected: 'billing',
  nano: { mark: 'fail', output: output('bug') },
  cloud: { mark: 'pass', output: output('billing') },
};

let observers: Array<() => void> = [];
let scrollHeight = 100;
let clientHeight = 100;
let scrollTop = 0;

beforeEach(() => {
  observers = [];
  scrollHeight = 100;
  clientHeight = 100;
  scrollTop = 0;
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(private readonly callback: () => void) {}
      observe() {
        observers.push(this.callback);
      }
      disconnect() {}
    },
  );
  vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockImplementation(() => scrollHeight);
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockImplementation(() => clientHeight);
  vi.spyOn(HTMLElement.prototype, 'scrollTop', 'get').mockImplementation(() => scrollTop);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

async function open() {
  const user = userEvent.setup();
  render(<CaseRow row={row} nanoHelp={null} cloudModel="gemini-3.5-flash-lite" />);
  await user.click(screen.getByRole('button', { name: /Case 3/ }));
  return user;
}

describe('an open case: the answer panes', () => {
  it('names each pane by side and case, and puts it in the tab order', async () => {
    await open();
    const nano = screen.getByRole('group', { name: 'On-device answer, case 3' });
    const cloud = screen.getByRole('group', { name: 'Cloud answer, case 3' });
    expect(nano).toHaveTextContent('bug');
    expect(cloud).toHaveTextContent('billing');
    expect(nano).toHaveAttribute('tabindex', '0');
    expect(cloud).toHaveAttribute('tabindex', '0');
  });

  it('says nothing about scrolling while the whole answer fits', async () => {
    await open();
    expect(screen.queryByText('Scroll for the rest of this answer')).not.toBeInTheDocument();
    expect(screen.getByRole('group', { name: 'Cloud answer, case 3' })).toHaveAttribute('data-more', 'false');
  });

  it('shows a cue while more of a long answer is below the pane, and drops it at the end', async () => {
    await open();
    scrollHeight = 400;
    clientHeight = 224;
    act(() => observers.forEach((notify) => notify()));
    expect(screen.getAllByText('Scroll for the rest of this answer')).toHaveLength(2);
    expect(screen.getByRole('group', { name: 'Cloud answer, case 3' })).toHaveAttribute('data-more', 'true');

    scrollTop = 176;
    act(() => {
      screen.getByRole('group', { name: 'Cloud answer, case 3' }).dispatchEvent(new Event('scroll'));
    });
    expect(screen.getAllByText('Scroll for the rest of this answer')).toHaveLength(1);
    expect(screen.getByRole('group', { name: 'Cloud answer, case 3' })).toHaveAttribute('data-more', 'false');
  });
});
