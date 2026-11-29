import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { AIError, AIErrorCode, InferenceMode } from 'firebase/ai';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from './App';
import { CONFIG } from './config';
import { UNAVAILABLE_REASONS } from './device';
import { parseJudgeItems, JUDGE_INTRO } from './grade/judgePrompt';
import { FIX_INTRO } from './fix/fixer';
import { DEFAULT_SAMPLE_ID, loadSample } from './samples';
import { QUOTA_MESSAGE } from './models/client';
import { fixReady, runReady, verdictText } from './test/helpers';

// The Firebase SDK entry points and the browser's LanguageModel global are the only replaced parts. The App,
// the probe, the services, the adapter, error mapping, the client and the runner are the real modules.
const sdk = vi.hoisted(() => ({
  initializeApp: vi.fn(),
  initializeAppCheck: vi.fn(),
  getAI: vi.fn(),
  getGenerativeModel: vi.fn(),
  initializeDeviceModel: vi.fn(),
}));

vi.mock('firebase/app', () => ({ initializeApp: sdk.initializeApp }));
vi.mock('firebase/app-check', () => ({ initializeAppCheck: sdk.initializeAppCheck, ReCaptchaEnterpriseProvider: class {} }));
vi.mock('firebase/ai', async (importOriginal) => ({
  ...(await importOriginal<typeof import('firebase/ai')>()),
  getAI: sdk.getAI,
  getGenerativeModel: sdk.getGenerativeModel,
  GoogleAIBackend: class {},
}));

const APP_HANDLE = { name: 'app' };
const AI_HANDLE = { name: 'ai' };
const WARM_UP_PROMPT = 'Reply with OK.';
const CLOUD_MODEL = 'gemini-3.5-flash-lite';
const scope = globalThis as { LanguageModel?: unknown };

const FIREBASE_ENV: Record<string, string> = {
  VITE_FIREBASE_API_KEY: 'key-1',
  VITE_FIREBASE_AUTH_DOMAIN: 'demo.firebaseapp.com',
  VITE_FIREBASE_PROJECT_ID: 'demo-project',
  VITE_FIREBASE_APP_ID: '1:123:web:abc',
  VITE_FIREBASE_MESSAGING_SENDER_ID: '123',
  VITE_FIREBASE_STORAGE_BUCKET: 'demo.appspot.com',
  VITE_RECAPTCHA_SITE_KEY: 'site-key-1',
};

type SdkMode = 'on_device' | 'in_cloud';
interface SdkCall {
  mode: SdkMode;
  text: string;
  signal?: AbortSignal;
}
const sdkCalls: SdkCall[] = [];
type Answer = (call: SdkCall) => Promise<unknown>;
let answer: Answer = () => Promise.reject(new Error('no answer scripted for this test'));

/** The browser's on-device status, read by each availability call. */
let browserStatus = 'available';
let availability: ReturnType<typeof vi.fn>;

function sdkModel(_ai: unknown, params: { mode: string }) {
  return {
    generateContent: (text: string, options?: { signal?: AbortSignal }) => {
      const mode: SdkMode = params.mode === InferenceMode.ONLY_ON_DEVICE ? 'on_device' : 'in_cloud';
      const call = { mode, text, signal: options?.signal };
      sdkCalls.push(call);
      return answer(call);
    },
    initializeDeviceModel: sdk.initializeDeviceModel,
  };
}

function reply(text: string, inferenceSource: SdkMode) {
  return { response: { text: () => text, inferenceSource } };
}

function http429(): AIError {
  return new AIError(AIErrorCode.FETCH_ERROR, 'Error fetching from https://example.test: [429 Too Many Requests]', {
    status: 429,
    statusText: 'Too Many Requests',
  });
}

const CASES = loadSample(DEFAULT_SAMPLE_ID).suite.cases;
const inputOf = (text: string) => CASES.find((c) => text.includes(c.input))?.input ?? '?';
const expectedOf = (text: string) => CASES.find((c) => text.includes(c.input))?.expected ?? 'billing';

