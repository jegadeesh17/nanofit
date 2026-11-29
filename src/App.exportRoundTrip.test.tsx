import { act, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { runReady } from './test/helpers';
import { renderApp } from './test/harness';
import { downloadRecording } from './samples/record';
import { provenanceLabel } from './samples';
import { validateSuite } from './suite/validate';
import { buildReport } from './report/report';
import type { Recording } from './samples/types';

// The downloaded file is what a developer copies into the bundled samples. Here the loader is pointed at that file
// instead of a bundled one, so the replay runs the real App, loader, validation and reducer on exported data.
const exported = vi.hoisted(() => ({ recording: null as Recording | null }));

vi.mock('./samples/record', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./samples/record')>()),
  downloadRecording: vi.fn(),
  detectChromeVersion: vi.fn(() => '158'),
}));

vi.mock('./samples', async (importOriginal) => {
  const real = await importOriginal<typeof import('./samples')>();
  return {
    ...real,
    loadSample: (id: string) => (exported.recording?.suite.id === id ? exported.recording : real.loadSample(id)),
  };
});

// A live run on the scripted device takes several seconds of fake-clock time; the default five seconds is too short.
const LIVE_RUN_TIMEOUT_MS = 60_000;

afterEach(() => {
  exported.recording = null;
  vi.useRealTimers();
  vi.mocked(downloadRecording).mockClear();
});

/** Runs a live run on the real services and returns the recording the Export button saved. */
async function exportLiveRun(): Promise<{ recording: Recording; verdict: string | null }> {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  const user = userEvent.setup({ advanceTimers: (ms) => vi.advanceTimersByTime(ms) });
  const live = renderApp({ step: 'run', simulated: false });
  await runReady();
  await user.click(screen.getByRole('button', { name: 'Run live' }));
  // The scripted model's latencies add up to about 40 s of fake time, so the clock is advanced rather than waited for.
  await act(async () => {
    await vi.advanceTimersByTimeAsync(40_000);
  });
  await waitFor(() => expect(screen.getByRole('button', { name: 'Next: Results' })).toBeEnabled());
  await user.click(screen.getByRole('button', { name: 'Next: Results' }));
  const verdict = document.querySelector('[data-verdict]')?.getAttribute('data-verdict') ?? null;

  await user.click(screen.getByRole('button', { name: 'Export recording' }));
  expect(downloadRecording).toHaveBeenCalledTimes(1);
  const recording = vi.mocked(downloadRecording).mock.calls[0]![0];
  live.unmount();
  return { recording, verdict };
}

describe('exported recording round trip', () => {
  it('AC-40, AC-41, AC-42: a recording exported from a live run replays through the sample loader with the same verdict and zero model calls', async () => {
    const { recording, verdict } = await exportLiveRun();
    // The file on disk is JSON, so the loader sees a parsed copy, never the object the exporter built.
    exported.recording = JSON.parse(JSON.stringify(recording)) as Recording;

    const valid = validateSuite(exported.recording.suite);
    expect(valid.ok).toBe(true);
    if (!valid.ok) return;
    expect(buildReport({ suite: valid.suite, outputs: exported.recording.outputs, grades: exported.recording.grades }).verdict.kind).toBe(
      exported.recording.verdict,
    );

    vi.useRealTimers();
    const replay = renderApp({ step: 'results', simulated: false });
    expect(await screen.findByText(provenanceLabel(exported.recording))).toBeInTheDocument();
    expect(screen.getByText('replay')).toBeInTheDocument();
    expect(document.querySelector('[data-verdict]')).toHaveAttribute('data-verdict', exported.recording.verdict);
    expect(exported.recording.verdict).toBe(verdict);
    expect(replay.client.counts()).toEqual({ nano: 0, cloud: 0 });
    expect(screen.queryByRole('button', { name: 'Export recording' })).not.toBeInTheDocument();
  }, LIVE_RUN_TIMEOUT_MS);

  it('AC-41: the replayed label reads the chrome version and date the export recorded', async () => {
    const { recording } = await exportLiveRun();
    exported.recording = JSON.parse(JSON.stringify(recording)) as Recording;

    vi.useRealTimers();
    renderApp({ step: 'results', simulated: false });
    expect(await screen.findByText(/^Recorded on Chrome 158 · \d{1,2} [A-Z][a-z]{2} \d{4}$/)).toBeInTheDocument();
    expect(exported.recording.recordedOn).toEqual({ chromeVersion: '158', date: recording.recordedOn!.date });
  }, LIVE_RUN_TIMEOUT_MS);

  it('invalid input: a downloaded recording whose suite no longer validates is not replayed and makes no model call', async () => {
    const { recording } = await exportLiveRun();
    const broken = JSON.parse(JSON.stringify(recording)) as Recording;
    broken.suite.cases[0] = { ...broken.suite.cases[0]!, input: '' };
    exported.recording = broken;

    vi.useRealTimers();
    const replay = renderApp({ step: 'results', simulated: false });
    await screen.findByRole('heading', { level: 1 });
    expect(screen.queryByText('replay')).not.toBeInTheDocument();
    expect(replay.client.counts()).toEqual({ nano: 0, cloud: 0 });
  }, LIVE_RUN_TIMEOUT_MS);
});
