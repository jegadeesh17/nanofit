import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { CATALOG } from '../src/samples/catalog';
import { VERDICT_TEXT } from '../src/ui/VerdictBlock';

const VIEWPORTS = [
  { name: 'desktop', width: 1440, height: 900 },
  { name: 'phone', width: 390, height: 844 },
];

const SCREENS = ['', 'setup', 'run', 'results', 'fix', 'use'];

/** The widest the page gets over `ms` milliseconds, sampled every frame, so a slide-in that overflows is caught while it plays. */
async function widestScrollWidth(page: Page, ms: number): Promise<number> {
  return page.evaluate(
    (duration) =>
      new Promise<number>((resolve) => {
        let widest = 0;
        const start = performance.now();
        const tick = () => {
          widest = Math.max(widest, document.documentElement.scrollWidth);
          if (performance.now() - start < duration) requestAnimationFrame(tick);
          else resolve(widest);
        };
        tick();
      }),
    ms,
  );
}

for (const viewport of VIEWPORTS) {
  test.describe(`on ${viewport.name}`, () => {
    test.use({ viewport: { width: viewport.width, height: viewport.height } });

    test(`no screen scrolls sideways, during or after its slide-in, on ${viewport.name}`, async ({ page }) => {
      for (const step of SCREENS) {
        await page.goto(`/?scenario=mixed${step ? `&step=${step}` : ''}`);
        const during = await widestScrollWidth(page, 900);
        expect(during, `${step || 'welcome'} while sliding in`).toBeLessThanOrEqual(viewport.width);
        const after = await page.evaluate(() => document.documentElement.scrollWidth);
        expect(after, `${step || 'welcome'} after sliding in`).toBeLessThanOrEqual(viewport.width);
      }
    });

    // The focus ring is 2 px wide with a 2 px offset (DESIGN.md), so it reaches 4 px outside a full-width toggle.
    for (const name of ['Latency details', 'How this was measured']) {
      test(`the "${name}" toggle shows its full focus ring on ${viewport.name}`, async ({ page }) => {
        await page.goto('/?scenario=mixed&step=results');
        const toggle = page.getByRole('button', { name });
        await expect(toggle).toBeVisible();
        await page.waitForTimeout(700);
        await page.locator('h1').focus();
        for (let i = 0; i < 60; i++) {
          await page.keyboard.press('Tab');
          if (await toggle.evaluate((el) => el === document.activeElement)) break;
        }
        await expect(toggle).toBeFocused();

        const ring = await toggle.evaluate((el) => {
          const style = getComputedStyle(el);
          const box = el.getBoundingClientRect();
          const main = (el.closest('main') as HTMLElement).getBoundingClientRect();
          return {
            width: style.outlineWidth,
            offset: style.outlineOffset,
            style: style.outlineStyle,
            roomLeft: box.left - main.left,
            roomRight: main.right - box.right,
          };
        });
        expect(ring.style).toBe('solid');
        expect(ring.width).toBe('2px');
        expect(ring.offset).toBe('2px');
        // The clipping box has at least the ring's 4 px of room on each side.
        expect(ring.roomLeft).toBeGreaterThanOrEqual(4);
        expect(ring.roomRight).toBeGreaterThanOrEqual(4);
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(viewport.width);
      });
    }
  });
}

test('the Copy code button lines up with the left edge of the code block on a phone', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/?scenario=mixed&step=use');
  const button = page.getByRole('button', { name: 'Copy code' });
  const code = page.getByLabel('Code snippet');
  await expect(button).toBeVisible();
  await page.waitForTimeout(700);
  const [b, c] = await Promise.all([button.boundingBox(), code.boundingBox()]);
  expect(b && c).toBeTruthy();
  expect(Math.abs((b as { x: number }).x - (c as { x: number }).x)).toBeLessThanOrEqual(1);
});

