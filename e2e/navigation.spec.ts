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
  await page.getByRole('button', { name: 'New suite…' }).click();
  await page.keyboard.press('Escape');
  await expect(bar.getByRole('button', { name: 'Set up' })).toHaveAttribute('aria-current', 'step');
  await expect(bar.getByRole('button', { name: 'Run' })).toBeDisabled();
  await expect(bar.getByRole('button', { name: 'Results' })).toBeDisabled();
  await expect(bar.getByRole('button', { name: 'Use it' })).toBeDisabled();
});

// AC-5, AC-40: the arrow keys move through the samples and never start a new suite, so the chosen sample and Results stay.
test('AC-5, AC-40: arrow keys past either end of the sample list do not open the editor or lose the sample', async ({ page }) => {
  await page.goto('/?scenario=mixed&step=setup');
  const bar = page.getByRole('navigation', { name: 'Steps' });
  const chooser = page.getByRole('group', { name: 'Start from a sample' });
  const radios = chooser.getByRole('radio');
  await expect(radios.first()).toBeVisible();
  const count = await radios.count();
  expect(count).toBeGreaterThanOrEqual(10);

  await radios.first().focus();
  await page.keyboard.press('ArrowUp');
  await expect(radios.nth(count - 1)).toBeChecked();
  await page.keyboard.press('ArrowDown');
  await expect(radios.first()).toBeChecked();
  await radios.nth(count - 1).focus();
  await page.keyboard.press('ArrowDown');
  await expect(radios.first()).toBeChecked();

  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(chooser.locator('input[type="radio"]:checked')).toHaveCount(1);
  await expect(bar.getByRole('button', { name: 'Results' })).toBeEnabled();
  await bar.getByRole('button', { name: 'Results' }).click();
  await expect(page.locator('time', { hasText: /^Recorded on Chrome / })).toBeVisible();
});

test('AC-5: activating New suite with the keyboard still opens the editor', async ({ page }) => {
  await page.goto('/?scenario=mixed&step=setup');
  const button = page.getByRole('button', { name: 'New suite…' });
  await button.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('dialog', { name: 'Edit suite' })).toBeVisible();
});
