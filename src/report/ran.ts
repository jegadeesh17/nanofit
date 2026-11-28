import type { CaseOutput } from '../models/types';

/**
 * Statuses and marks of a case the model never ran: no call was made, or none could be made (AC-66).
 * Every other status, including timeout, invalid output and error, means the call was made and returned or settled.
 */
const NOT_RUN: ReadonlySet<string> = new Set(['unavailable', 'quota', 'offline']);

/** The one definition of "a case ran": the model's call was made and returned or settled. Accepts an output status or a cell mark. */
export function caseRan(statusOrMark: string): boolean {
  return !NOT_RUN.has(statusOrMark);
}

/** How many of these outputs ran. */
export function countRan(outputs: readonly CaseOutput[]): number {
  return outputs.filter((o) => caseRan(o.status)).length;
}
