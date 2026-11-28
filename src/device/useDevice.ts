import { useCallback, useEffect, useState } from 'react';
import type { DeviceProbe, DeviceStatus } from './types';

/** Reads the Nano status once and exposes the download action. Download must be called from a click handler. */
export function useDevice(probe: DeviceProbe) {
  const [status, setStatus] = useState<DeviceStatus | null>(null);

  useEffect(() => {
    let live = true;
    probe.status().then((s) => {
      if (live) setStatus(s);
    });
    return () => {
      live = false;
    };
  }, [probe]);

  const download = useCallback(async () => {
    setStatus({ kind: 'downloading', progress: 0 });
    const next = await probe.download((progress) => setStatus({ kind: 'downloading', progress }));
    setStatus(next);
  }, [probe]);

  return { status, download };
}
