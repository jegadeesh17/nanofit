/**
 * Allows at most `limit` acquisitions in any rolling 60 s window and makes
 * callers wait rather than fail, so back-to-back runs slow down instead of
 * hitting the free-tier quota.
 */
export function createRateLimiter(limit: number, now: () => number) {
  const stamps: number[] = [];
  const WINDOW_MS = 60_000;

  async function acquire(): Promise<void> {
    for (;;) {
      const t = now();
      while (stamps.length > 0 && t - (stamps[0] as number) >= WINDOW_MS) stamps.shift();
      if (stamps.length < limit) {
        stamps.push(t);
        return;
      }
      const waitMs = WINDOW_MS - (t - (stamps[0] as number));
      await new Promise<void>((resolve) => setTimeout(resolve, Math.max(waitMs, 1)));
    }
  }

  return { acquire };
}
