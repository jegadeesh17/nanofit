import arithmetic from './recordings/arithmetic-word-problems.json';
import contact from './recordings/contact-to-json.json';
import intent from './recordings/intent-routing.json';
import summary from './recordings/one-sentence-summary.json';
import pii from './recordings/pii-redaction.json';
import polite from './recordings/polite-rewrite.json';
import receipt from './recordings/receipt-extract.json';
import sentiment from './recordings/sentiment.json';
import support from './recordings/support-triage.json';
import reasoning from './recordings/two-step-reasoning.json';
import { CATALOG } from './catalog';
import type { VerdictKind } from '../report/types';
import type { Recording } from './types';

export type { Recording } from './types';

// The recorded support-ticket run is the default. All bundled samples are recordings of live runs; a recording
// may instead carry a `synthetic` block (illustrative data, never measured), which the loader and label still support.
// Order comes from the catalog.
const BY_ID = new Map(([support, receipt, polite, sentiment, intent, contact, summary, pii, arithmetic, reasoning] as unknown as Recording[]).map((r) => [r.suite.id, r]));
const RECORDINGS: Recording[] = CATALOG.map((entry) => {
  const rec = BY_ID.get(entry.id);
  if (!rec) throw new Error(`Catalog sample has no recording: ${entry.id}`);
  return rec;
});

export const DEFAULT_SAMPLE_ID = 'support-triage';

export function listSamples(): { id: string; name: string; synthetic: boolean; taskType: string; verdict: VerdictKind }[] {
  return CATALOG.map((entry) => {
    const r = loadSample(entry.id);
    return { id: r.suite.id, name: r.suite.name, synthetic: r.synthetic !== undefined, taskType: entry.taskType, verdict: r.verdict };
  });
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
