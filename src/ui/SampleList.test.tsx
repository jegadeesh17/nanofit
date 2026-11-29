import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { listSamples } from '../samples';
import { SampleList, type SuiteOption } from './SampleList';
import { VERDICT_TEXT } from './VerdictBlock';

const sampleOptions = (): SuiteOption[] =>
  listSamples().map((s) => ({ value: s.id, label: s.name, taskType: s.taskType, verdict: VERDICT_TEXT[s.verdict] }));

const withOwn = (): SuiteOption[] => [
  ...sampleOptions(),
  { value: 'draft', label: 'My support tickets' },
];

const first = () => (sampleOptions()[0] as SuiteOption).value;

describe('SampleList', () => {
  it('AC-87 is a group named "Start from a sample" with one radio per option, in the order given', () => {
    const options = withOwn();
    render(<SampleList legend="Start from a sample" options={options} selected={first()} onSelect={() => {}} />);
    const group = screen.getByRole('group', { name: 'Start from a sample' });
    const radios = within(group).getAllByRole('radio');
    expect(radios.map((r) => (r as HTMLInputElement).value)).toEqual(options.map((o) => o.value));
    expect(radios.map((r) => r.getAttribute('name'))).toEqual(options.map(() => radios[0]?.getAttribute('name')));
  });

  it('AC-87 shows the name, task type and recorded verdict on every sample row', () => {
    render(<SampleList legend="Start from a sample" options={withOwn()} selected={first()} onSelect={() => {}} />);
    for (const s of listSamples()) {
      const radio = screen.getByRole('radio', { name: s.name });
      const row = radio.closest('label') as HTMLElement;
      expect(within(row).getAllByText(s.name).length).toBeGreaterThan(0);
      expect(within(row).getAllByText(s.taskType).length).toBeGreaterThan(0);
      expect(within(row).getByText(VERDICT_TEXT[s.verdict])).toBeInTheDocument();
      expect(radio).toHaveAccessibleDescription(`${s.taskType} Recorded verdict: ${VERDICT_TEXT[s.verdict]}`);
    }
  });

  it('AC-5 lists the saved suite as a plain row with no task type or verdict, and has no "New suite" radio', () => {
    render(<SampleList legend="Start from a sample" options={withOwn()} selected={first()} onSelect={() => {}} />);
    const row = screen.getByRole('radio', { name: 'My support tickets' }).closest('label') as HTMLElement;
    expect(row.textContent).toBe('My support tickets');
    expect(screen.getByRole('radio', { name: 'My support tickets' })).not.toHaveAccessibleDescription();
    expect(screen.queryByRole('radio', { name: 'New suite…' })).not.toBeInTheDocument();
  });

  it('marks exactly the selected option as checked', () => {
    const options = withOwn();
    const chosen = options[options.length - 2] as SuiteOption;
    render(<SampleList legend="Start from a sample" options={options} selected={chosen.value} onSelect={() => {}} />);
    const checked = screen.getAllByRole('radio').filter((r) => (r as HTMLInputElement).checked);
    expect(checked).toHaveLength(1);
    expect(checked[0]).toHaveAccessibleName(chosen.label);
  });

  it('calls onSelect with the value when a row is clicked, by its label text or its radio', async () => {
    const user = userEvent.setup();
    const onSelect = vi.fn();
    const options = withOwn();
    render(<SampleList legend="Start from a sample" options={options} selected={first()} onSelect={onSelect} />);
    await user.click(screen.getByText((options[1] as SuiteOption).label));
    await user.click(screen.getByRole('radio', { name: 'My support tickets' }));
    expect(onSelect.mock.calls).toEqual([[(options[1] as SuiteOption).value], ['draft']]);
  });

  it('does not call onSelect when the chosen row is clicked again', async () => {
    const user = userEvent.setup();
    const onSelect = vi.fn();
    const options = sampleOptions();
    render(<SampleList legend="Start from a sample" options={options} selected={first()} onSelect={onSelect} />);
    await user.click(screen.getByRole('radio', { name: (options[0] as SuiteOption).label }));
    expect(onSelect).not.toHaveBeenCalled();
  });

  it('moves the choice with the arrow keys, like any native radio group', async () => {
    const user = userEvent.setup();
    const onSelect = vi.fn();
    const options = sampleOptions();
    render(<SampleList legend="Start from a sample" options={options} selected={first()} onSelect={onSelect} />);
    screen.getByRole('radio', { name: (options[0] as SuiteOption).label }).focus();
    await user.keyboard('{ArrowDown}');
    expect(onSelect).toHaveBeenCalledWith((options[1] as SuiteOption).value);
  });

  it('AC-5 arrow keys past either end wrap to another listed sample', async () => {
    const user = userEvent.setup();
    const onSelect = vi.fn();
    const options = sampleOptions();
    const values = options.map((o) => o.value);
    const { rerender } = render(<SampleList legend="Start from a sample" options={options} selected={first()} onSelect={onSelect} />);
    const radios = screen.getAllByRole('radio');
    radios[0]?.focus();
    await user.keyboard('{ArrowUp}');
    expect(onSelect).toHaveBeenLastCalledWith(values[values.length - 1]);

    const lastValue = values[values.length - 1] as string;
    rerender(<SampleList legend="Start from a sample" options={options} selected={lastValue} onSelect={onSelect} />);
    radios[radios.length - 1]?.focus();
    await user.keyboard('{ArrowDown}');
    expect(onSelect).toHaveBeenLastCalledWith(values[0]);
    expect(onSelect).toHaveBeenCalledTimes(2);
  });

  it('still renders a group with no rows when given no options', () => {
    render(<SampleList legend="Start from a sample" options={[]} selected="" onSelect={() => {}} />);
    expect(screen.getByRole('group', { name: 'Start from a sample' })).toBeInTheDocument();
    expect(screen.queryAllByRole('radio')).toHaveLength(0);
  });
});
