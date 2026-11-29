import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { HybridPanel } from './HybridPanel';

type Props = Parameters<typeof HybridPanel>[0];

const idle: Props = {
  modeLabel: 'PREFER_ON_DEVICE',
  disabledReason: null,
  running: false,
  rows: [],
  summary: null,
  quotaMessage: null,
  onStart: () => {},
};

const finished: Props = {
  ...idle,
  rows: [
    { input: 'Where is my invoice?', answer: 'billing', tag: 'On-device', word: null },
    { input: 'The export button does nothing', answer: 'bug', tag: 'On-device', word: null },
    { input: 'Can you add dark mode?', answer: 'feature', tag: 'Cloud fallback', word: null },
  ],
  summary: '2 of 3 answered on-device, 1 in the cloud',
};

const list = () => screen.getByRole('list');

describe('HybridPanel', () => {
  it('AC-67 shows the button and the note that nothing is graded', () => {
    render(<HybridPanel {...idle} />);
    expect(screen.getByRole('button', { name: 'Try it in hybrid mode' })).toBeEnabled();
    expect(screen.getByText(/checks where answers run, not whether they are right/i)).toBeInTheDocument();
    expect(screen.getByText(/nothing is graded/i)).toBeInTheDocument();
  });

  it('AC-68 names the mode used', () => {
    const { rerender } = render(<HybridPanel {...idle} />);
    expect(screen.getByText('PREFER_ON_DEVICE')).toBeInTheDocument();
    rerender(<HybridPanel {...idle} modeLabel="PREFER_IN_CLOUD" />);
    expect(screen.getByText('PREFER_IN_CLOUD')).toBeInTheDocument();
    expect(screen.queryByText('PREFER_ON_DEVICE')).not.toBeInTheDocument();
  });

  it('AC-71 shows each answer in a named, scrollable pane beside its tag, with a long input cut short', () => {
    const long = 'x'.repeat(300);
    render(<HybridPanel {...idle} rows={[{ input: long, answer: 'billing', tag: 'Cloud', word: null }, ...finished.rows]} />);
    const rows = within(list()).getAllByRole('listitem');
    expect(rows).toHaveLength(4);

    const first = rows[0] as HTMLElement;
    const pane = within(first).getByRole('group', { name: 'Answer, case 1' });
    expect(pane).toHaveTextContent('billing');
    expect(pane).toHaveAttribute('tabindex', '0');
    expect(within(first).getByText('Cloud')).toBeInTheDocument();
    expect(within(first).getByText(`${'x'.repeat(160)}…`)).toBeInTheDocument();
    expect(within(first).queryByText(long)).not.toBeInTheDocument();

    expect(within(rows[3] as HTMLElement).getByText('Cloud fallback')).toBeInTheDocument();
    expect(within(rows[1] as HTMLElement).getByText('On-device')).toBeInTheDocument();
  });

  it('AC-72 shows the "Source unknown" tag on an answer with no reported source', () => {
    render(<HybridPanel {...idle} rows={[{ input: 'Where is my invoice?', answer: 'billing', tag: 'Source unknown', word: null }]} />);
    const row = within(list()).getByRole('listitem');
    expect(within(row).getByText('Source unknown')).toBeInTheDocument();
    expect(within(row).getByRole('group', { name: 'Answer, case 1' })).toHaveTextContent('billing');
  });

  it('AC-73 puts the summary in a status region', () => {
    render(<HybridPanel {...finished} />);
    expect(screen.getByRole('status')).toHaveTextContent('2 of 3 answered on-device, 1 in the cloud');
  });

  it('AC-73 keeps the status region in place, empty, until there is a summary', () => {
    const { rerender } = render(<HybridPanel {...idle} running rows={finished.rows.map((r) => ({ ...r, answer: null, tag: null, word: 'Running' }))} />);
    expect(screen.getByRole('status')).toBeEmptyDOMElement();
    rerender(<HybridPanel {...finished} />);
    expect(screen.getByRole('status')).toHaveTextContent('2 of 3 answered on-device');
  });

  it('AC-74 shows no pass, fail, score or grade wording or mark in the rows or summary', () => {
    const { container } = render(
      <HybridPanel
        {...finished}
        rows={[...finished.rows, { input: 'Odd one', answer: '{"a":', tag: 'Source unknown', word: 'Invalid output' }, { input: 'Last one', answer: null, tag: null, word: 'Limit reached' }]}
        summary="2 of 5 answered on-device, 1 in the cloud, 1 source unknown, 1 not answered"
      />,
    );
    const text = `${list().textContent}${screen.getByRole('status').textContent}`;
    expect(text).not.toMatch(/\b(pass|fail|failed|score|grade|graded|correct|wrong)\b/i);
    expect(container.querySelector('[data-mark="pass"], [data-mark="fail"], [data-band]')).toBeNull();
  });

  it('AC-76 disables the button with its reason, linked by aria-describedby', () => {
    const onStart = vi.fn();
    render(<HybridPanel {...idle} disabledReason="Wait for the run to finish." onStart={onStart} />);
    const button = screen.getByRole('button', { name: 'Try it in hybrid mode' });
    expect(button).toBeDisabled();
    const reason = screen.getByText('Wait for the run to finish.');
    expect(button).toHaveAttribute('aria-describedby', reason.id);
    expect(reason.id).not.toBe('');
  });

  it('AC-76 leaves the button without a description when there is no reason', () => {
    render(<HybridPanel {...idle} />);
    expect(screen.getByRole('button', { name: 'Try it in hybrid mode' })).not.toHaveAttribute('aria-describedby');
  });

  it('AC-76 disables the button while a test is running', () => {
    render(<HybridPanel {...idle} running />);
    expect(screen.getByRole('button', { name: 'Try it in hybrid mode' })).toBeDisabled();
  });

  it('AC-79 shows the quota message and the words of the cases that stopped', () => {
    render(
      <HybridPanel
        {...idle}
        rows={[
          { input: 'Where is my invoice?', answer: 'billing', tag: 'Cloud', word: null },
          { input: 'The export button does nothing', answer: null, tag: null, word: 'Limit reached' },
        ]}
        quotaMessage="Cloud limit reached, try again in a minute"
        summary="0 of 2 answered on-device, 1 in the cloud, 1 not answered"
      />,
    );
    expect(screen.getByText('Cloud limit reached, try again in a minute')).toBeInTheDocument();
    const stopped = within(list()).getAllByRole('listitem')[1] as HTMLElement;
    expect(within(stopped).getByText('Limit reached')).toBeInTheDocument();
    expect(within(stopped).queryByRole('group')).not.toBeInTheDocument();
  });

  it('AC-83 keeps the source tag beside the cell word of an invalid answer', () => {
    render(<HybridPanel {...idle} rows={[{ input: 'Odd one', answer: '{"a":', tag: 'On-device', word: 'Invalid output' }]} />);
    const row = within(list()).getByRole('listitem');
    expect(within(row).getByText('On-device')).toBeInTheDocument();
    expect(within(row).getByText('Invalid output')).toBeInTheDocument();
  });

  it('says a case has not run when it has neither a tag nor a word', () => {
    render(<HybridPanel {...idle} rows={[{ input: 'Where is my invoice?', answer: null, tag: null, word: null }]} />);
    expect(within(list()).getByText('Not run yet')).toBeInTheDocument();
  });

  it('AC-67 calls onStart once per click on the enabled button', async () => {
    const onStart = vi.fn();
    render(<HybridPanel {...idle} onStart={onStart} />);
    await userEvent.click(screen.getByRole('button', { name: 'Try it in hybrid mode' }));
    expect(onStart).toHaveBeenCalledTimes(1);
  });

  it('does not call onStart from a disabled button', async () => {
    const onStart = vi.fn();
    render(<HybridPanel {...idle} disabledReason="Fix the suite first." onStart={onStart} />);
    await userEvent.click(screen.getByRole('button', { name: 'Try it in hybrid mode' }));
    expect(onStart).not.toHaveBeenCalled();
  });

  it('reads as one report for a finished PREFER_ON_DEVICE test with one fallback', () => {
    const { container } = render(<HybridPanel {...finished} />);
    expect(container.textContent).toBe(
      [
        'Check where answers run',
        'This test checks where answers run, not whether they are right. Nothing is graded, and your results stay as they are.',
        'Try it in hybrid mode',
        'Mode used PREFER_ON_DEVICE',
        '2 of 3 answered on-device, 1 in the cloud',
        'Case 1Where is my invoice?On-devicebilling',
        'Case 2The export button does nothingOn-devicebug',
        'Case 3Can you add dark mode?Cloud fallbackfeature',
      ].join(''),
    );
  });
});
