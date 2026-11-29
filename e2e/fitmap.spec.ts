import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { CATALOG } from '../src/samples/catalog';

// The in-app fit map (AC-96 to AC-106), in the fake build. The page does not expose its call counters, so zero model
// calls is checked at the seam in src/App.fitMap.test.tsx; here the checks are what the visitor can see: replay
// labels, no run controls, and no request that leaves the dev server.

const TITLE = 'Where Gemini Nano is good enough';
const fitMapHeading = (page: Page) => page.getByRole('heading', { level: 1, name: TITLE });
const recordedName = (id: string): string => JSON.parse(readFileSync(new URL(`../src/samples/recordings/${id}.json`, import.meta.url), 'utf-8')).suite.name;

test('AC-96: the welcome screen keeps its two buttons and adds a link that opens the fit map', async ({ page }) => {
  await page.goto('/?scenario=mixed');
  await expect(page.getByRole('button', { name: 'See an example result' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Test my own prompt' })).toBeVisible();
  await page.getByRole('link', { name: 'Compare all 10 samples' }).click();
  await expect(fitMapHeading(page)).toBeVisible();
  await expect(page).toHaveURL(/[?&]step=fitmap/);
  await expect(page).toHaveTitle('Fit map · NanoFit');
});

test('AC-96: the Set up step shows the link above its sample list', async ({ page }) => {
  await page.goto('/?scenario=mixed&step=setup');
  const link = page.getByRole('link', { name: 'Compare all samples' });
  const list = page.getByRole('group', { name: 'Start from a sample' });
  const [linkBox, listBox] = [await link.boundingBox(), await list.boundingBox()];
  expect(linkBox!.y + linkBox!.height).toBeLessThanOrEqual(listBox!.y + 1);
  await link.click();
  await expect(fitMapHeading(page)).toBeVisible();
});

test('AC-97, AC-98, AC-100, AC-106: a table of ten rows in three groups, with no step bar', async ({ page }) => {
  await page.goto('/?scenario=mixed&step=fitmap');
  await expect(fitMapHeading(page)).toBeVisible();
  await expect(page.getByText('Covers 10 tasks with 4 to 8 cases each, recorded on one PC. A hint, not a benchmark.')).toBeVisible();
  const table = page.getByRole('table');
  await expect(table.getByRole('columnheader')).toHaveText(['Sample', 'Task type', 'Nano', 'Cloud', 'Gap', 'Verdict', 'Action']);
  await expect(table.locator('tbody > tr:has(td)')).toHaveCount(10);
  await expect(table.locator('th[scope="rowgroup"]')).toHaveText([/^Nano is good enough \(\d+ samples?\)$/, /^Borderline \(\d+ samples?\)$/, /^Use the cloud \(\d+ samples?\)$/]);
  await expect(page.getByRole('navigation', { name: 'Steps' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: /^Next/ })).toHaveCount(0);
});

test('AC-103: Back returns to the welcome screen from the welcome link, and to Set up from the Set up link', async ({ page }) => {
  await page.goto('/?scenario=mixed');
  await page.getByRole('link', { name: 'Compare all 10 samples' }).click();
  await expect(fitMapHeading(page)).toBeVisible();
  await page.getByRole('button', { name: 'Back', exact: true }).click();
  await expect(page.getByRole('button', { name: 'See an example result' })).toBeVisible();

  await page.getByRole('button', { name: 'Test my own prompt' }).click();
  await page.getByRole('radio', { name: 'Polite rewrite' }).check();
  await page.getByRole('link', { name: 'Compare all samples' }).click();
  await expect(fitMapHeading(page)).toBeVisible();
  await page.getByRole('button', { name: 'Back', exact: true }).click();
  await expect(page.getByRole('group', { name: 'Start from a sample' })).toBeVisible();
  await expect(page.getByRole('radio', { name: 'Polite rewrite' })).toBeChecked();
});

test('AC-103: after a reload Back goes to the welcome screen, even when the fit map was opened from Set up', async ({ page }) => {
  await page.goto('/?scenario=mixed&step=setup');
  await page.getByRole('link', { name: 'Compare all samples' }).click();
  await expect(fitMapHeading(page)).toBeVisible();
  await page.reload();
  await expect(fitMapHeading(page)).toBeVisible();
  await page.getByRole('button', { name: 'Back', exact: true }).click();
  await expect(page.getByRole('button', { name: 'See an example result' })).toBeVisible();
});

test('AC-103: the browser Back and Forward buttons move between the welcome screen and the fit map', async ({ page }) => {
  await page.goto('/?scenario=mixed');
  await page.getByRole('link', { name: 'Compare all 10 samples' }).click();
  await expect(fitMapHeading(page)).toBeVisible();
  await page.goBack();
  await expect(page.getByRole('button', { name: 'See an example result' })).toBeVisible();
  await page.goForward();
  await expect(fitMapHeading(page)).toBeVisible();
});

for (const scenario of ['mixed', 'nano-unavailable']) {
  test(`AC-102, AC-104: "Open result" shows the recording in replay and nothing leaves the dev server (${scenario})`, async ({ page }) => {
    const origin = 'localhost';
    const external: string[] = [];
    page.on('request', (r) => {
      const url = new URL(r.url());
      if (!/^https?:$/.test(url.protocol)) return;
      if (url.hostname !== origin) external.push(r.url());
    });
    await page.goto(`/?scenario=${scenario}`);
    await page.getByRole('link', { name: 'Compare all 10 samples' }).click();
    await expect(fitMapHeading(page)).toBeVisible();
    await page.getByRole('button', { name: 'Back', exact: true }).click();
    await page.getByRole('link', { name: 'Compare all 10 samples' }).click();

    const entry = CATALOG[3]!;
    await page.getByRole('button', { name: `Open result: ${recordedName(entry.id)}` }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'How Nano did' })).toBeVisible();
    await expect(page.locator('time', { hasText: /^Recorded on Chrome / })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Run live' })).toHaveCount(0);
    expect(external).toEqual([]);
  });
}

test('AC-101: clicking a column header leaves the rows where they were', async ({ page }) => {
  await page.goto('/?scenario=mixed&step=fitmap');
  const names = () => page.locator('tbody th[scope="row"]').allTextContents();
  const before = await names();
  expect(before).toHaveLength(10);
  for (const header of await page.getByRole('columnheader').all()) await header.click({ force: true });
  expect(await names()).toEqual(before);
});

test.describe('AC-105: on a 390 px phone', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test('has no horizontal scroll, shows every name in full, and every "Open result" can be clicked', async ({ page }) => {
    await page.goto('/?scenario=mixed&step=fitmap');
    await expect(fitMapHeading(page)).toBeVisible();
    await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished)));
    const { scrollWidth, clientWidth } = await page.evaluate(() => ({ scrollWidth: document.documentElement.scrollWidth, clientWidth: document.documentElement.clientWidth }));
    expect(scrollWidth).toBeLessThanOrEqual(clientWidth);

    // A name is fully visible when its text is not clipped: the cell is at least as wide as the text needs.
    const clipped = await page.evaluate(() =>
      [...document.querySelectorAll<HTMLElement>('tbody th[scope="row"]')].filter((el) => el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1).map((el) => el.textContent),
    );
    expect(clipped).toEqual([]);

    const buttons = page.getByRole('button', { name: /^Open result: / });
    await expect(buttons).toHaveCount(10);
    for (const b of await buttons.all()) {
      await b.scrollIntoViewIfNeeded();
      await expect(b).toBeVisible();
      const box = (await b.boundingBox())!;
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(390);
    }
    await buttons.nth(9).click();
    await expect(page.getByRole('heading', { level: 1, name: 'How Nano did' })).toBeVisible();
  });
});
