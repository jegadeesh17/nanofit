export type DeviceStatus =
  | { kind: 'ready' }
  | { kind: 'needs-download' }
  | { kind: 'downloading'; progress: number } // 0..1
  | { kind: 'unavailable'; reason: 'no-api' | 'unsupported-device' | 'unknown'; helpUrl: string };

export interface DeviceProbe {
  status(): Promise<DeviceStatus>;
  /** Call only from a click handler. */
  download(onProgress: (p: number) => void): Promise<DeviceStatus>;
  /** One untimed first call, so cold start is not counted against Nano. Resolves with how long it took. */
  warmUp(): Promise<number>;
}

export const UNAVAILABLE_REASONS: Record<'no-api' | 'unsupported-device' | 'unknown', string> = {
  'no-api': 'This browser has no on-device model API.',
  'unsupported-device': 'This device does not meet the on-device model requirements.',
  unknown: 'Chrome did not report the on-device model as usable.',
};
