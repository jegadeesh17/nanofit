import { STAGES, stageIndex, type StageId } from '../run/stage';

/** The welcome screen, the five numbered steps, and the fit map, which is a view of its own and not a step. */
export type ScreenId = 'welcome' | StageId | 'fitmap';

export const SCREENS: readonly ScreenId[] = ['welcome', ...STAGES.map((s) => s.id), 'fitmap'];

export const screenIndex = (id: ScreenId) => SCREENS.indexOf(id);

/** Position in the step bar; the welcome screen and the fit map sit outside the steps. */
export const stepOf = (id: ScreenId) => (id === 'welcome' || id === 'fitmap' ? -1 : stageIndex(id));

/** The screen named by a `?step=` value; anything unknown falls back to the welcome screen. */
export function parseScreen(value: string | null | undefined): ScreenId {
  return SCREENS.find((id) => id === value) ?? 'welcome';
}

/**
 * The page address for a screen: the current address with `step` set.
 * Other parameters stay, so a scenario or sample survives navigation; `autorun` is dropped so a reload never starts a run again.
 */
export function screenUrl(location: Pick<Location, 'pathname' | 'search' | 'hash'>, id: ScreenId): string {
  const params = new URLSearchParams(location.search);
  params.delete('autorun');
  if (id === 'welcome') params.delete('step');
  else params.set('step', id);
  const query = params.toString();
  return `${location.pathname}${query ? `?${query}` : ''}${location.hash}`;
}