/** Answers the warm-up and the case prompts of the default sample: the right label for each input. */
function answerCorrectly(call: SdkCall) {
  if (call.text === WARM_UP_PROMPT) return Promise.resolve(reply('OK', 'on_device'));
  return Promise.resolve(reply(JSON.stringify({ category: expectedOf(call.text) }), call.mode));
}

/** The real services and probe for the given address, built after the Firebase setup is in place. */
async function mount(query: Record<string, string> = {}) {
  const params = new URLSearchParams({ step: 'run', ...query });
  const { createModelServices } = await import('./models');
  const { createDeviceProbe } = await import('./device');
  const [services, probe] = await Promise.all([createModelServices(params), createDeviceProbe(params)]);
  return { services, probe, params };
}

/** Renders the App on the real services; fake timers advance with the clock so the run's own delays finish. */
async function renderLive(query: Record<string, string> = {}) {
  const { services, probe, params } = await mount(query);
  vi.useFakeTimers({ shouldAdvanceTime: true });
  const user = userEvent.setup({ advanceTimers: (ms) => vi.advanceTimersByTime(ms) });
  render(<App services={services} probe={probe} params={params} />);
  return { user };
}

/** Starts a live run from the Run screen and waits until the results can be opened. */
async function runToTheEnd(user: ReturnType<typeof userEvent.setup>) {
  await runReady();
  await user.click(screen.getByRole('button', { name: 'Run live' }));
  await waitFor(() => expect(screen.getByRole('button', { name: 'Next: Results' })).toBeEnabled(), { timeout: 10_000 });
}

const chip = () => screen.getByRole('status', { name: 'Gemini Nano status' });
const liveRunCalls = () => sdkCalls.filter((c) => c.text !== WARM_UP_PROMPT);

beforeEach(() => {
  localStorage.clear();
  vi.resetModules();
  vi.clearAllMocks();
  for (const [name, value] of Object.entries(FIREBASE_ENV)) vi.stubEnv(name, value);
  sdkCalls.length = 0;
  answer = answerCorrectly;
  browserStatus = 'available';
  availability = vi.fn(async () => browserStatus);
  scope.LanguageModel = { availability };
  sdk.initializeApp.mockReturnValue(APP_HANDLE);
  sdk.getAI.mockReturnValue(AI_HANDLE);
  sdk.getGenerativeModel.mockImplementation(sdkModel);
  sdk.initializeDeviceModel.mockResolvedValue(undefined);
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});

