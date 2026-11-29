import { expect, test } from '@playwright/test';

const HEADINGS = {
  setup: 'Choose what to test',
  run: 'Run the test',
  results: 'How Nano did',
  fix: 'Fix the prompt',
  use: 'Use it in your app',
} as const;

// ADR-0009: the screen lives in ?step=, so every address opens its own screen.
for (const [step, heading] of Object.entries(HEADINGS)) {
  test(`?step=${step} opens its screen directly`, async ({ page }) => {
    await page.goto(`/?scenario=mixed&step=${step}`);
    await expect(page.getByRole('heading', { level: 1, name: heading })).toBeVisible();
  });
}

test('no step and an unknown step both open the welcome screen', async ({ page }) => {
  for (const url of ['/?scenario=mixed', '/?scenario=mixed&step=nonsense', '/?scenario=mixed&step=Results']) {
    await page.goto(url);
    await expect(page.getByRole('button', { name: 'Test my own prompt' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'See an example result' })).toBeVisible();
  }
});

test('moving with the buttons changes the address, and Back and Forward follow it', async ({ page }) => {
  await page.goto('/?scenario=mixed');
  await page.getByRole('button', { name: 'Test my own prompt' }).click();
  await expect(page).toHaveURL(/[?&]step=setup(&|$)/);
  await expect(page.getByRole('heading', { level: 1, name: HEADINGS.setup })).toBeVisible();

  await page.getByRole('button', { name: /Next: Run/ }).click();
  await expect(page).toHaveURL(/[?&]step=run(&|$)/);
  await expect(page).toHaveURL(/scenario=mixed/);
  await expect(page.getByRole('heading', { level: 1, name: HEADINGS.run })).toBeVisible();

  await page.goBack();
  await expect(page).toHaveURL(/[?&]step=setup(&|$)/);
  await expect(page.getByRole('heading', { level: 1, name: HEADINGS.setup })).toBeVisible();

  await page.goBack();
  await expect(page.getByRole('button', { name: 'Test my own prompt' })).toBeVisible();
  await expect(page.getByRole('heading', { level: 1, name: HEADINGS.setup })).toHaveCount(0);

  await page.goForward();
  await expect(page.getByRole('heading', { level: 1, name: HEADINGS.setup })).toBeVisible();
  await page.goForward();
  await expect(page.getByRole('heading', { level: 1, name: HEADINGS.run })).toBeVisible();
  await expect(page).toHaveURL(/[?&]step=run(&|$)/);
});

test('the in-page Back button returns to the previous step and a reload stays on the screen', async ({ page }) => {
  await page.goto('/?scenario=mixed&step=setup');
  await page.getByRole('button', { name: /Next: Run/ }).click();
  await expect(page.getByRole('heading', { level: 1, name: HEADINGS.run })).toBeVisible();

  await page.getByRole('button', { name: 'Back', exact: true }).click();
  await expect(page.getByRole('heading', { level: 1, name: HEADINGS.setup })).toBeVisible();
  await expect(page).toHaveURL(/[?&]step=setup(&|$)/);

  await page.reload();
  await expect(page.getByRole('heading', { level: 1, name: HEADINGS.setup })).toBeVisible();
});

test('a recorded sample opens Run and Results from Set up and locks Fix and Use it (AC-40)', async ({ page }) => {
  await page.goto('/?scenario=mixed&step=setup');
  const bar = page.getByRole('navigation', { name: 'Steps' });
  await expect(bar.getByRole('button', { name: 'Set up' })).toHaveAttribute('aria-current', 'step');
  await expect(bar.getByRole('button', { name: 'Run' })).toBeEnabled();
  await expect(bar.getByRole('button', { name: 'Results' })).toBeEnabled();
  await expect(bar.getByRole('button', { name: 'Fix' })).toBeDisabled();
  await expect(bar.getByRole('button', { name: 'Use it' })).toBeDisabled();

  await bar.getByRole('button', { name: 'Results' }).click();
  await expect(page.locator('time', { hasText: /^Recorded on Chrome / })).toBeVisible();
});

test('a new, empty suite opens only Set up', async ({ page }) => {
  await page.goto('/?scenario=mixed&step=setup');
  const bar = page.getByRole('navigation', { name: 'Steps' });
  await page.getByRole('radio', { name: 'New suite…' }).click();
  await page.keyboard.press('Escape');
  await expect(bar.getByRole('button', { name: 'Set up' })).toHaveAttribute('aria-current', 'step');
  await expect(bar.getByRole('button', { name: 'Run' })).toBeDisabled();
  await expect(bar.getByRole('button', { name: 'Results' })).toBeDisabled();
  await expect(bar.getByRole('button', { name: 'Use it' })).toBeDisabled();
});
