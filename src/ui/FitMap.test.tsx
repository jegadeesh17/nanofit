import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { fitMapGroups, fitMapRows } from '../samples/fitMap';
import { FitMap, FitMapLink } from './FitMap';
import { VERDICT_TEXT } from './VerdictBlock';

const groups = () => fitMapGroups();

describe('FitMap', () => {
  it('AC-106: is a table with a caption and plain-text column headers', () => {
    render(<FitMap groups={groups()} onOpen={() => {}} />);
    const table = screen.getByRole('table');
    expect(within(table).getByText(/Recorded Nano and cloud scores/)).toBeInTheDocument();
    expect(table).toHaveAccessibleName(/Nano and cloud scores/);
    const headers = within(table).getAllByRole('columnheader').map((h) => h.textContent);
    expect(headers).toEqual(['Sample', 'Task type', 'Nano', 'Cloud', 'Gap', 'Verdict', 'Action']);
  });

  it('AC-100, AC-106: each group has a header row naming the group and its count, in verdict order', () => {
    const g = groups();
    render(<FitMap groups={g} onOpen={() => {}} />);
    const headers = screen.getAllByRole('rowheader').filter((h) => h.getAttribute('scope') === 'rowgroup');
    expect(headers.map((h) => h.textContent)).toEqual(
      g.map((x) => `${x.heading} (${x.rows.length} ${x.rows.length === 1 ? 'sample' : 'samples'})`),
    );
    expect(headers.map((h) => h.textContent).join(' ')).toMatch(/^Nano is good enough .*Borderline .*Use the cloud/);
  });

  it('AC-100: shows "1 sample" for a group of one and a count of 0 for an empty group', () => {
    const [first] = fitMapRows();
    if (!first) throw new Error('no rows');
    render(
      <FitMap
        groups={fitMapGroups([{ ...first, verdict: 'BORDERLINE' }])}
        onOpen={() => {}}
      />,
    );
    expect(screen.getByRole('rowheader', { name: 'Nano is good enough (0 samples)' })).toBeInTheDocument();
    expect(screen.getByRole('rowheader', { name: 'Borderline (1 sample)' })).toBeInTheDocument();
    expect(screen.getByRole('rowheader', { name: 'Use the cloud (0 samples)' })).toBeInTheDocument();
  });

  it('AC-98: has one row per sample with its name, task type, scores, gap and verdict', () => {
    render(<FitMap groups={groups()} onOpen={() => {}} />);
    const rows = fitMapRows();
    expect(screen.getAllByRole('button', { name: /^Open result: / })).toHaveLength(10);
    for (const r of rows) {
      const row = screen.getByRole('rowheader', { name: r.name }).closest('tr') as HTMLElement;
      const cells = within(row).getAllByRole('cell');
      expect(cells[0]).toHaveTextContent(r.taskType);
      expect(cells[1]).toHaveTextContent(`${r.nanoScore}%`);
      expect(cells[2]).toHaveTextContent(`${r.cloudScore}%`);
      expect(cells[3]).toHaveTextContent(r.gapLabel);
      expect(within(row).getByText(VERDICT_TEXT[r.verdict])).toBeInTheDocument();
    }
  });

  it('AC-99, AC-106: every bar is hidden from assistive technology, so a score reads as its number', () => {
    const { container } = render(<FitMap groups={groups()} onOpen={() => {}} />);
    const bars = container.querySelectorAll('[aria-hidden="true"]');
    expect(bars).toHaveLength(20);
    for (const bar of bars) expect(bar.textContent).toBe('');
    const [first] = fitMapRows();
    if (!first) throw new Error('no rows');
    const row = screen.getByRole('rowheader', { name: first.name }).closest('tr') as HTMLElement;
    const cells = within(row).getAllByRole('cell');
    expect(cells[1]).toHaveTextContent(`${first.nanoScore}%`);
    expect(cells[1]).toHaveAccessibleName(`${first.nanoScore}%`);
  });

  it('AC-99: a bar is as wide as its score', () => {
    const { container } = render(<FitMap groups={groups()} onOpen={() => {}} />);
    const widths = [...container.querySelectorAll<HTMLElement>('[aria-hidden="true"] > span')].map((s) => s.style.width);
    const scores = groups().flatMap((g) => g.rows.flatMap((r) => [r.nanoScore, r.cloudScore]));
    expect(widths).toEqual(scores.map((s) => `${s}%`));
  });

  it('AC-106: each verdict is text, written out in full', () => {
    render(<FitMap groups={groups()} onOpen={() => {}} />);
    for (const r of fitMapRows()) {
      const row = screen.getByRole('rowheader', { name: r.name }).closest('tr') as HTMLElement;
      expect(row).toHaveTextContent(VERDICT_TEXT[r.verdict]);
    }
  });

  it('AC-101: clicking a column header leaves the row order unchanged', async () => {
    render(<FitMap groups={groups()} onOpen={() => {}} />);
    const order = () => screen.getAllByRole('button', { name: /^Open result: / }).map((b) => b.getAttribute('aria-label'));
    const before = order();
    for (const header of screen.getAllByRole('columnheader')) await userEvent.click(header);
    expect(order()).toEqual(before);
  });

  it('AC-101: offers no input, select, search or sort control, and no header is a button', () => {
    render(<FitMap groups={groups()} onOpen={() => {}} />);
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(screen.queryByRole('searchbox')).toBeNull();
    expect(screen.queryByRole('combobox')).toBeNull();
    expect(screen.queryByRole('checkbox')).toBeNull();
    for (const header of screen.getAllByRole('columnheader')) {
      expect(within(header).queryByRole('button')).toBeNull();
      expect(header).not.toHaveAttribute('aria-sort');
    }
    for (const b of screen.getAllByRole('button')) expect(b.getAttribute('aria-label')).toMatch(/^Open result: /);
  });

  it('AC-102: "Open result" calls onOpen with that sample', async () => {
    const onOpen = vi.fn();
    render(<FitMap groups={groups()} onOpen={onOpen} />);
    const target = fitMapRows()[3];
    if (!target) throw new Error('no row');
    await userEvent.click(screen.getByRole('button', { name: `Open result: ${target.name}` }));
    expect(onOpen).toHaveBeenCalledTimes(1);
    expect(onOpen).toHaveBeenCalledWith(target.id);
  });

  it('AC-102: with no rows at all it still shows the three group headers and no action', () => {
    render(<FitMap groups={fitMapGroups([])} onOpen={() => {}} />);
    expect(screen.getAllByRole('rowheader')).toHaveLength(3);
    expect(screen.queryByRole('button')).toBeNull();
  });
});

describe('FitMapLink', () => {
  it('AC-96: a plain click calls onOpen and does not follow the address', () => {
    const onOpen = vi.fn();
    render(<FitMapLink href="/?step=fitmap" onOpen={onOpen}>Compare all samples</FitMapLink>);
    const link = screen.getByRole('link', { name: 'Compare all samples' });
    expect(link).toHaveAttribute('href', '/?step=fitmap');
    expect(fireEvent.click(link)).toBe(false);
    expect(onOpen).toHaveBeenCalledTimes(1);
  });

  it('AC-96: a click with a modifier key, or a middle click, is left to the browser', () => {
    const onOpen = vi.fn();
    render(<FitMapLink href="/?step=fitmap" onOpen={onOpen}>Compare all samples</FitMapLink>);
    const link = screen.getByRole('link', { name: 'Compare all samples' });
    expect(fireEvent.click(link, { ctrlKey: true })).toBe(true);
    expect(fireEvent.click(link, { metaKey: true })).toBe(true);
    expect(fireEvent.click(link, { shiftKey: true })).toBe(true);
    expect(fireEvent.click(link, { button: 1 })).toBe(true);
    expect(onOpen).not.toHaveBeenCalled();
  });
});