afterEach(() => {
  vi.useRealTimers();
  delete scope.LanguageModel;
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe('live run on the real adapters', () => {
  it('AC-1, AC-11, AC-12, AC-14, AC-15, AC-24: shows Ready, runs Nano then cloud per case on the configured models, grades an exact-match suite without a grading call, and gives a verdict', async () => {
    const { user } = await renderLive();
    await runReady();
    expect(within(chip()).getByText('Ready')).toBeInTheDocument();

    await runToTheEnd(user);

    expect(sdkCalls[0]).toMatchObject({ mode: 'on_device', text: WARM_UP_PROMPT });
    expect(liveRunCalls().map((c) => `${c.mode}:${inputOf(c.text)}`)).toEqual(
      CASES.flatMap((c) => [`on_device:${c.input}`, `in_cloud:${c.input}`]),
    );
    const modes = sdk.getGenerativeModel.mock.calls.map(([, params]) => params as { mode: string; inCloudParams?: { model: string } });
    const cloud = modes.filter((p) => p.mode === InferenceMode.ONLY_IN_CLOUD);
    expect(cloud.length).toBeGreaterThan(0);
    expect(cloud.every((p) => p.inCloudParams?.model === CLOUD_MODEL)).toBe(true);

    await user.click(screen.getByRole('button', { name: 'Next: Results' }));
    expect(screen.getByText(/Live run on this device/)).toBeInTheDocument();
    expect(document.querySelector('[data-verdict]')).toHaveAttribute('data-verdict', 'PREFER_ON_DEVICE');
  });

  it('AC-2, AC-3: a model that needs a download offers Download model, shows progress, then reads Ready', async () => {
    browserStatus = 'downloadable';
    let finishDownload: () => void = () => {};
    sdk.initializeDeviceModel.mockImplementation(
      (onProgress: (p: number) => void) =>
        new Promise<void>((resolve) => {
          onProgress(0.6);
          finishDownload = () => {
            browserStatus = 'available';
            resolve();
          };
        }),
    );
    const { user } = await renderLive();

    await waitFor(() => expect(within(chip()).getByText('Needs download')).toBeInTheDocument());
    await user.click(within(chip()).getByRole('button', { name: 'Download model' }));
    await waitFor(() => expect(within(chip()).getByText('60%')).toBeInTheDocument());

    act(() => finishDownload());
    await waitFor(() => expect(within(chip()).getByText('Ready')).toBeInTheDocument());
    expect(sdk.initializeDeviceModel).toHaveBeenCalledTimes(1);
  });

  it('a download that fails is reported as not available, not as a model to download again', async () => {
    browserStatus = 'downloadable';
    sdk.initializeDeviceModel.mockRejectedValue(new Error('network dropped'));
    const { user } = await renderLive();

    await waitFor(() => expect(within(chip()).getByText('Needs download')).toBeInTheDocument());
    await user.click(within(chip()).getByRole('button', { name: 'Download model' }));
    await waitFor(() => expect(within(chip()).getByText('Not available')).toBeInTheDocument());
    expect(screen.getByText(new RegExp(UNAVAILABLE_REASONS.unknown))).toBeInTheDocument();
  });

  it('AC-4, AC-45: without the on-device API the badge says Not available with the enable link, and a run makes only cloud calls', async () => {
    delete scope.LanguageModel;
    const { user } = await renderLive();

    await waitFor(() => expect(within(chip()).getByText('Not available')).toBeInTheDocument());
    expect(screen.getAllByRole('link', { name: 'How to enable Nano' })[0]).toHaveAttribute('href', CONFIG.nanoHelpUrl);

    await runToTheEnd(user);
    expect(sdkCalls.length).toBe(CASES.length);
    expect(sdkCalls.every((c) => c.mode === 'in_cloud')).toBe(true);
    await user.click(screen.getByRole('button', { name: 'Next: Results' }));
    expect(document.querySelector('[data-verdict]')).toHaveAttribute('data-verdict', 'CANT_MEASURE');
    expect(verdictText()).toContain('Nano is not available on this device.');
  });

  it('AC-58: a cloud 429 shows the fixed message, skips the remaining cloud cells without a call, and Nano finishes every case', async () => {
    answer = (call) => (call.mode === 'in_cloud' ? Promise.reject(http429()) : answerCorrectly(call));
    const { user } = await renderLive();
    await runToTheEnd(user);

    expect(screen.getAllByText(QUOTA_MESSAGE).length).toBeGreaterThan(0);
    expect(sdkCalls.filter((c) => c.mode === 'in_cloud')).toHaveLength(1);
    expect(liveRunCalls().filter((c) => c.mode === 'on_device')).toHaveLength(CASES.length);
    await user.click(screen.getByRole('button', { name: 'Next: Results' }));
    expect(document.querySelectorAll('[data-mark="quota"]').length).toBeGreaterThanOrEqual(CASES.length);
  });

  it('AC-60: offline, Nano still runs, no cloud call is made, and every cloud cell says Offline', async () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    const { user } = await renderLive();
    await runToTheEnd(user);

    expect(sdkCalls.filter((c) => c.mode === 'in_cloud')).toEqual([]);
    expect(liveRunCalls().filter((c) => c.mode === 'on_device')).toHaveLength(CASES.length);
    await user.click(screen.getByRole('button', { name: 'Next: Results' }));
    expect(document.querySelectorAll('button [data-mark="offline"]').length).toBe(CASES.length);
  });

  it('a missing Firebase setting does not blank the page: Nano still reads Ready, and the run ends with the setup message in its cells', async () => {
    vi.stubEnv('VITE_FIREBASE_PROJECT_ID', '');
    const { user } = await renderLive();
    await runReady();
    expect(within(chip()).getByText('Ready')).toBeInTheDocument();

    await runToTheEnd(user);
    expect(sdkCalls).toEqual([]);
    expect(sdk.initializeApp).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Next: Results' }));
    expect(screen.getAllByText('App Check or API setup problem').length).toBeGreaterThan(0);
  });

  // A config error affects every cloud call, so it shows one banner naming App Check setup and the missing setting.
  it('a missing Firebase setting shows one banner that names App Check setup', async () => {
    vi.stubEnv('VITE_FIREBASE_PROJECT_ID', '');
    const { user } = await renderLive();
    await runToTheEnd(user);
    expect(screen.getByRole('alert')).toHaveTextContent(/App Check/);
    expect(screen.getByRole('alert')).toHaveTextContent('VITE_FIREBASE_PROJECT_ID');
  });
});

describe('grading through the live adapter', () => {
  const JUDGED_SAMPLE = 'polite-rewrite';
  const JUDGED_CASES = loadSample(JUDGED_SAMPLE).suite.cases.length;

  /** Nano and cloud answers are labelled, so the judge can pass the cloud answers and fail the Nano ones. */
  function answerJudged(judge: (judgeText: string) => string): Answer {
    return (call) => {
      if (call.text.includes(JUDGE_INTRO)) return Promise.resolve(reply(judge(call.text), 'in_cloud'));
      if (call.text === WARM_UP_PROMPT) return Promise.resolve(reply('OK', 'on_device'));
      const label = call.mode === 'on_device' ? 'Nano' : 'Cloud';
      return Promise.resolve(reply(`${label} rewrite`, call.mode));
    };
  }

  it('AC-16, AC-17: a judged suite sends one grading call covering every answer, and each answer shows its grade', async () => {
    answer = answerJudged((judgeText) =>
      JSON.stringify({
        grades: parseJudgeItems(judgeText).map((item) => ({ id: item.id, pass: item.answer.startsWith('Cloud') })),
      }),
    );
    const { user } = await renderLive({ sample: JUDGED_SAMPLE });
    await runToTheEnd(user);
    await user.click(screen.getByRole('button', { name: 'Next: Results' }));
    await waitFor(() => expect(document.querySelector('[data-verdict]')).toHaveAttribute('data-verdict', 'PREFER_IN_CLOUD'), {
      timeout: 10_000,
    });

    const judgeCalls = sdkCalls.filter((c) => c.text.includes(JUDGE_INTRO));
    expect(judgeCalls).toHaveLength(1);
    const items = parseJudgeItems(judgeCalls[0]?.text ?? '');
    expect(items.filter((i) => i.answer.startsWith('Nano'))).toHaveLength(JUDGED_CASES);
    expect(items.filter((i) => i.answer.startsWith('Cloud'))).toHaveLength(JUDGED_CASES);
    expect(document.querySelectorAll('[data-mark="fail"]').length).toBeGreaterThanOrEqual(JUDGED_CASES);
    expect(document.querySelectorAll('[data-mark="pass"]').length).toBeGreaterThanOrEqual(JUDGED_CASES);
  });

  it('AC-18: a grading reply that is not JSON marks the answers Not graded, and says grading was incomplete', async () => {
    answer = answerJudged(() => 'Both look fine to me.');
    const { user } = await renderLive({ sample: JUDGED_SAMPLE });
    await runToTheEnd(user);
    await user.click(screen.getByRole('button', { name: 'Next: Results' }));

    await waitFor(() => expect(screen.getByText(/Grading was incomplete/)).toBeInTheDocument(), { timeout: 10_000 });
    expect(document.querySelectorAll('[data-mark="not-graded"]').length).toBeGreaterThanOrEqual(JUDGED_CASES);
  });
  it('AC-59: a grading call that gets a 429 shows the fixed message, and the answers stay on screen', async () => {
    const base = answerJudged(() => '');
    answer = (call) => (call.text.includes(JUDGE_INTRO) ? Promise.reject(http429()) : base(call));
    const { user } = await renderLive({ sample: JUDGED_SAMPLE });
    await runToTheEnd(user);
    await user.click(screen.getByRole('button', { name: 'Next: Results' }));

    // The grading notice names the limit inside a longer sentence, so match the message as a substring.
    await waitFor(() => expect(screen.getAllByText(new RegExp(QUOTA_MESSAGE)).length).toBeGreaterThan(0), { timeout: 4_000 });
    expect(sdkCalls.filter((c) => c.text.includes(JUDGE_INTRO))).toHaveLength(1);
    expect(screen.getByRole('heading', { level: 1, name: 'How Nano did' })).toBeInTheDocument();
  });

  it('AC-61: offline with a judged suite, no grading call is made and the notice says grading needs a connection', async () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    answer = answerJudged(() => '');
    const { user } = await renderLive({ sample: JUDGED_SAMPLE });
    await runToTheEnd(user);
    await user.click(screen.getByRole('button', { name: 'Next: Results' }));

    await waitFor(() => expect(screen.getByText(/Grading needs a connection/)).toBeInTheDocument(), { timeout: 4_000 });
    expect(sdkCalls.filter((c) => c.mode === 'in_cloud')).toEqual([]);
  });

  it('AC-61: offline, Nano answers that could not be graded read Not graded (offline)', async () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    answer = answerJudged(() => '');
    const { user } = await renderLive({ sample: JUDGED_SAMPLE });
    await runToTheEnd(user);
    await user.click(screen.getByRole('button', { name: 'Next: Results' }));
    await waitFor(() => expect(screen.getByText(/Grading needs a connection/)).toBeInTheDocument(), { timeout: 10_000 });
    expect(screen.getAllByText('Not graded (offline)').length).toBeGreaterThan(0);
  });
});

