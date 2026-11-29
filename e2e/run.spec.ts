import { expect, test } from '@playwright/test';

// Fake scenario "mixed": some Nano answers are wrong, one is invalid JSON; the cloud side answers.
test('welcome, set up, run and results on the scripted models', async ({ page }) => {
  // Welcome: no step in the address opens the welcome screen.
  await page.goto('/?scenario=mixed');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await page.getByRole('button', { name: 'Test my own prompt' }).click();

  // Set up: a suite is on screen and can move on.
  await expect(page.getByRole('heading', { level: 1, name: 'Choose what to test' })).toBeVisible();
  await page.getByRole('button', { name: /Next: Run/ }).click();

  // Run: start the scripted run and wait until it can move on.
  await expect(page.getByRole('heading', { level: 1, name: 'Run the test' })).toBeVisible();
  await page.getByRole('button', { name: 'Run live' }).click();
  const toResults = page.getByRole('button', { name: /Next: Results/ });
  await expect(toResults).toBeEnabled({ timeout: 45_000 });
  await toResults.click();

  // Results: both scores and the verdict render.
  await expect(page.getByRole('heading', { level: 1, name: 'How Nano did' })).toBeVisible();
  await expect(page.getByLabel('ON-DEVICE gauge').getByText(/^\d+ of \d+ passed$/)).toBeVisible();
  await expect(page.getByLabel('CLOUD gauge').getByText(/^\d+ of \d+ passed$/)).toBeVisible();
  const verdict = page.locator('section[data-state="ready"][data-verdict]');
  await expect(verdict).toBeVisible();
  await expect(verdict).toHaveAttribute('data-verdict', /^(PREFER_ON_DEVICE|BORDERLINE|PREFER_IN_CLOUD|CANT_MEASURE)$/);
});

// Keyboard focus is never hidden under the sticky Back and Next row (WCAG 2.2 SC 2.4.11), at desktop and phone widths.
for (const viewport of [
  { name: 'desktop', width: 1440, height: 900 },
  { name: 'phone', width: 390, height: 844 },
]) {
  test(`tabbing through Results keeps focus clear of the Back and Next row on ${viewport.name}`, async ({ page }) => {
    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    await page.goto('/?scenario=offline&sample=polite-rewrite&step=results');
    await expect(page.getByRole('heading', { level: 1, name: 'How Nano did' })).toBeVisible();
    // Open every case so the page is long enough to scroll while tabbing.
    const closed = page.locator('button[aria-expanded="false"]');
    for (let i = 0; i < 20 && (await closed.count()) > 0; i++) await closed.first().click();

    const nav = page.locator('[data-screen-nav]');
    await expect(nav).toBeVisible();
    await page.locator('h1').focus();

    const hidden: string[] = [];
    let visited = 0;
    for (let i = 0; i < 80; i++) {
      await page.keyboard.press('Tab');
      // Scrolling to the focused element is smooth; wait until the page stops moving.
      await page.evaluate(
        () =>
          new Promise<void>((done) => {
            // Under load the smooth scroll can start late, so the position must hold still for several ticks.
            let last = -1;
            let still = 0;
            const tick = () => {
              still = window.scrollY === last ? still + 1 : 0;
              if (still >= 3) done();
              else {
                last = window.scrollY;
                setTimeout(tick, 60);
              }
            };
            tick();
          }),
      );
      const result = await page.evaluate(() => {
        const el = document.activeElement;
        const bar = document.querySelector('[data-screen-nav]');
        if (!el || el === document.body || !bar) return { skip: true as const };
        if (bar.contains(el)) return { skip: true as const, done: true };
        const box = el.getBoundingClientRect();
        const covered = box.bottom > bar.getBoundingClientRect().top;
        return { skip: false as const, covered, label: (el.getAttribute('aria-label') ?? el.textContent ?? el.tagName).trim().slice(0, 40) };
      });
      if (result.skip) {
        // Reaching the Back and Next row means the whole page has been walked once.
        if ('done' in result) break;
        continue;
      }
      visited++;
      if (result.covered) hidden.push(result.label);
    }
    expect(visited).toBeGreaterThan(5);
    expect(hidden).toEqual([]);
  });
}
