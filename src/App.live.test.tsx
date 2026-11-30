import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fixReady, runReady, verdictText } from './test/helpers';
import App from './App';
import { createFakeProbe } from './device/fakeProbe';
import { createFakeBackend, scenarioInfo, type FakeScript } from './fake/scenarios';
import { createModelClient, type ModelServices } from './models';
import { createFakeModelServices, createFakeTransport } from './models/fakeTransport';
import { renderApp } from './test/harness';
import { detectChromeVersion, downloadRecording } from './samples/record';

// The recording helpers touch the browser (download, user agent), so they are replaced; the exporter itself stays real.
vi.mock('./samples/record', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./samples/record')>()),
  downloadRecording: vi.fn(),
  detectChromeVersion: vi.fn(() => '158'),
}));

// The tests that suggest a fix run the suite live first, which takes longer than the default limit on a slow machine.
vi.setConfig({ testTimeout: 20_000 });

beforeEach(() => {
  localStorage.clear();
  vi.mocked(downloadRecording).mockClear();
  vi.mocked(detectChromeVersion).mockReturnValue('158');
});
afterEach(() => vi.useRealTimers());

describe('live run on the scripted model', () => {
  async function advance(ms: number) {
    await act(async () => {
      await vi.advanceTimersByTimeAsync(ms);
    });
  }

  /** Starts a run on the Run screen and lets it finish. */
  async function runToTheEnd(user: ReturnType<typeof userEvent.setup>, ms = 40_000) {
    await runReady();
    await user.click(screen.getByRole('button', { name: 'Run live' }));
    await advance(ms);
  }

  it('AC-11, AC-13, AC-43: runs in order, disables Run meanwhile, and shows a live result with no replay label when done', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const user = userEvent.setup({ advanceTimers: (ms) => vi.advanceTimersByTime(ms) });
    const { client } = renderApp({ step: 'run' });
    await runReady();
    // AC-40: the recorded sample's results are already one click away; a live run takes that away until it finishes.
    expect(screen.getByRole('button', { name: 'Next: Results' })).toBeEnabled();

    await user.click(screen.getByRole('button', { name: 'Run live' }));
    expect(screen.getByRole('button', { name: 'Running…' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Next: Results' })).toBeDisabled();
    await advance(1000);
    expect(screen.getByText(/Warming up Nano|Running case \d of 8/, { selector: 'p' })).toBeInTheDocument();

    await advance(40_000);
    expect(client.counts()).toEqual({ nano: 8, cloud: 8 });
    expect(screen.getByRole('button', { name: 'Run again' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Next: Results' })).toBeEnabled();

    await user.click(screen.getByRole('button', { name: 'Next: Results' }));
    expect(document.querySelector('[data-verdict]')).toHaveAttribute('data-verdict', 'BORDERLINE');
    expect(screen.queryByText('replay')).not.toBeInTheDocument();
    expect(screen.getByText(/Live run · simulated answers/)).toBeInTheDocument();
  });

  it('AC-58: a 429 shows the fixed message, skips later cloud cells, and keeps the results', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const user = userEvent.setup({ advanceTimers: (ms) => vi.advanceTimersByTime(ms) });
    const { client } = renderApp({ scenario: 'quota', step: 'run' });
    await runToTheEnd(user);
    expect(screen.getAllByText('Cloud limit reached, try again in a minute').length).toBeGreaterThan(0);
    expect(client.counts().nano).toBe(8);
    expect(client.counts().cloud).toBe(3);
    expect(document.querySelectorAll('[data-mark="quota"]').length).toBeGreaterThanOrEqual(5);
    expect(screen.getByRole('button', { name: 'Next: Results' })).toBeEnabled();
  });

  it('AC-46: a hung Nano call is Timed out, counts as a fail, and the run continues', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const user = userEvent.setup({ advanceTimers: (ms) => vi.advanceTimersByTime(ms) });
    renderApp({ scenario: 'timeouts', step: 'run' });
    await runToTheEnd(user, 80_000);
    await user.click(screen.getByRole('button', { name: 'Next: Results' }));
    expect(document.querySelectorAll('button [data-mark="timeout"]').length).toBe(2);
    expect(document.querySelector('[data-verdict]')).not.toBeNull();
    expect(screen.getAllByText('Timed out').length).toBeGreaterThan(0);
  });

  it('AC-45: with Nano unavailable, a run makes only cloud calls and the verdict is Cant measure', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const user = userEvent.setup({ advanceTimers: (ms) => vi.advanceTimersByTime(ms) });
    const { client } = renderApp({ scenario: 'nano-unavailable', step: 'run' });
    await runToTheEnd(user);
    expect(client.counts().nano).toBe(0);
    expect(client.counts().cloud).toBe(8);
    await user.click(screen.getByRole('button', { name: 'Next: Results' }));
    expect(document.querySelector('[data-verdict]')).toHaveAttribute('data-verdict', 'CANT_MEASURE');
    expect(verdictText()).toContain('Nano is not available on this device.');
  });

  it('AC-60: offline, Nano still runs and every cloud cell says Offline', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const user = userEvent.setup({ advanceTimers: (ms) => vi.advanceTimersByTime(ms) });
    const { client } = renderApp({ scenario: 'offline', step: 'run' });
    await runToTheEnd(user);
    expect(client.counts()).toEqual({ nano: 8, cloud: 0 });
    await user.click(screen.getByRole('button', { name: 'Next: Results' }));
    expect(document.querySelectorAll('button [data-mark="offline"]').length).toBe(8);
    expect(verdictText()).toContain('cloud comparison missing');
  });

  it('AC-32 to AC-36: suggests a fix, re-runs only Nano, shows before and after, and keeps the new prompt', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const user = userEvent.setup({ advanceTimers: (ms) => vi.advanceTimersByTime(ms) });
    const { client } = renderApp({ scenario: 'fix-improves', step: 'run' });
    await runToTheEnd(user);
    await user.click(screen.getByRole('button', { name: 'Next: Results' }));
    await user.click(screen.getByRole('button', { name: 'Next: Fix' }));
    await fixReady();
    const liveNano = client.counts().nano;
    const liveCloud = client.counts().cloud;

    await user.click(screen.getByRole('button', { name: 'Suggest a fix' }));
    await advance(5000);
    expect(screen.getByText('Suggested prompt')).toBeInTheDocument();
    expect(client.counts().cloud).toBe(liveCloud + 1);

    await user.click(screen.getByRole('button', { name: 'Re-run on Nano' }));
    await advance(30_000);
    expect(client.counts().nano).toBe(liveNano + 8);
    expect(client.counts().cloud).toBe(liveCloud + 1);
    const panel = document.querySelector('[data-fix="done"]') as HTMLElement;
    expect(panel).not.toBeNull();
    expect(within(panel).getByText('75%')).toBeInTheDocument();
    expect(within(panel).getByText('100%')).toBeInTheDocument();

    // The verdict on the results screen now uses the new Nano score and the original cloud score.
    await user.click(screen.getByRole('button', { name: 'Back' }));
    expect(document.querySelector('[data-verdict]')).toHaveAttribute('data-verdict', 'PREFER_ON_DEVICE');
    expect(verdictText()).toContain('cloud 88%');
    await user.click(screen.getByRole('button', { name: 'Next: Fix' }));

    await user.click(screen.getByRole('button', { name: 'Keep new prompt' }));
    expect(screen.getByText(/Kept\. Saved as your copy of/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Next: Use it' }));
    expect(screen.getByLabelText('Code snippet').textContent).toContain('Decide by the main thing');
    expect(screen.getByText('PREFER_ON_DEVICE', { selector: 'p' })).toBeInTheDocument();
  });

  it('AC-59: a 429 on Suggest a fix keeps the results and offers a retry', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const user = userEvent.setup({ advanceTimers: (ms) => vi.advanceTimersByTime(ms) });
    renderApp({ scenario: 'fix-quota', step: 'run' });
    await runToTheEnd(user);
    await user.click(screen.getByRole('button', { name: 'Next: Results' }));
    await user.click(screen.getByRole('button', { name: 'Next: Fix' }));
    await fixReady();
    await user.click(screen.getByRole('button', { name: 'Suggest a fix' }));
    await advance(2000);
    expect(screen.getByRole('alert')).toHaveTextContent('Cloud limit reached, try again in a minute');
    expect(screen.getByRole('button', { name: 'Try again' })).toBeEnabled();
    await user.click(screen.getByRole('button', { name: 'Back' }));
    expect(document.querySelector('[data-verdict]')).toHaveAttribute('data-verdict', 'BORDERLINE');
  });

  it('AC-18: an incomplete grading call is reported and answers stay in the score as fails', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const user = userEvent.setup({ advanceTimers: (ms) => vi.advanceTimersByTime(ms) });
    renderApp({ scenario: 'judge-invalid', step: 'run' });
    await runToTheEnd(user, 60_000);
    expect(screen.getByText(/Grading was incomplete/)).toBeInTheDocument();
    expect(document.querySelectorAll('[data-mark="not-graded"]').length).toBeGreaterThan(0);
    expect(screen.getByRole('button', { name: 'Retry grading' })).toBeEnabled();
  });

  describe('a link that asks for an automatic run', () => {
    it('starts the run on scripted services', async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true });
      const { client } = renderApp({ step: 'run', autorun: true });
      await runReady();
      await advance(40_000);
      expect(client.counts()).toEqual({ nano: 8, cloud: 8 });
    });

    it('is ignored on live services: no model call, no move to Run, and the parameter leaves the address on the first move', async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true });
      const user = userEvent.setup({ advanceTimers: (ms) => vi.advanceTimersByTime(ms) });
      window.history.replaceState(null, '', '/?autorun=1');
      const { client } = renderApp({ autorun: true, simulated: false });
      expect(await screen.findByRole('button', { name: 'Test my own prompt' })).toBeInTheDocument();
      await advance(40_000);
      expect(client.counts()).toEqual({ nano: 0, cloud: 0 });
      expect(screen.queryByRole('button', { name: 'Running…' })).not.toBeInTheDocument();
      expect(new URLSearchParams(window.location.search).get('step')).toBeNull();

      await user.click(screen.getByRole('button', { name: 'Test my own prompt' }));
      expect(new URLSearchParams(window.location.search).has('autorun')).toBe(false);
      expect(client.counts()).toEqual({ nano: 0, cloud: 0 });
    });

    it('is ignored on live services even when the address opens the Run screen', async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true });
      const { client } = renderApp({ step: 'run', autorun: true, simulated: false });
      await runReady();
      await advance(40_000);
      expect(screen.getByRole('button', { name: 'Run live' })).toBeEnabled();
      expect(client.counts()).toEqual({ nano: 0, cloud: 0 });
    });
  });

  describe('a cloud setup problem', () => {
    const SETUP_CAUSE = 'Firebase is not configured: VITE_FIREBASE_PROJECT_ID is empty. Set it in the env file for this mode (see .env.example).';

    /** The scripted app, with every cloud answer to a case replaced by a setup error and Nano answering as in the mixed scenario. */
    function renderWithCloudSetupError() {
      const params = new URLSearchParams({ scenario: 'mixed', step: 'run' });
      const fake = createFakeModelServices(params);
      const base = createFakeBackend('mixed').script;
      const script: FakeScript = (req) =>
        req.side === 'cloud' ? { error: 'config', delayMs: 300, message: SETUP_CAUSE } : base(req);
      const client = createModelClient(createFakeTransport(script), { ...fake.config, now: () => Date.now() });
      const services: ModelServices = {
        client,
        prepare: fake.prepare,
        timeouts: { nanoMs: fake.config.nanoTimeoutMs, cloudMs: fake.config.cloudTimeoutMs, hybridMs: fake.config.nanoTimeoutMs },
        simulated: true,
        isOnline: fake.config.isOnline,
        defaultSample: fake.defaultSample,
      };
      const probe = createFakeProbe(scenarioInfo('mixed').device, { stepMs: 0, warmUpMs: 0 });
      render(<App services={services} probe={probe} params={params} />);
    }

    it('AC-58 and the error mapping: three or more failed cloud cells show exactly one banner that names App Check setup and the cause', async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true });
      const user = userEvent.setup({ advanceTimers: (ms) => vi.advanceTimersByTime(ms) });
      renderWithCloudSetupError();
      await runToTheEnd(user);

      const banners = document.querySelectorAll('[data-notice="setup"]');
      expect(banners).toHaveLength(1);
      expect(banners[0]).toHaveAttribute('role', 'alert');
      expect(banners[0]).toHaveTextContent(/App Check/);
      expect(banners[0]).toHaveTextContent('VITE_FIREBASE_PROJECT_ID');
      expect(banners[0]).not.toHaveTextContent('Chrome did not report');
      // The banner fires on any one rejected call, so it must not claim that every cloud cell failed.
      expect(banners[0]).toHaveTextContent('rejected at least one call');
      expect(banners[0]).not.toHaveTextContent('every cloud cell');

      await user.click(screen.getByRole('button', { name: 'Next: Results' }));
      expect(document.querySelectorAll('[data-notice="setup"]')).toHaveLength(1);
      expect(screen.getAllByText('App Check or API setup problem').length).toBeGreaterThanOrEqual(3);
    });

    it('shows no setup banner before a run or after a quota-only run', async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true });
      const user = userEvent.setup({ advanceTimers: (ms) => vi.advanceTimersByTime(ms) });
      renderApp({ scenario: 'quota', step: 'run' });
      await runReady();
      expect(document.querySelector('[data-notice="setup"]')).toBeNull();
      await runToTheEnd(user);
      expect(screen.getAllByText('Cloud limit reached, try again in a minute').length).toBeGreaterThan(0);
      expect(document.querySelector('[data-notice="setup"]')).toBeNull();
    });
  });
  describe('the dev-only Export recording button', () => {
    const exportButton = () => screen.queryByRole('button', { name: 'Export recording' });

    it('is absent on a replay of a recorded sample', async () => {
      renderApp({ step: 'results', simulated: false });
      expect(await screen.findByText('How this was measured')).toBeInTheDocument();
      expect(exportButton()).not.toBeInTheDocument();
    });

    it('is absent after a run on simulated answers', async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true });
      const user = userEvent.setup({ advanceTimers: (ms) => vi.advanceTimersByTime(ms) });
      renderApp({ step: 'run' });
      await runToTheEnd(user);
      await user.click(screen.getByRole('button', { name: 'Next: Results' }));
      expect(document.querySelector('[data-verdict]')).not.toBeNull();
      expect(exportButton()).not.toBeInTheDocument();
    });

    it('is present after a graded run on real services, and one click saves one recording of that run', async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true });
      const user = userEvent.setup({ advanceTimers: (ms) => vi.advanceTimersByTime(ms) });
      renderApp({ step: 'run', simulated: false });
      await runToTheEnd(user);
      await user.click(screen.getByRole('button', { name: 'Next: Results' }));
      expect(screen.getByText(/Live run on this device/)).toBeInTheDocument();

      await user.click(screen.getByRole('button', { name: 'Export recording' }));
      expect(downloadRecording).toHaveBeenCalledTimes(1);
      const rec = vi.mocked(downloadRecording).mock.calls[0]![0];
      expect(rec.recordedOn?.chromeVersion).toBe('158');
      expect(rec.recordedOn?.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(rec.outputs.nano).toHaveLength(8);
      expect(rec.outputs.cloud).toHaveLength(8);
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    });

    it('says why nothing was saved when Chrome reports no version, and saves nothing', async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true });
      const user = userEvent.setup({ advanceTimers: (ms) => vi.advanceTimersByTime(ms) });
      vi.mocked(detectChromeVersion).mockReturnValue(null);
      renderApp({ step: 'run', simulated: false });
      await runToTheEnd(user);
      await user.click(screen.getByRole('button', { name: 'Next: Results' }));

      await user.click(screen.getByRole('button', { name: 'Export recording' }));
      expect(screen.getByRole('alert')).toHaveTextContent('Chrome did not report its version');
      expect(downloadRecording).not.toHaveBeenCalled();
    });

    it('goes away once a suggested fix is kept, because the answers no longer match the prompt', async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true });
      const user = userEvent.setup({ advanceTimers: (ms) => vi.advanceTimersByTime(ms) });
      renderApp({ scenario: 'fix-improves', step: 'run', simulated: false });
      await runToTheEnd(user);
      await user.click(screen.getByRole('button', { name: 'Next: Results' }));
      expect(exportButton()).toBeInTheDocument();

      await user.click(screen.getByRole('button', { name: 'Next: Fix' }));
      await user.click(screen.getByRole('button', { name: 'Suggest a fix' }));
      await advance(5000);
      await user.click(screen.getByRole('button', { name: 'Re-run on Nano' }));
      await advance(30_000);
      await user.click(screen.getByRole('button', { name: 'Keep new prompt' }));
      await user.click(screen.getByRole('button', { name: 'Back' }));
      expect(exportButton()).not.toBeInTheDocument();
    });
  });
});
