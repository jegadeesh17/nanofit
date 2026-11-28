import { CONFIG } from '../config';
import type { Case, Suite } from '../suite/types';

function isCase(v: unknown): v is Case {
  if (typeof v !== 'object' || v === null) return false;
  const c = v as Record<string, unknown>;
  return typeof c.id === 'string' && typeof c.input === 'string' && typeof c.expected === 'string';
}

function isSuite(v: unknown): v is Suite {
  if (typeof v !== 'object' || v === null) return false;
  const s = v as Record<string, unknown>;
  return (
    typeof s.id === 'string' &&
    typeof s.name === 'string' &&
    typeof s.prompt === 'string' &&
    typeof s.schemaText === 'string' &&
    Array.isArray(s.cases) &&
    s.cases.every(isCase)
  );
}

/** Returns the stored draft, or null when there is none or it cannot be read. Never throws. */
export function loadDraft(): Suite | null {
  try {
    const raw = localStorage.getItem(CONFIG.draftKey);
    if (raw === null) return null;
    const parsed: unknown = JSON.parse(raw);
    return isSuite(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

/** Never throws; a full or blocked store just means the draft is not kept. */
export function saveDraft(suite: Suite): void {
  try {
    localStorage.setItem(CONFIG.draftKey, JSON.stringify(suite));
  } catch {
    // Storage can be full or blocked (private mode); the draft stays in memory.
  }
}
