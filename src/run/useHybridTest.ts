import { useCallback, useEffect, useLayoutEffect, useMemo, useReducer, useRef } from 'react';
import type { HybridMode, ModelClient } from '../models/types';
import type { ValidSuite } from '../suite/types';
import { hybridReducer, initialHybridState, runHybrid, suiteSignature, type HybridState } from './hybrid';

export interface HybridEnv {
  client: ModelClient;
  nanoReady: boolean;
  timeoutMs: number;
  settleCapMs: number;
  abandonedCallPolicy: 'continue' | 'wait-for-settle';
}

/**
 * The single owner of hybrid-mode test state. It lives in memory only and is separate from the run state,
 * so nothing a report reads can change. The test starts only from `start`.
 */
export function useHybridTest(env: HybridEnv): {
  state: HybridState;
  running: boolean;
  start: (suite: ValidSuite, mode: HybridMode) => void;
  clear: () => void;
} {
  const [state, dispatch] = useReducer(hybridReducer, initialHybridState);
  const envRef = useRef(env);
  const abortRef = useRef<AbortController | null>(null);

  // Layout effect: the ref must be current before any click handler can run.
  useLayoutEffect(() => {
    envRef.current = env;
  });

  useEffect(() => {
    const abort = () => abortRef.current?.abort();
    window.addEventListener('pagehide', abort);
    return () => {
      window.removeEventListener('pagehide', abort);
      abort();
    };
  }, []);

  const start = useCallback((suite: ValidSuite, mode: HybridMode) => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    const e = envRef.current;
    dispatch({ type: 'start', mode, suiteKey: suiteSignature(suite), caseCount: suite.cases.length });
    void runHybrid(suite, { client: e.client, nanoReady: e.nanoReady }, {
      mode,
      timeoutMs: e.timeoutMs,
      abandonedCallPolicy: e.abandonedCallPolicy,
      settleCapMs: e.settleCapMs,
      signal: controller.signal,
      // Events from a test that was replaced or cleared are dropped.
      onEvent: (event) => {
        if (abortRef.current === controller) dispatch(event);
      },
    });
  }, []);

  const clear = useCallback(() => {
    abortRef.current?.abort();
    abortRef.current = null;
    dispatch({ type: 'clear' });
  }, []);

  return useMemo(() => ({ state, running: state.status === 'running', start, clear }), [state, start, clear]);
}
