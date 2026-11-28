import { describe, expect, it } from 'vitest';
import { currentStage, STAGES, stageIndex } from './stage';

describe('currentStage', () => {
  const base = { phase: 'idle', mode: 'live', stale: false, fix: 'idle' } as const;

  it('stays on Set up before a run and during a recorded replay', () => {
    expect(currentStage(base)).toBe('setup');
    expect(currentStage({ ...base, phase: 'done', mode: 'replay' })).toBe('setup');
  });

  it('follows the live run: warming and running are Run, grading and done are Results', () => {
    expect(currentStage({ ...base, phase: 'warming' })).toBe('run');
    expect(currentStage({ ...base, phase: 'running' })).toBe('run');
    expect(currentStage({ ...base, phase: 'grading' })).toBe('results');
    expect(currentStage({ ...base, phase: 'done' })).toBe('results');
  });

  it('goes back to Set up when the suite was edited after the run', () => {
    expect(currentStage({ ...base, phase: 'done', stale: true })).toBe('setup');
  });

  it('puts every fix status in Fix, except a kept prompt, which is Use it', () => {
    for (const fix of ['requesting', 'proposed', 'warming', 'rerunning', 'grading', 'done', 'quota', 'offline', 'error'] as const) {
      expect(currentStage({ ...base, phase: 'done', fix })).toBe('fix');
    }
    expect(currentStage({ ...base, phase: 'done', fix: 'kept' })).toBe('use');
  });

  it('lists the five stages in order', () => {
    expect(STAGES.map((s) => s.label)).toEqual(['Set up', 'Run', 'Results', 'Fix', 'Use it']);
    expect(stageIndex('fix')).toBe(3);
  });
});
