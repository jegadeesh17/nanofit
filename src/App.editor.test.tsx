import { fireEvent, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_SAMPLE_ID, listSamples, loadSample } from './samples';
import { saveDraft } from './storage';
import { renderApp } from './test/harness';
import { VERDICT_TEXT } from './ui/VerdictBlock';

beforeEach(() => localStorage.clear());
afterEach(() => vi.useRealTimers());

describe('suite editor', () => {
  async function openEditor() {
    const user = userEvent.setup();
    renderApp({ step: 'setup' });
    await user.click(await screen.findByRole('button', { name: 'Edit suite' }));
    const dialog = await screen.findByRole('dialog', { name: 'Edit suite' });
    return { user, dialog };
  }

  it('opens as a drawer over the report with a copy of the sample', async () => {
    const { dialog } = await openEditor();
    expect(within(dialog).getByText(/editing a copy of/)).toBeInTheDocument();
    expect((within(dialog).getByLabelText('Prompt') as HTMLTextAreaElement).value).toContain('Classify the customer support ticket');
    expect(within(dialog).getByText(/8 of 10/)).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Run live' })).toBeEnabled();
  });

  it('AC-50: an empty prompt disables Run and says the prompt is required', async () => {
    const { user, dialog } = await openEditor();
    await user.clear(within(dialog).getByLabelText('Prompt'));
    expect(within(dialog).getByRole('button', { name: 'Run live' })).toBeDisabled();
    expect(within(dialog).getAllByText('The prompt is required.').length).toBeGreaterThan(0);
  });

  it('AC-51 and AC-8: removing every case disables Run and says at least 1 case is required', async () => {
    const { user, dialog } = await openEditor();
    for (let i = 0; i < 8; i++) {
      await user.click(within(dialog).getAllByRole('button', { name: /Remove case/ })[0] as HTMLElement);
    }
    expect(within(dialog).getByText(/0 of 10/)).toBeInTheDocument();
    expect(within(dialog).getByText('At least 1 case is required.')).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Run live' })).toBeDisabled();
  });

  it('AC-53: an incomplete case is named in the reason', async () => {
    const { user, dialog } = await openEditor();
    await user.click(within(dialog).getByRole('button', { name: 'Add case' }));
    expect(within(dialog).getByText('Case 9 needs both an input and an expected answer.')).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Run live' })).toBeDisabled();
  });

  it('AC-6 and AC-7: Add case adds a row until 10, then is disabled', async () => {
    const { user, dialog } = await openEditor();
    const add = within(dialog).getByRole('button', { name: 'Add case' });
    await user.click(add);
    await user.click(add);
    expect(within(dialog).getByText(/10 of 10/)).toBeInTheDocument();
    expect(add).toBeDisabled();
  });

  it('AC-56: invalid schema text disables Run and says the schema is invalid', async () => {
    const { user, dialog } = await openEditor();
    const schema = within(dialog).getByLabelText('JSON schema (optional)');
    await user.clear(schema);
    fireEvent.change(schema, { target: { value: 'not json' } });
    expect(within(dialog).getAllByText(/The schema is invalid/).length).toBeGreaterThan(0);
    expect(within(dialog).getByRole('button', { name: 'Run live' })).toBeDisabled();
  });

  it('AC-57: an empty schema does not block Run', async () => {
    const { user, dialog } = await openEditor();
    await user.clear(within(dialog).getByLabelText('JSON schema (optional)'));
    expect(within(dialog).getByRole('button', { name: 'Run live' })).toBeEnabled();
  });

  it('AC-10: editing a case updates the largest token estimate', async () => {
    const { dialog } = await openEditor();
    const before = within(dialog).getByText(/largest case about/).textContent;
    const input = within(dialog).getByLabelText('Input for case 1');
    fireEvent.change(input, { target: { value: 'x'.repeat(400) } });
    expect(within(dialog).getByText(/largest case about/).textContent).not.toBe(before);
  });

  it('AC-9: the authored suite is restored from browser storage after a reload', async () => {
    const user = userEvent.setup();
    const first = renderApp({ step: 'setup' });
    await user.click(await screen.findByRole('button', { name: 'Edit suite' }));
    const dialog = await screen.findByRole('dialog', { name: 'Edit suite' });
    const prompt = within(dialog).getByLabelText('Prompt') as HTMLTextAreaElement;
    fireEvent.change(prompt, { target: { value: `${prompt.value} Be brief.` } });
    await new Promise((r) => setTimeout(r, 400));
    first.unmount();

    renderApp({ step: 'setup' });
    await user.click(await screen.findByRole('radio', { name: /copy/ }));
    await user.click(screen.getByRole('button', { name: 'Edit suite' }));
    const again = await screen.findByRole('dialog', { name: 'Edit suite' });
    expect((within(again).getByLabelText('Prompt') as HTMLTextAreaElement).value).toContain('Be brief.');
    expect(within(again).getByText(/8 of 10/)).toBeInTheDocument();
  });

  it('AC-5, AC-87: the chooser lists every sample with its task type and verdict, then the saved suite, with New suite as a button after the list', async () => {
    const base = loadSample(DEFAULT_SAMPLE_ID).suite;
    saveDraft({ ...base, id: 'own-1', name: 'My support tickets', prompt: `${base.prompt} Answer in one word.` });
    renderApp({ step: 'setup' });
    const chooser = await screen.findByRole('group', { name: 'Start from a sample' });
    const rows = within(chooser).getAllByRole('radio');
    const samples = listSamples();
    expect(rows.map((r) => r.getAttribute('value'))).toEqual([...samples.map((s) => s.id), expect.any(String)]);
    samples.forEach((s, i) => {
      const row = (rows[i] as HTMLElement).closest('label') as HTMLElement;
      expect(row).toHaveTextContent(s.name);
      // A task type can repeat the sample's name ("Polite rewrite"), so check it through the radio's description.
      expect(rows[i]).toHaveAccessibleDescription(`${s.taskType} Recorded verdict: ${VERDICT_TEXT[s.verdict]}`);
      expect(within(row).getByText(VERDICT_TEXT[s.verdict])).toBeInTheDocument();
    });
    expect(rows[samples.length]).toHaveAccessibleName('My support tickets');
    expect(rows).toHaveLength(samples.length + 1);
    expect(within(chooser).queryByRole('radio', { name: 'New suite…' })).not.toBeInTheDocument();
    // The option is offered next to the list, as a button that follows the radios in the page order.
    const newSuite = screen.getByRole('button', { name: 'New suite…' });
    expect(chooser.compareDocumentPosition(newSuite) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('AC-5, AC-87: without a saved suite the list holds just the samples and New suite is offered as a button', async () => {
    renderApp({ step: 'setup' });
    const rows = within(await screen.findByRole('group', { name: 'Start from a sample' })).getAllByRole('radio');
    expect(rows).toHaveLength(listSamples().length);
    expect(screen.getByRole('button', { name: 'New suite…' })).toBeEnabled();
  });

  it('AC-5, AC-40: arrow keys through the sample list never open the editor or drop the chosen sample', async () => {
    const user = userEvent.setup();
    renderApp({ step: 'setup' });
    const chooser = await screen.findByRole('group', { name: 'Start from a sample' });
    const rows = within(chooser).getAllByRole('radio') as HTMLInputElement[];
    const lastRow = rows[rows.length - 1] as HTMLInputElement;

    // ArrowUp from the first row wraps to the last sample; ArrowDown from the last wraps to the first.
    (rows[0] as HTMLInputElement).focus();
    await user.keyboard('{ArrowUp}');
    expect(lastRow).toBeChecked();
    await user.keyboard('{ArrowDown}');
    expect(rows[0]).toBeChecked();
    lastRow.focus();
    await user.keyboard('{ArrowDown}');
    expect(rows[0]).toBeChecked();

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(within(chooser).getAllByRole('radio').filter((r) => (r as HTMLInputElement).checked)).toHaveLength(1);
    expect(screen.getByRole('button', { name: 'Next: Run' })).toBeEnabled();
    expect(screen.getByRole('navigation', { name: 'Steps' }).querySelector('button[disabled]')?.textContent).not.toMatch(/Results/);
  });

  it('AC-5: activating New suite with the keyboard opens the blank suite editor', async () => {
    const user = userEvent.setup();
    renderApp({ step: 'setup' });
    const button = await screen.findByRole('button', { name: 'New suite…' });
    button.focus();
    await user.keyboard('{Enter}');
    const dialog = await screen.findByRole('dialog', { name: 'Edit suite' });
    expect((within(dialog).getByLabelText('Prompt') as HTMLTextAreaElement).value).toBe('');
  });

  it('AC-42: opening each sample from the chooser shows its recording and makes no model call', async () => {
    const user = userEvent.setup();
    const { client } = renderApp({ step: 'setup' });
    const samples = listSamples();
    for (const [i, s] of samples.entries()) {
      const row = (await screen.findAllByRole('radio'))[i] as HTMLElement;
      await user.click(row);
      expect(row).toBeChecked();
      expect(screen.getByRole('heading', { level: 2, name: (name) => name.includes(s.name) })).toBeInTheDocument();
    }
    expect(client.counts()).toEqual({ nano: 0, cloud: 0 });
  });
});

