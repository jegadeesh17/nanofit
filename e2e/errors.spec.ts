import { expect, test, type Page } from '@playwright/test';

/** Starts a scripted live run on the recorded support-ticket suite and waits until it can move on to the results. */
async function runToResults(page: Page, scenario: string) {
  await page.goto(`/?scenario=${scenario}&sample=support-triage&step=run`);
  await expect(page.getByRole('heading', { level: 1, name: 'Run the test' })).toBeVisible();
  const start = page.getByRole('button', { name: 'Run live' });
  await expect(start).toBeEnabled();
  await start.click();
  const toResults = page.getByRole('button', { name: /Next: Results/ });
  await expect(toResults).toBeEnabled({ timeout: 45_000 });
  return toResults;
}

// AC-58: the scripted cloud answers 429 on case 3 and every later cloud call is skipped.
test('a 429 shows the limit message, marks the rest of the cloud cells and keeps the Nano run going', async ({ page }) => {
  const toResults = await runToResults(page, 'quota');

  const notice = page.locator('[data-notice="quota"]');
  await expect(notice).toBeVisible();
  await expect(notice).toHaveText('Cloud limit reached, try again in a minute');
  await expect(notice).toHaveAttribute('role', 'alert');

  await toResults.click();
  await expect(page.getByRole('heading', { level: 1, name: 'How Nano did' })).toBeVisible();
  await expect(page.locator('[data-notice="quota"]')).toBeVisible();

  const rows = page.locator('li[data-case]');
  const row = (n: number) => page.locator(`li[data-case="${n}"]`);
  await expect(rows).toHaveCount(8);
  // Case 3 and the five cloud cells after it are marked; the two answers before the 429 are kept.
  for (const n of [3, 4, 5, 6, 7, 8]) {
    await expect(row(n).locator('[data-side="Cloud"]')).toContainText('Limit reached');
  }
  for (const n of [1, 2]) {
    await expect(row(n).locator('[data-side="Cloud"]')).not.toContainText('Limit reached');
  }
  // The Nano side still ran every case: no Nano cell is marked as limited or unavailable.
  await expect(page.locator('[data-side="On-device"]').filter({ hasText: /Limit reached|Not available/ })).toHaveCount(0);
  await expect(page.getByLabel('ON-DEVICE gauge').getByText(/^\d+ of 8 passed$/)).toBeVisible();
});

// AC-18, AC-65: the scripted grading reply leaves one cloud answer out; that answer is marked and named in the verdict.
test('a grading reply that omits one answer leaves that cloud cell Not graded and the verdict names it', async ({ page }) => {
  await page.goto('/?scenario=judge-missing&sample=receipt-extract&step=run');
  await expect(page.getByRole('heading', { level: 1, name: 'Run the test' })).toBeVisible();
  const start = page.getByRole('button', { name: 'Run live' });
  await expect(start).toBeEnabled();
  await start.click();
  const toResults = page.getByRole('button', { name: /Next: Results/ });
  await expect(toResults).toBeEnabled({ timeout: 60_000 });
  await toResults.click();
  await expect(page.getByRole('heading', { level: 1, name: 'How Nano did' })).toBeVisible();

  await expect(page.locator('[data-verdict]')).toContainText("Cloud's 1 answer was not graded (grading incomplete).");
  await expect(page.locator('[data-verdict]')).not.toContainText("Nano's");
  await expect(page.locator('li[data-case]')).toHaveCount(5);
  await expect(page.locator('li[data-case] [data-side="Cloud"]').filter({ hasText: 'Not graded' })).toHaveCount(1);
  await expect(page.getByLabel('CLOUD gauge').getByText(/^4 of 5 passed$/)).toBeVisible();
});

// AC-45: with Nano unavailable only the cloud side runs.
test('with Nano not available every Nano cell says so with the reason and a link', async ({ page }) => {
  const toResults = await runToResults(page, 'nano-unavailable');
  await toResults.click();
  await expect(page.getByRole('heading', { level: 1, name: 'How Nano did' })).toBeVisible();

  const rows = page.locator('li[data-case]');
  await expect(rows).toHaveCount(8);
  for (let i = 0; i < 8; i++) {
    const row = rows.nth(i);
    await expect(row.locator('[data-side="On-device"]')).toContainText('Not available');
    await expect(row.locator('[data-side="On-device"] a', { hasText: 'How to enable Nano' })).toHaveAttribute('href', /^https:\/\//);
    // The cloud side answered.
    await expect(row.locator('[data-side="Cloud"]')).not.toContainText('Not available');
  }
  await expect(page.getByLabel('ON-DEVICE gauge')).toContainText('Not available');
  await expect(page.getByLabel('CLOUD gauge').getByText(/^\d+ of 8 passed$/)).toBeVisible();
});
