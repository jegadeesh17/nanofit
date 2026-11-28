import { fireEvent, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderApp } from './test/harness';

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
    await user.selectOptions(await screen.findByLabelText('Suite'), screen.getByRole('option', { name: /copy/ }));
    await user.click(screen.getByRole('button', { name: 'Edit suite' }));
    const again = await screen.findByRole('dialog', { name: 'Edit suite' });
    expect((within(again).getByLabelText('Prompt') as HTMLTextAreaElement).value).toContain('Be brief.');
    expect(within(again).getByText(/8 of 10/)).toBeInTheDocument();
  });

  it('AC-5: the picker lists the samples and a New suite option', async () => {
    renderApp({ step: 'setup' });
    const picker = await screen.findByLabelText('Suite');
    const names = within(picker).getAllByRole('option').map((o) => o.textContent);
    expect(names).toContain('Support-ticket classifier');
    expect(names).toContain('New suite…');
  });
});

