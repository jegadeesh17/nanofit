import polite from './recordings/polite-rewrite.json';
import receipt from './recordings/receipt-extract.json';
import support from './recordings/support-triage.json';
import type { Recording } from './types';

export type { Recording } from './types';

// The recorded support-ticket run is the default. All bundled samples are recordings of live runs; a recording
// may instead carry a `synthetic` block (illustrative data, never measured), which the loader and label still support.
const RECORDINGS: Recording[] = [support, receipt, polite] as unknown as Recording[];

export const DEFAULT_SAMPLE_ID = 'support-triage';

export function listSamples(): { id: string; name: string; synthetic: boolean }[] {
  return RECORDINGS.map((r) => ({ id: r.suite.id, name: r.suite.name, synthetic: r.synthetic !== undefined }));
}

export function loadSample(id: string): Recording {
  const found = RECORDINGS.find((r) => r.suite.id === id);
  if (!found) throw new Error(`Unknown sample suite: ${id}`);
  return found;
}

export function hasSample(id: string): boolean {
  return RECORDINGS.some((r) => r.suite.id === id);
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "27 Nov 2026" from a YYYY-MM-DD date. */
export function formatRecordedDate(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number);
  if (!y || !m || !d) return iso;
  return `${d} ${MONTHS[m - 1] ?? ''} ${y}`;
}

/** The label shown wherever a replayed recording appears. */
export function provenanceLabel(rec: Pick<Recording, 'recordedOn' | 'synthetic'>): string {
  if (rec.recordedOn) return `Recorded on Chrome ${rec.recordedOn.chromeVersion} · ${formatRecordedDate(rec.recordedOn.date)}`;
  return 'Synthetic demo data';
}
