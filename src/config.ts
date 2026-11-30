/** Every tunable number in one place. */
export const CONFIG = {
  maxCases: 10,
  tokenLimit: 9216,
  charsPerToken: 4,
  labelMaxChars: 32,
  nanoTimeoutMs: 20_000,
  cloudTimeoutMs: 30_000,
  hybridTimeoutMs: 20_000,
  judgeTimeoutMs: 60_000,
  fixTimeoutMs: 60_000,
  abandonedCallPolicy: 'wait-for-settle' as 'continue' | 'wait-for-settle',
  settleCapMs: 20_000,
  cloudPerMinute: 12,
  cloudModel: 'gemini-3.5-flash-lite',
  verdict: { preferOnDeviceMin: 90, borderlineMin: 60 },
  draftKey: 'nanofit.draft.v1',
  nanoHelpUrl: 'https://developer.chrome.com/docs/ai/get-started',
} as const;

export type VerdictThresholds = { preferOnDeviceMin: number; borderlineMin: number };

/**
 * Options for creating the on-device model session: English text in, English text out, and greedy
 * decoding (topK 1, temperature 0) so a suite gives the same Nano answers every run.
 */
export const DEVICE_CREATE_OPTIONS: {
  expectedInputs: { type: 'text'; languages: string[] }[];
  expectedOutputs: { type: 'text'; languages: string[] }[];
  topK: number;
  temperature: number;
} = {
  expectedInputs: [{ type: 'text', languages: ['en'] }],
  expectedOutputs: [{ type: 'text', languages: ['en'] }],
  topK: 1,
  temperature: 0,
};
