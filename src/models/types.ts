import type { JsonSchema } from '../suite/types';

export type Side = 'nano' | 'cloud';
export type OutputStatus = 'ok' | 'invalid' | 'timeout' | 'error' | 'unavailable' | 'quota' | 'offline';

export interface CaseOutput {
  status: OutputStatus;
  /** Raw model text when any came back. */
  text: string | null;
  /** JSON value when the suite has a schema and status is 'ok'. */
  parsed: unknown;
  /** Set for 'ok' and 'invalid' only. */
  latencyMs: number | null;
  source: 'on_device' | 'in_cloud' | null;
  /** Short human reason for non-ok statuses. */
  message?: string;
  /** The underlying cause when the short message hides it, for example the setting a setup error names. */
  detail?: string;
}

export interface GenerateRequest {
  side: Side;
  purpose: 'case' | 'judge' | 'fix';
  /** Already composed. */
  text: string;
  schema?: JsonSchema;
  timeoutMs: number;
  signal?: AbortSignal;
}

/** A call in a hybrid mode, made by the hybrid-mode test. */
export interface HybridRequest {
  mode: HybridMode;
  /** Already composed. */
  text: string;
  schema?: JsonSchema;
  /** The device status is Ready; decides pacing and the offline rule. */
  nanoReady: boolean;
  timeoutMs: number;
  signal?: AbortSignal;
}

export interface ModelClient {
  /** Never rejects. */
  generate(req: GenerateRequest): Promise<CaseOutput>;
  /** Never rejects. The output's source is whatever the SDK reports, null when it reports none. */
  generateHybrid(req: HybridRequest): Promise<CaseOutput>;
  /**
   * Waits for each abandoned (stuck) on-device call to settle, but for at most one cap of capMs per call.
   * A call's cap starts at the first idle() that waits for it; a later idle() during that cap waits only
   * for the time left. Once the cap has elapsed the call blocks no idle(), even while it is still running.
   * A second stuck call gets its own cap. Resolves at once when no abandoned call is blocking.
   */
  idle(capMs: number): Promise<void>;
  /** Transport calls started, per side. */
  counts(): Record<Side, number>;
  /** Hybrid transport calls started; never part of counts(). */
  hybridCalls(): number;
}

export interface TransportRequest {
  side: Side;
  text: string;
  schema?: JsonSchema;
}

export interface TransportResult {
  text: string;
  source: 'on_device' | 'in_cloud';
}

/** The hybrid modes NanoFit recommends: which side the SDK tries first. */
export type HybridMode = 'prefer_on_device' | 'prefer_in_cloud';

export interface HybridTransportRequest {
  mode: HybridMode;
  text: string;
  schema?: JsonSchema;
}

export interface HybridTransportResult {
  text: string;
  /** Where the SDK says the answer ran; null when it reports none. */
  source: 'on_device' | 'in_cloud' | null;
}

export type TransportErrorKind = 'quota' | 'offline' | 'unavailable' | 'blocked' | 'config' | 'other';

export class TransportError extends Error {
  kind: TransportErrorKind;
  constructor(kind: TransportErrorKind, message: string) {
    super(message);
    this.name = 'TransportError';
    this.kind = kind;
  }
}

/** The seam: every model call goes through this and nothing else. */
export interface ModelTransport {
  /** Rejects only with TransportError. */
  call(req: TransportRequest, signal: AbortSignal): Promise<TransportResult>;
  /** A call in a hybrid mode, which reports where it ran. Rejects only with TransportError. */
  callHybrid(req: HybridTransportRequest, signal: AbortSignal): Promise<HybridTransportResult>;
}

export interface ModelConfig {
  nanoTimeoutMs: number;
  cloudTimeoutMs: number;
  cloudPerMinute: number;
  isOnline: () => boolean;
  now: () => number;
}
