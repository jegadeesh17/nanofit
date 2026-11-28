import { useCallback, useEffect, useRef, useState } from 'react';
import { CONFIG } from '../config';
import type { Case, Suite } from '../suite/types';
import { loadDraft, saveDraft } from './draftStore';

export function newId(): string {
  return typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `id-${Math.random().toString(36).slice(2)}-${Date.now()}`;
}

export function blankSuite(): Suite {
  return { id: newId(), name: 'My suite', prompt: '', schemaText: '', cases: [] };
}

export function blankCase(): Case {
  return { id: newId(), input: '', expected: '' };
}

export function isBlank(suite: Suite): boolean {
  return suite.prompt.trim() === '' && suite.schemaText.trim() === '' && suite.cases.length === 0;
}

/** Owns the authored suite: restores it on load and saves it 300 ms after the last change. */
export function useSuiteDraft() {
  const [draft, setDraft] = useState<Suite | null>(() => loadDraft());
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  useEffect(() => {
    if (!draft) return;
    clearTimeout(timer.current);
    timer.current = setTimeout(() => saveDraft(draft), 300);
    return () => clearTimeout(timer.current);
  }, [draft]);

  const update = useCallback((patch: Partial<Omit<Suite, 'id'>>) => {
    setDraft((d) => (d ? { ...d, ...patch } : d));
  }, []);

  const addCase = useCallback(() => {
    setDraft((d) => (d && d.cases.length < CONFIG.maxCases ? { ...d, cases: [...d.cases, blankCase()] } : d));
  }, []);

  const removeCase = useCallback((id: string) => {
    setDraft((d) => (d ? { ...d, cases: d.cases.filter((c) => c.id !== id) } : d));
  }, []);

  const updateCase = useCallback((id: string, patch: Partial<Omit<Case, 'id'>>) => {
    setDraft((d) => (d ? { ...d, cases: d.cases.map((c) => (c.id === id ? { ...c, ...patch } : c)) } : d));
  }, []);

  return { draft, setDraft, update, addCase, removeCase, updateCase };
}
