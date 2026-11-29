import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { CATALOG } from '../src/samples/catalog';

// Every bundled sample opens as its finished recording on the Results step, in the built app. The recordings are
// read as files because Node cannot import JSON here without an import attribute.
function loadRecording(id: string) {
  return JSON.parse(readFileSync(new URL(`../src/samples/recordings/${id}.json`, import.meta.url), 'utf-8'));
}

const passed = (grades: { result: string }[]) => grades.filter((g) => g.result === 'pass').length;

test('the catalog lists exactly ten samples, each with a recording', () => {
  expect(CATALOG).toHaveLength(10);
  for (const entry of CATALOG) {
    expect(loadRecording(entry.id).suite.cases.length).toBeGreaterThan(0);
  }
});

for (const entry of CATALOG) {
  // AC-40, AC-41, AC-85: the recorded answers, grades, scores and verdict show on load, under the recording label.
  test(`AC-85: ${entry.id} opens on Results with its recording label, verdict, scores and cases`, async ({ page }) => {
    const rec = loadRecording(entry.id);
    const cases: number = rec.suite.cases.length;
    expect(rec.recordedOn, 'bundled samples are measured, not synthetic').toBeDefined();

    await page.goto(`/?scenario=mixed&sample=${entry.id}&step=results`);
    await expect(page.getByRole('heading', { level: 1, name: 'How Nano did' })).toBeVisible();

    const label = page.locator('time', { hasText: /^Recorded on Chrome / });
    await expect(label).toHaveText(`Recorded on Chrome ${rec.recordedOn.chromeVersion} · ${formatDay(rec.recordedOn.date)}`);
    await expect(label).toHaveAttribute('datetime', rec.recordedOn.date);

    await expect(page.locator('section[data-state="ready"][data-verdict]')).toHaveAttribute('data-verdict', rec.verdict);
    await expect(page.getByLabel('ON-DEVICE gauge').getByText(`${passed(rec.grades.nano)} of ${cases} passed`, { exact: true })).toBeVisible();
    await expect(page.getByLabel('CLOUD gauge').getByText(`${passed(rec.grades.cloud)} of ${cases} passed`, { exact: true })).toBeVisible();
    await expect(page.locator('li[data-case]')).toHaveCount(cases);
    await expect(page.getByRole('button', { name: 'Run live' })).toHaveCount(0);
  });
}

/** "2026-11-29" to "29 Nov 2026", the form the results label uses. */
function formatDay(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number);
  const month = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][(m ?? 1) - 1];
  return `${d} ${month} ${y}`;
}
