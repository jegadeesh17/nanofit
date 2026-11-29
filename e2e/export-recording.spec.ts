import { expect, test } from '@playwright/test';

// The Export recording button is for developers on the real services. The fake build runs on scripted answers, so the
// button must never appear there, neither after a scripted run nor on a recorded sample.
test('the fake build never offers Export recording, after a scripted run', async ({ page }) => {
  await page.goto('/?scenario=mixed&step=run');
  await expect(page.getByRole('heading', { level: 1, name: 'Run the test' })).toBeVisible();
  await page.getByRole('button', { name: 'Run live' }).click();

  const toResults = page.getByRole('button', { name: /Next: Results/ });
  await expect(toResults).toBeEnabled({ timeout: 45_000 });
  await toResults.click();

  await expect(page.getByRole('heading', { level: 1, name: 'How Nano did' })).toBeVisible();
  await expect(page.locator('section[data-state="ready"][data-verdict]')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Export recording' })).toHaveCount(0);
});

test('the fake build never offers Export recording on a recorded sample', async ({ page }) => {
  await page.goto('/?step=results');
  await expect(page.getByRole('heading', { level: 1, name: 'How Nano did' })).toBeVisible();
  await expect(page.locator('time', { hasText: /^Recorded on Chrome \d+ · / })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Export recording' })).toHaveCount(0);
});
