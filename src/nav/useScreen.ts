import { useCallback, useEffect, useRef, useState } from 'react';
import { parseScreen, screenIndex, screenUrl, stepOf, type ScreenId } from './screens';

export type Direction = 'forward' | 'back';

interface NavState {
  screen: ScreenId;
  /** Which way the last move went, so the transition slides the right way. */
  direction: Direction;
  /** False until the visitor has moved; the first screen does not take focus on load. */
  navigated: boolean;
  /** The furthest step reached, as a position in the step bar (-1 before the first step). */
  furthest: number;
}

/**
 * The current screen, kept in the address as `?step=` so every screen can be linked and survives a reload.
 * Moving pushes a history entry, and the browser's Back and Forward buttons move between screens.
 */
export function useScreen(params: URLSearchParams) {
  const [nav, setNav] = useState<NavState>(() => {
    const screen = parseScreen(params.get('step'));
    return { screen, direction: 'forward', navigated: false, furthest: stepOf(screen) };
  });
  const current = useRef(nav.screen);

  const move = useCallback((id: ScreenId, restart: boolean) => {
    setNav((prev) => ({
      screen: id,
      direction: screenIndex(id) >= screenIndex(prev.screen) ? 'forward' : 'back',
      navigated: true,
      furthest: restart ? stepOf(id) : Math.max(prev.furthest, stepOf(id)),
    }));
  }, []);

  /** Go to a screen. `restart` forgets how far the visitor had got, for starting over. */
  const go = useCallback(
    (id: ScreenId, options: { restart?: boolean } = {}) => {
      if (id === current.current && !options.restart) return;
      current.current = id;
      window.history.pushState(null, '', screenUrl(window.location, id));
      move(id, options.restart === true);
    },
    [move],
  );

  useEffect(() => {
    const onPop = () => {
      const id = parseScreen(new URLSearchParams(window.location.search).get('step'));
      current.current = id;
      move(id, false);
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, [move]);

  return { screen: nav.screen, direction: nav.direction, navigated: nav.navigated, furthest: nav.furthest, go };
}
