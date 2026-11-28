import { AIError, AIErrorCode } from 'firebase/ai';
import { describe, expect, it } from 'vitest';
import { FirebaseConfigError } from '../firebase/app';
import { mapError } from './mapError';
import { TransportError, type TransportErrorKind } from './types';

const DEVICE_MODEL_MISSING = 'Inference mode is ONLY_ON_DEVICE, but an on-device model is not available.';

function http(status: number, statusText: string, text = 'boom'): AIError {
  return new AIError(AIErrorCode.FETCH_ERROR, `Error fetching from https://example.test: [${status} ${statusText}] ${text}`, {
    status,
    statusText,
  });
}

const candidateBlocked = { candidates: [{ finishReason: 'SAFETY' }] };
const promptBlocked = { candidates: [], promptFeedback: { blockReason: 'SAFETY' } };

// One row per condition in the error mapping table (AC-58, AC-59, AC-60).
const rows: [name: string, error: unknown, kind: TransportErrorKind][] = [
  ['HTTP 429 (AC-58, AC-59)', http(429, 'Too Many Requests'), 'quota'],
  ['RESOURCE_EXHAUSTED without a status (AC-59)', new AIError(AIErrorCode.ERROR, 'Quota exceeded: RESOURCE_EXHAUSTED'), 'quota'],
  ['fetch-error without an HTTP status (AC-60)', new AIError(AIErrorCode.FETCH_ERROR, 'Error event raised'), 'offline'],
  [
    'the SDK wrapper around a lost connection (AC-60)',
    new AIError(AIErrorCode.ERROR, 'Error fetching from https://example.test: Failed to fetch'),
    'offline',
  ],
  ['a bare Failed to fetch TypeError (AC-60)', new TypeError('Failed to fetch'), 'offline'],
  ['a Firefox network TypeError (AC-60)', new TypeError('NetworkError when attempting to fetch resource.'), 'offline'],
  ['ONLY_ON_DEVICE with no device model', new AIError(AIErrorCode.UNSUPPORTED, DEVICE_MODEL_MISSING), 'unavailable'],
  [
    'LanguageModel API missing in this browser',
    new AIError(AIErrorCode.API_NOT_ENABLED, 'Local LanguageModel API not available in this environment.'),
    'unavailable',
  ],
  [
    'blocked candidate',
    new AIError(AIErrorCode.RESPONSE_ERROR, 'Response error: Candidate was blocked due to SAFETY.', {
      response: candidateBlocked as never,
    }),
    'blocked',
  ],
  [
    'blocked prompt, no candidates',
    new AIError(AIErrorCode.RESPONSE_ERROR, 'Text not available. Response was blocked due to SAFETY', {
      response: promptBlocked as never,
    }),
    'blocked',
  ],
  ['HTTP 401', http(401, 'Unauthorized'), 'config'],
  ['HTTP 403 from App Check or a key restriction', http(403, 'Forbidden'), 'config'],
  [
    'HTTP 403 with the AI API not enabled',
    new AIError(AIErrorCode.API_NOT_ENABLED, 'The Firebase AI SDK requires the Firebase AI API', { status: 403 }),
    'config',
  ],
  ['a missing VITE_ variable', new FirebaseConfigError('VITE_RECAPTCHA_SITE_KEY'), 'config'],
  ['HTTP 500', http(500, 'Internal Server Error'), 'other'],
  ['an AIError with an unrelated code', new AIError(AIErrorCode.INVALID_SCHEMA, 'bad schema'), 'other'],
  ['an unsupported option unrelated to the device', new AIError(AIErrorCode.UNSUPPORTED, 'Cannot set both'), 'other'],
  ['a TypeError that is not a network failure', new TypeError('Cannot read properties of undefined'), 'other'],
  ['an abort', new DOMException('The operation was aborted.', 'AbortError'), 'other'],
  ['a plain Error', new Error('something broke'), 'other'],
  ['a thrown string', 'oops', 'other'],
  ['undefined', undefined, 'other'],
];

describe('mapError', () => {
  it.each(rows)('maps %s to the expected kind', (_name, error, kind) => {
    const mapped = mapError(error);
    expect(mapped).toBeInstanceOf(TransportError);
    expect(mapped.kind).toBe(kind);
  });

  it('returns a TransportError unchanged', () => {
    const original = new TransportError('quota', 'already mapped');
    expect(mapError(original)).toBe(original);
  });

  it('keeps the first 200 characters of an unrecognised message (201 in, 200 out)', () => {
    const mapped = mapError(new Error('x'.repeat(201)));
    expect(mapped.kind).toBe('other');
    expect(mapped.message).toBe('x'.repeat(200));
  });

  it('keeps a message of exactly 200 characters whole', () => {
    expect(mapError(new Error('y'.repeat(200))).message).toBe('y'.repeat(200));
  });

  it('gives an empty or missing message a readable text', () => {
    expect(mapError(new Error('')).message).toBe('Unknown error');
    expect(mapError(null).message).toBe('Unknown error');
  });

  it('prefers quota when a 429 also mentions RESOURCE_EXHAUSTED', () => {
    expect(mapError(http(429, 'Too Many Requests', 'RESOURCE_EXHAUSTED')).kind).toBe('quota');
  });
});
