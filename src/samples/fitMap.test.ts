import { describe, expect, it } from 'vitest';
import { buildReport } from '../report/report';
import { validateSuite } from '../suite/validate';
import { fitMapGroups, fitMapRows, formatGap, type FitMapRow } from './fitMap';
import { listSamples, loadSample } from './index';

const row = (id: string, nanoScore: number, verdict: FitMapRow['verdict']): FitMapRow => ({
  id,
  name: id,
  taskType: 'x',
  caseCount: 8,
  nanoScore,
  cloudScore: 100,
  gap: nanoScore - 100,
  gapLabel: formatGap(nanoScore - 100),
  verdict,
});

describe('fitMapRows', () => {
  const rows = fitMapRows();

  it('AC-98: has one row per bundled sample, in catalog order, with its name and task type', () => {
    expect(rows).toHaveLength(10);
    expect(rows.map((r) => r.id)).toEqual(listSamples().map((s) => s.id));
    for (const s of listSamples()) {
      const r = rows.find((x) => x.id === s.id);
      expect(r?.name).toBe(s.name);
      expect(r?.taskType).toBe(s.taskType);
    }
  });

  it('AC-98: scores equal the report built from each recording, and the verdict equals the stored one', () => {
    for (const r of rows) {
      const rec = loadSample(r.id);
      const valid = validateSuite(rec.suite);
      if (!valid.ok) throw new Error(`invalid sample ${r.id}`);
      const report = buildReport({ suite: valid.suite, outputs: rec.outputs, grades: rec.grades });
      expect(r.nanoScore, r.id).toBe(report.nano?.score);
      expect(r.cloudScore, r.id).toBe(report.cloud?.score);
      expect(r.verdict, r.id).toBe(rec.verdict);
      expect(report.verdict.kind, r.id).toBe(rec.verdict);
      expect(r.caseCount, r.id).toBe(rec.suite.cases.length);
    }
  });

  it('AC-99: the gap is the shown Nano score minus the shown cloud score, with its sign', () => {
    for (const r of rows) {
      expect(r.gap, r.id).toBe(r.nanoScore - r.cloudScore);
      expect(r.gapLabel, r.id).toBe(formatGap(r.gap));
    }
  });

  it('AC-97: every recording has 4 to 8 cases, so the caveat "4 to 8 cases each" stays true', () => {
    for (const r of rows) {
      expect(r.caseCount, r.id).toBeGreaterThanOrEqual(4);
      expect(r.caseCount, r.id).toBeLessThanOrEqual(8);
    }
  });
});

describe('formatGap', () => {
  it('AC-99: signs the difference in points', () => {
    expect(formatGap(5)).toBe('+5 pts');
    expect(formatGap(0)).toBe('0 pts');
    expect(formatGap(-13)).toBe('-13 pts');
  });
});

describe('fitMapGroups', () => {
  it('AC-100: always three groups in verdict order, with the counts summing to ten', () => {
    const groups = fitMapGroups();
    expect(groups.map((g) => g.verdict)).toEqual(['PREFER_ON_DEVICE', 'BORDERLINE', 'PREFER_IN_CLOUD']);
    expect(groups.map((g) => g.heading)).toEqual(['Nano is good enough', 'Borderline', 'Use the cloud']);
    expect(groups.reduce((n, g) => n + g.rows.length, 0)).toBe(10);
    for (const g of groups) for (const r of g.rows) expect(r.verdict).toBe(g.verdict);
  });

  it('AC-100: within a group the rows run from the highest Nano score down', () => {
    for (const g of fitMapGroups()) {
      const scores = g.rows.map((r) => r.nanoScore);
      expect(scores).toEqual([...scores].sort((a, b) => b - a));
    }
  });

  it('AC-100: ties keep the order the rows were given in (catalog order)', () => {
    const rows = [row('a', 80, 'BORDERLINE'), row('b', 90, 'PREFER_ON_DEVICE'), row('c', 80, 'BORDERLINE'), row('d', 90, 'PREFER_ON_DEVICE'), row('e', 80, 'BORDERLINE')];
    const groups = fitMapGroups(rows);
    expect(groups[0]?.rows.map((r) => r.id)).toEqual(['b', 'd']);
    expect(groups[1]?.rows.map((r) => r.id)).toEqual(['a', 'c', 'e']);
  });

  it('AC-100: a group with no rows is kept, with no rows', () => {
    const groups = fitMapGroups([row('a', 95, 'PREFER_ON_DEVICE')]);
    expect(groups).toHaveLength(3);
    expect(groups[1]?.rows).toEqual([]);
    expect(groups[2]?.rows).toEqual([]);
  });

  it('AC-94: every group holds at least one bundled sample', () => {
    for (const g of fitMapGroups()) expect(g.rows.length, g.verdict).toBeGreaterThan(0);
  });
});
