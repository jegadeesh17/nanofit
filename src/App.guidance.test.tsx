import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { listSamples } from './samples';
import { HERO_LEAD, HERO_TITLE } from './ui/Hero';
import { EXAMPLES } from './ui/SuiteEditor';
import { renderApp } from './test/harness';

beforeEach(() => localStorage.clear());
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('welcome screen: what NanoFit is', () => {
  it('states the question and what NanoFit does in the main heading and the line under it', async () => {
    renderApp();
    expect(await screen.findByRole('heading', { level: 1, name: 'Is Gemini Nano good enough for your prompt?' })).toBeInTheDocument();
    expect(HERO_TITLE).toBe('Is Gemini Nano good enough for your prompt?');
    expect(screen.getByText(HERO_LEAD)).toBeInTheDocument();
    expect(HERO_LEAD).toBe(
      'NanoFit runs your test cases on-device and in the cloud, grades both, and tells you which Firebase inference mode to ship.',
    );
  });

  it('explains the three steps in order, each with a name and a plain sentence', async () => {
    renderApp();
    const steps = await screen.findByRole('list', { name: 'How it works' });
    const names = within(steps)
      .getAllByRole('heading', { level: 2 })
      .map((h) => h.textContent?.replace(/^\d/, ''));
    expect(names).toEqual(['Add cases', 'Run both', 'Get the verdict']);
    expect(within(steps).getAllByRole('listitem')).toHaveLength(3);
  });

  it('offers two choices and nothing else to press: an example result first, then your own prompt', async () => {
    renderApp();
    await screen.findByRole('heading', { level: 1 });
    const main = screen.getByRole('main');
    const buttons = within(main).getAllByRole('button');
    expect(buttons.map((b) => b.textContent)).toEqual(['See an example result', 'Test my own prompt']);
  });

  it('has one main heading per screen', async () => {
    renderApp({ step: 'results' });
    await screen.findByRole('heading', { level: 1, name: 'How Nano did' });
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
  });
});

describe('editor guidance', () => {
  async function openBlankEditor() {
    const user = userEvent.setup();
    renderApp({ step: 'setup' });
    await user.click(await screen.findByRole('button', { name: 'New suite…' }));
    const dialog = await screen.findByRole('dialog', { name: 'Edit suite' });
    return { user, dialog };
  }

  it('offers the samples to start from, and a new suite begins with an example in every empty field', async () => {
    const { dialog } = await openBlankEditor();
    const starter = within(dialog).getByRole('group', { name: 'Start from a sample' });
    const names = within(starter)
      .getAllByRole('button')
      .map((b) => b.textContent);
    expect(names).toEqual(listSamples().map((s) => s.name));
    expect(names.slice(0, 3)).toEqual(['Support-ticket classifier', 'Receipt field extraction', 'Polite rewrite']);
    expect(within(dialog).getByLabelText('Prompt')).toHaveAttribute('placeholder', EXAMPLES.prompt);
    expect(within(dialog).getByLabelText('JSON schema (optional)')).toHaveAttribute('placeholder', EXAMPLES.schema);
    expect(within(dialog).getByText(/Not sure where to begin/)).toBeInTheDocument();
  });

  it('explains the expected answer in plain words and gives each case example text', async () => {
    const { user, dialog } = await openBlankEditor();
    await user.click(within(dialog).getByRole('button', { name: 'Add case' }));
    const input = within(dialog).getByLabelText('Input for case 1');
    const expected = within(dialog).getByLabelText('Expected answer for case 1');
    expect(input).toHaveAttribute('placeholder', EXAMPLES.input);
    expect(expected).toHaveAttribute('placeholder', EXAMPLES.expected);
    expect(expected).toHaveAccessibleDescription(/The answer you would accept for this input.*compared exactly.*cloud model/s);
  });

  it('loading a sample fills the prompt and cases, and keeps Run available', async () => {
    const { user, dialog } = await openBlankEditor();
    expect(within(dialog).getByRole('button', { name: 'Run live' })).toBeDisabled();
    await user.click(within(dialog).getByRole('button', { name: /Polite rewrite/ }));
    expect((within(dialog).getByLabelText('Suite name') as HTMLInputElement).value).toBe('Polite rewrite (copy)');
    expect((within(dialog).getByLabelText('Prompt') as HTMLTextAreaElement).value.length).toBeGreaterThan(10);
    expect(within(dialog).getByText(/4 of 10/)).toBeInTheDocument();
    expect(within(dialog).getByText(/You are editing a copy of “Polite rewrite”/)).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Run live' })).toBeEnabled();
  });

  it('asks before replacing edits, and keeps them when the visitor declines', async () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    const { user, dialog } = await openBlankEditor();
    await user.type(within(dialog).getByLabelText('Prompt'), 'Summarise the ticket in one line.');
    await user.click(within(dialog).getByRole('button', { name: /Support-ticket classifier/ }));
    expect(confirm).toHaveBeenCalledTimes(1);
    expect((within(dialog).getByLabelText('Prompt') as HTMLTextAreaElement).value).toBe('Summarise the ticket in one line.');

    confirm.mockReturnValue(true);
    await user.click(within(dialog).getByRole('button', { name: /Support-ticket classifier/ }));
    expect((within(dialog).getByLabelText('Prompt') as HTMLTextAreaElement).value).toContain('Classify the customer support ticket');
  });
});
