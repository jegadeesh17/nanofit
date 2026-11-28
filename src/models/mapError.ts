import { FirebaseConfigError } from '../firebase/app';
import { TransportError } from './types';

/** Longest message kept for an unrecognised error. */
const MAX_MESSAGE_LENGTH = 200;

/** Message Chrome, Firefox and Safari give a fetch that never reached a server. */
const NETWORK_TYPE_ERROR = /failed to fetch|networkerror|load failed|network request failed/i;
/** Text the SDK puts (after its own "AI: " prefix) on a non-HTTP failure inside its request helper (the cause is usually a lost connection). */
const SDK_FETCH_WRAPPER = /Error fetching from /;
/** Messages the SDK uses when the on-device model cannot be used. */
const DEVICE_UNAVAILABLE = /on-device model is not available|Chrome AI requested|LanguageModel API not available/i;

/** The parts of the SDK's AIError this module reads. The class is not imported, so a mocked SDK cannot break matching. */
interface SdkErrorShape {
  code: string;
  message: string;
  customErrorData?: { status?: number; response?: unknown };
}

function isSdkError(err: unknown): err is SdkErrorShape {
  return err instanceof Error && typeof (err as { code?: unknown }).code === 'string';
}

function messageOf(err: unknown): string {
  const text = err instanceof Error ? err.message : typeof err === 'string' ? err : '';
  return (text || 'Unknown error').slice(0, MAX_MESSAGE_LENGTH);
}

function fromSdkError(err: SdkErrorShape): TransportError | null {
  const status = err.customErrorData?.status;
  const message = messageOf(err);

  if (status === 429 || err.message.includes('RESOURCE_EXHAUSTED')) return new TransportError('quota', message);
  if (status === 401 || status === 403) return new TransportError('config', message);
  if (err.code === 'response-error' && (err.customErrorData?.response !== undefined || /blocked/i.test(err.message))) {
    return new TransportError('blocked', message);
  }
  if (status === undefined) {
    if (err.code === 'api-not-enabled') return new TransportError('unavailable', message);
    if (err.code === 'unsupported' && DEVICE_UNAVAILABLE.test(err.message)) return new TransportError('unavailable', message);
    if (err.code === 'fetch-error') return new TransportError('offline', message);
    if (err.code === 'error' && SDK_FETCH_WRAPPER.test(err.message)) return new TransportError('offline', message);
  }
  return null;
}

/** The only translation from SDK and platform errors to a TransportError (see the error mapping table). */
export function mapError(err: unknown): TransportError {
  if (err instanceof TransportError) return err;
  if (err instanceof FirebaseConfigError) return new TransportError('config', messageOf(err));
  if (isSdkError(err)) {
    const mapped = fromSdkError(err);
    if (mapped) return mapped;
  } else if (err instanceof TypeError && NETWORK_TYPE_ERROR.test(err.message)) {
    return new TransportError('offline', messageOf(err));
  }
  return new TransportError('other', messageOf(err));
}
