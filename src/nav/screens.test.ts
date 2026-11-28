import { describe, expect, it } from 'vitest';
import { parseScreen, SCREENS, screenUrl, stepOf } from './screens';

describe('parseScreen', () => {
  it('reads each known screen and falls back to welcome for anything else', () => {
    for (const id of SCREENS) expect(parseScreen(id)).toBe(id);
    expect(parseScreen(null)).toBe('welcome');
    expect(parseScreen('')).toBe('welcome');
    expect(parseScreen('Results')).toBe('welcome');
    expect(parseScreen('../admin')).toBe('welcome');
  });

  it('puts the welcome screen before the five steps', () => {
    expect(SCREENS).toEqual(['welcome', 'setup', 'run', 'results', 'fix', 'use']);
    expect(stepOf('welcome')).toBe(-1);
    expect(stepOf('use')).toBe(4);
  });
});

describe('screenUrl', () => {
  const at = (search: string) => ({ pathname: '/app/', search, hash: '' });

  it('sets step and keeps the other parameters', () => {
    expect(screenUrl(at('?scenario=quota'), 'run')).toBe('/app/?scenario=quota&step=run');
    expect(screenUrl(at('?step=setup&sample=receipt-extract'), 'results')).toBe('/app/?step=results&sample=receipt-extract');
  });

  it('drops autorun so a reload never starts another run', () => {
    expect(screenUrl(at('?scenario=quota&step=run&autorun=1'), 'results')).toBe('/app/?scenario=quota&step=results');
  });

  it('leaves no step on the welcome screen', () => {
    expect(screenUrl(at('?step=use'), 'welcome')).toBe('/app/');
    expect(screenUrl(at('?step=use&scenario=mixed'), 'welcome')).toBe('/app/?scenario=mixed');
  });
});
