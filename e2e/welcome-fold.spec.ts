import { expect, test, type Locator, type Page } from '@playwright/test';

// The welcome screen's two choices must be visible without scrolling, so a visitor on a laptop cannot miss them.
const LAPTOP_VIEWPORTS = [
  { width: 1366, height: 625 },
  { width: 1440, height: 760 },
  { width: 1920, height: 900 },
];

/** Opens the welcome screen and waits for its entrance animations to finish, so positions are final. */
async function openWelcome(page: Page) {
  await page.goto('/?scenario=mixed');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await page.evaluate(() => Promise.all(document.getAnimations().map((animation) => animation.finished)));
}

/** The element's box must lie inside the viewport: not above it, not below it. */
async function expectInsideViewport(locator: Locator, page: Page, label: string) {
  await expect(locator, label).toBeVisible();
  const box = await locator.boundingBox();
  const viewport = page.viewportSize();
  expect(box, `${label} has a box`).not.toBeNull();
  expect(viewport, 'the page has a viewport').not.toBeNull();
  expect(box!.y, `${label} starts inside the window`).toBeGreaterThanOrEqual(0);
  expect(box!.y + box!.height, `${label} ends inside the window`).toBeLessThanOrEqual(viewport!.height);
}

for (const viewport of LAPTOP_VIEWPORTS) {
  test.describe(`welcome screen at ${viewport.width}x${viewport.height}`, () => {
    test.use({ viewport });

    test('shows the hero, all three steps and both choices without scrolling', async ({ page }) => {
      await openWelcome(page);

      await expectInsideViewport(page.getByRole('heading', { level: 1 }), page, 'hero title');
      await expectInsideViewport(page.getByText('NanoFit runs your test cases'), page, 'lead');

      const steps = page.getByRole('list', { name: 'How it works' }).getByRole('listitem');
      await expect(steps).toHaveCount(3);
      for (const [index, noteStart] of ['Your prompt, plus', 'Gemini Nano on this device', 'Which Firebase mode to ship'].entries()) {
        await expectInsideViewport(steps.nth(index), page, `step ${index + 1}`);
        await expectInsideViewport(steps.nth(index).getByText(noteStart), page, `step ${index + 1} text`);
      }

      await expectInsideViewport(page.getByRole('button', { name: 'See an example result' }), page, 'example button');
      await expectInsideViewport(page.getByRole('button', { name: 'Test my own prompt' }), page, 'own prompt button');
      await expectInsideViewport(page.getByText('A finished run, recorded on a real PC'), page, 'example help text');
      await expectInsideViewport(page.getByText('Bring your prompt and a few cases'), page, 'own prompt help text');
    });

    test('the page itself does not scroll', async ({ page }) => {
      await openWelcome(page);
      const scrollHeight = await page.evaluate(() => document.documentElement.scrollHeight);
      expect(scrollHeight).toBeLessThanOrEqual(viewport.height + 1);
    });

    test('each choice starts on the column of the step above it, and its button is at least 48px tall', async ({ page }) => {
      await openWelcome(page);
      const steps = page.getByRole('list', { name: 'How it works' }).getByRole('listitem');
      const choices = [
        { name: 'See an example result', column: 0 },
        { name: 'Test my own prompt', column: 1 },
      ];
      for (const choice of choices) {
        const button = await page.getByRole('button', { name: choice.name }).boundingBox();
        const step = await steps.nth(choice.column).boundingBox();
        expect(button, `${choice.name} has a box`).not.toBeNull();
        expect(step, `step ${choice.column + 1} has a box`).not.toBeNull();
        expect(Math.abs(button!.x - step!.x), `${choice.name} lines up with step ${choice.column + 1}`).toBeLessThanOrEqual(1);
        expect(button!.height, `${choice.name} is tall enough to tap`).toBeGreaterThanOrEqual(48);
      }
    });

    test('keeps the choices in the same order', async ({ page }) => {
      await openWelcome(page);
      const first = await page.getByRole('button', { name: 'See an example result' }).boundingBox();
      const second = await page.getByRole('button', { name: 'Test my own prompt' }).boundingBox();
      expect(first!.x).toBeLessThan(second!.x);
    });
  });
}

test.describe('welcome screen on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test('does not scroll sideways and still reaches both choices', async ({ page }) => {
    await openWelcome(page);
    const scrollWidth = await page.evaluate(() => document.documentElement.scrollWidth);
    expect(scrollWidth).toBeLessThanOrEqual(390);
    const own = page.getByRole('button', { name: 'Test my own prompt' });
    await own.scrollIntoViewIfNeeded();
    await expect(own).toBeVisible();
  });
});
