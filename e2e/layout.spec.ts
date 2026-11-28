import { expect, test, type Page } from '@playwright/test';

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
