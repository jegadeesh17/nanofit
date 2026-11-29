import { expect, test, type Page } from '@playwright/test';

// On a short laptop window the verdict is the focal moment of the Results screen. Neither the Back and Next row nor
// the chrome above may hide it (DESIGN.md: the verdict is the product).
const LAPTOP_VIEWPORTS = [
  { width: 1366, height: 625 },
  { width: 1440, height: 760 },
  // Just above the compact range, where the row stays in the flow but the spacing is not tightened.
  { width: 1280, height: 800 },
];

const SCENARIOS = [
  { name: 'recorded Nano', query: '?sample=support-triage&step=results' },
  { name: 'Nano unavailable notice', query: '?sample=support-triage&step=results&device=unavailable' },
];

/** Opens Results and waits for the entrance animations to finish, so positions are final. */
async function openResults(page: Page, query: string) {
  await page.goto(`/${query}`);
  await expect(page.getByRole('heading', { level: 1, name: 'How Nano did' })).toBeVisible();
  await expect(page.locator('[data-verdict]')).toBeVisible();
  await page.evaluate(() => Promise.all(document.getAnimations().map((animation) => animation.finished)));
}

for (const viewport of LAPTOP_VIEWPORTS) {
  for (const scenario of SCENARIOS) {
    test.describe(`results screen at ${viewport.width}x${viewport.height} with ${scenario.name}`, () => {
      test.use({ viewport });

      test('shows the verdict mode inside the window, above the Back and Next row', async ({ page }) => {
        await openResults(page, scenario.query);

        const mode = page.locator('[data-verdict] [aria-live="polite"]');
        await expect(mode).toHaveText(/^(PREFER_ON_DEVICE|BORDERLINE|PREFER_IN_CLOUD)$/);
        const box = await mode.boundingBox();
        const row = await page.locator('[data-screen-nav]').boundingBox();
        expect(box, 'the verdict mode has a box').not.toBeNull();
        expect(row, 'the Back and Next row has a box').not.toBeNull();

        expect(box!.y, 'the verdict mode starts inside the window').toBeGreaterThanOrEqual(0);
        expect(box!.y + box!.height, 'the verdict mode ends inside the window').toBeLessThanOrEqual(viewport.height);
        // Whatever the row is doing (sticky or in the flow), it must not sit on top of the verdict mode.
        const overlaps = box!.y < row!.y + row!.height && box!.y + box!.height > row!.y;
        expect(overlaps, 'the Back and Next row does not cover the verdict mode').toBe(false);
      });

      test('does not put the Back and Next row over the verdict reason or the small-sample caveat', async ({ page }) => {
        await openResults(page, scenario.query);
        const row = await page.locator('[data-screen-nav]').boundingBox();
        expect(row, 'the Back and Next row has a box').not.toBeNull();
        for (const [index, label] of [[1, 'reason'], [2, 'caveat']] as const) {
          const text = page.locator('[data-verdict] p').nth(index);
          await expect(text, `the verdict ${label} is shown`).toBeVisible();
          const box = await text.boundingBox();
          const overlaps = box!.y < row!.y + row!.height && box!.y + box!.height > row!.y;
          expect(overlaps, `the row does not cover the verdict ${label}`).toBe(false);
        }
      });
    });
  }
}

// A notice above the gauges pushes the verdict down. At desktop widths the Back and Next row stays in the flow at any
// window height, so it cannot sit on the verdict panel, caveat included.
for (const viewport of [
  { width: 1440, height: 900 },
  { width: 1440, height: 1100 },
]) {
  test.describe(`results screen at ${viewport.width}x${viewport.height} with the offline notice`, () => {
    test.use({ viewport });

    test('does not put the Back and Next row over any part of the verdict panel', async ({ page }) => {
      await openResults(page, '?scenario=offline&sample=support-triage&step=results');
      const panel = await page.locator('[data-verdict]').boundingBox();
      const row = await page.locator('[data-screen-nav]').boundingBox();
      expect(panel, 'the verdict panel has a box').not.toBeNull();
      expect(row, 'the Back and Next row has a box').not.toBeNull();
      const overlaps = panel!.y < row!.y + row!.height && panel!.y + panel!.height > row!.y;
      expect(overlaps, 'the row does not cover the verdict panel').toBe(false);
      expect(await page.locator('[data-screen-nav]').evaluate((el) => getComputedStyle(el).position)).toBe('static');
    });
  });
}
