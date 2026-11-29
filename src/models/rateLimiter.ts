/**
 * Allows at most `limit` acquisitions in any rolling 60 s window and makes
 * callers wait rather than fail, so back-to-back runs slow down instead of
 * hitting the free-tier quota.
 */
export function createRateLimiter(limit: number, now: () => number) {
  const stamps: number[] = [];
  const WINDOW_MS = 60_000;

  function prune(t: number): void {
    while (stamps.length > 0 && t - (stamps[0] as number) >= WINDOW_MS) stamps.shift();
  }

  /** True when a cloud call could start right now without waiting. */
  function hasFreeSlot(): boolean {
    prune(now());
    return stamps.length < limit;
  }

  /** Records a call in the window without waiting: one that started without a slot and was answered in the cloud. */
  function note(): void {
    const t = now();
    prune(t);
    stamps.push(t);
  }

  async function acquire(): Promise<void> {
    for (;;) {
      const t = now();
      prune(t);
      if (stamps.length < limit) {
        stamps.push(t);
        return;
      }
      const waitMs = WINDOW_MS - (t - (stamps[0] as number));
      await new Promise<void>((resolve) => setTimeout(resolve, Math.max(waitMs, 1)));
    }
  }

  return { acquire, hasFreeSlot, note };
}