describe('App Check rejections through the real adapters', () => {
  function cloudRejection(status: 401 | 403): AIError {
    const text = status === 401 ? 'Unauthorized' : 'Forbidden';
    return new AIError(AIErrorCode.FETCH_ERROR, `Error fetching from https://example.test: [${status} ${text}]`, {
      status,
      statusText: text,
    });
  }

  for (const status of [401, 403] as const) {
    it(`AC-58 setup banner: a cloud HTTP ${status} on every cloud call shows one banner that names App Check and the cause, and Nano still answers every case`, async () => {
      answer = (call) => (call.mode === 'in_cloud' ? Promise.reject(cloudRejection(status)) : answerCorrectly(call));
      const { user } = await renderLive();
      await runToTheEnd(user);

      const banners = document.querySelectorAll('[data-notice="setup"]');
      expect(banners).toHaveLength(1);
      expect(screen.getByRole('alert')).toHaveTextContent('App Check or API setup problem');
      expect(screen.getByRole('alert')).toHaveTextContent(`[${status}`);
      expect(liveRunCalls().filter((c) => c.mode === 'on_device')).toHaveLength(CASES.length);
      expect(liveRunCalls().filter((c) => c.mode === 'in_cloud').length).toBeGreaterThan(0);
    });
  }

  it('AC-58: a cloud 429 through the real adapters shows the quota message and no setup banner', async () => {
    answer = (call) => (call.mode === 'in_cloud' ? Promise.reject(http429()) : answerCorrectly(call));
    const { user } = await renderLive();
    await runToTheEnd(user);

    expect(document.querySelector('[data-notice="setup"]')).toBeNull();
    expect(screen.getByRole('alert')).toHaveTextContent('Cloud limit reached, try again in a minute');
  });
});

