export interface CatalogEntry {
  id: string;
  /** The task type shown next to the sample name in the chooser. */
  taskType: string;
}

/** The bundled samples in display order. Every id here has a recording in `recordings/`. */
export const CATALOG: CatalogEntry[] = [
  { id: 'support-triage', taskType: 'Ticket triage (label)' },
  { id: 'receipt-extract', taskType: 'Receipt to JSON' },
  { id: 'polite-rewrite', taskType: 'Polite rewrite' },
];

/**
 * Samples whose suites are written (`suites/<id>.json`) but not yet recorded. They are not shown in the app;
 * each moves into CATALOG when its recording is added.
 */
export const PENDING_SAMPLES: CatalogEntry[] = [
  { id: 'sentiment', taskType: 'Sentiment (label)' },
  { id: 'intent-routing', taskType: 'Intent routing (label)' },
  { id: 'contact-to-json', taskType: 'Contact details to JSON' },
  { id: 'one-sentence-summary', taskType: 'One-sentence summary' },
  { id: 'pii-redaction', taskType: 'PII redaction' },
  { id: 'arithmetic-word-problems', taskType: 'Arithmetic word problems (number)' },
  { id: 'two-step-reasoning', taskType: 'Two-step reasoning' },
];
