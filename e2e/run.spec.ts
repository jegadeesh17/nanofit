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
  await expect(page.getByLabel('ON-DEVICE gauge').getByText(/^\d+ of \d+$/)).toBeVisible();
  await expect(page.getByLabel('CLOUD gauge').getByText(/^\d+ of \d+$/)).toBeVisible();
  const verdict = page.locator('section[data-state="ready"][data-verdict]');
  await expect(verdict).toBeVisible();
  await expect(verdict).toHaveAttribute('data-verdict', /^(PREFER_ON_DEVICE|BORDERLINE|PREFER_IN_CLOUD|CANT_MEASURE)$/);
});