describe('suggest a fix and re-run through the real adapters', () => {
  // A rewrite that the scripted Nano model answers correctly; any other prompt makes it answer a wrong category.
  const REWRITE = 'Choose the category named by the main request. Answer with the category only.';

  /** Cloud returns the rewrite for the fix request; Nano is wrong until it sees the rewrite, and the cloud answers are right. */
  function answerWithFix(call: SdkCall) {
    if (call.text.includes(FIX_INTRO)) return Promise.resolve(reply(JSON.stringify({ prompt: REWRITE }), 'in_cloud'));
    if (call.mode === 'on_device' && call.text !== WARM_UP_PROMPT && !call.text.includes(REWRITE)) {
      const expected = expectedOf(call.text);
      const wrong = CASES.map((c) => c.expected).find((e) => e !== expected) ?? expected;
      return Promise.resolve(reply(JSON.stringify({ category: wrong }), 'on_device'));
    }
    return answerCorrectly(call);
  }

  async function runAndOpenFix() {
    answer = answerWithFix;
    const mounted = await renderLive();
    await runToTheEnd(mounted.user);
    await mounted.user.click(screen.getByRole('button', { name: 'Next: Results' }));
    await mounted.user.click(screen.getByRole('button', { name: 'Next: Fix' }));
    await fixReady();
    return mounted.user;
  }

  it('AC-31, AC-32, AC-33, AC-35, AC-36: one cloud fix call shows the rewrite, Re-run on Nano makes only Nano calls with it, and Keep new prompt saves it', async () => {
    const user = await runAndOpenFix();
    expect(liveRunCalls().filter((c) => c.mode === 'on_device').some((c) => !c.text.includes(REWRITE))).toBe(true);

    await user.click(screen.getByRole('button', { name: 'Suggest a fix' }));
    await waitFor(() => expect(screen.getByText('Suggested prompt')).toBeInTheDocument(), { timeout: 10_000 });
    expect(screen.getByText(REWRITE)).toBeInTheDocument();
    expect(sdkCalls.filter((c) => c.text.includes(FIX_INTRO))).toHaveLength(1);
    expect(sdkCalls.filter((c) => c.text.includes(FIX_INTRO))[0]?.mode).toBe('in_cloud');

    const before = sdkCalls.length;
    await user.click(screen.getByRole('button', { name: 'Re-run on Nano' }));
    await waitFor(() => expect(document.querySelector('[data-fix="done"]')).not.toBeNull(), { timeout: 10_000 });
    const rerun = sdkCalls.slice(before);
    expect(rerun).toHaveLength(CASES.length);
    expect(rerun.every((c) => c.mode === 'on_device')).toBe(true);
    expect(rerun.every((c) => c.text.includes(REWRITE))).toBe(true);
    expect(sdkCalls.filter((c) => c.mode === 'in_cloud' && !c.text.includes(FIX_INTRO) && c.text !== WARM_UP_PROMPT)).toHaveLength(
      CASES.length,
    );

    const panel = document.querySelector('[data-fix="done"]') as HTMLElement;
    expect(within(panel).getByText('100%')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Keep new prompt' }));
    expect(screen.getByText(/Kept\. Saved as your copy of/)).toBeInTheDocument();
  });

  it('AC-36: Discard keeps the original prompt and clears the suggestion', async () => {
    const user = await runAndOpenFix();
    await user.click(screen.getByRole('button', { name: 'Suggest a fix' }));
    await waitFor(() => expect(screen.getByText('Suggested prompt')).toBeInTheDocument(), { timeout: 10_000 });

    await user.click(screen.getByRole('button', { name: 'Discard' }));
    expect(screen.queryByText('Suggested prompt')).not.toBeInTheDocument();
    expect(screen.queryByText(REWRITE)).not.toBeInTheDocument();
    expect(screen.queryByText(/Kept\. Saved as your copy of/)).not.toBeInTheDocument();
  });
});