// Fake scenario "quota": the cloud answers two cases, then hits its limit.
test('a cloud that ran 2 of 8 cases shows a partial gauge, not a Fail band', async ({ page }) => {
  await page.goto('/?scenario=quota&step=run&autorun=1');
  const toResults = page.getByRole('button', { name: /Next: Results/ });
  await expect(toResults).toBeEnabled({ timeout: 45_000 });
  await toResults.click();
  const cloud = page.getByLabel('CLOUD gauge');
  await expect(cloud.getByText('Partial', { exact: true })).toBeVisible();
  await expect(cloud).toContainText('ran 2 of 8');
  await expect(cloud.getByText('Fail', { exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: /Passed \(6\)/ })).toContainText('4 cases: cloud limit reached');
});

/** The catalog's samples as the chooser shows them. The recordings are read as files because Node cannot import JSON here without an attribute. */
function listSamples() {
  return CATALOG.map((entry) => {
    const recording = JSON.parse(readFileSync(new URL(`../src/samples/recordings/${entry.id}.json`, import.meta.url), 'utf-8'));
    return { id: entry.id, name: recording.suite.name as string, taskType: entry.taskType, verdict: recording.verdict as keyof typeof VERDICT_TEXT, synthetic: recording.synthetic !== undefined };
  });
}

// AC-88: the sample chooser on a 390 px phone. Rows are derived from the catalog, so this holds for any number of samples.
test('AC-88: the sample chooser fits a 390 px screen and every row is readable and selectable', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/?scenario=mixed&step=setup');
  const chooser = page.getByRole('group', { name: 'Start from a sample' });
  await expect(chooser).toBeVisible();
  await page.waitForTimeout(700);

  const samples = listSamples();
  const radios = chooser.getByRole('radio');
  await expect(radios).toHaveCount(samples.length);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);

  for (const [i, sample] of samples.entries()) {
    const row = chooser.locator('label').nth(i);
    await row.scrollIntoViewIfNeeded();
    const name = row.locator('[id$="-name-' + i + '"]');
    await expect(name).toHaveText(sample.synthetic ? `${sample.name} (synthetic)` : sample.name);
    const verdict = row.locator('[class*="verdict"]');
    await expect(verdict).toBeVisible();
    await expect(verdict).toContainText(VERDICT_TEXT[sample.verdict]);
    await expect(row.locator('[class*="taskType"]')).toBeVisible();
    await expect(row.locator('[class*="taskType"]')).toHaveText(sample.taskType);

    const fit = await row.evaluate((el) => {
      const nameEl = el.querySelector('[id*="-name-"]') as HTMLElement;
      const box = el.getBoundingClientRect();
      const inside = [...el.querySelectorAll<HTMLElement>('[id*="-name-"], [class*="taskType"], [class*="verdict"]')].map((n) => n.getBoundingClientRect());
      return {
        height: box.height,
        // The name wraps rather than clips: nothing is hidden by overflow or an ellipsis.
        nameClipped: nameEl.scrollWidth > nameEl.clientWidth || getComputedStyle(nameEl).textOverflow === 'ellipsis',
        left: Math.min(box.left, ...inside.map((r) => r.left)),
        right: Math.max(box.right, ...inside.map((r) => r.right)),
      };
    });
    expect(fit.height, `${sample.id} touch target`).toBeGreaterThanOrEqual(44);
    expect(fit.nameClipped, `${sample.id} name`).toBe(false);
    expect(fit.left, `${sample.id} left edge`).toBeGreaterThanOrEqual(0);
    expect(fit.right, `${sample.id} right edge`).toBeLessThanOrEqual(390);

    await row.click();
    await expect(radios.nth(i)).toBeChecked();
  }

  const newSuite = page.getByRole('button', { name: 'New suite…' });
  await newSuite.scrollIntoViewIfNeeded();
  const box = await newSuite.boundingBox();
  expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
  expect((box?.x ?? -1) + (box?.width ?? 0)).toBeLessThanOrEqual(390);
  await newSuite.click();
  await expect(page.getByRole('dialog', { name: 'Edit suite' })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});
