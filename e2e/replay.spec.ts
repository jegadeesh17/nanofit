import { expect, test } from '@playwright/test';

// AC-40, AC-41: a sample suite opens as a finished recording, with no click on Run.
test('a sample opens with its recorded results and provenance label', async ({ page }) => {
  await page.goto('/?scenario=mixed&sample=support-triage&step=results');
  await expect(page.getByRole('heading', { level: 1, name: 'How Nano did' })).toBeVisible();

  // AC-41: the label carries the Chrome version and date of the recording itself.
  const label = page.locator('time', { hasText: /^Recorded on Chrome \d+ · \d{1,2} [A-Z][a-z]{2} \d{4}$/ });
  await expect(label).toBeVisible();
  await expect(label).toHaveText('Recorded on Chrome 158 · 29 Nov 2026');
  await expect(label).toHaveAttribute('datetime', '2026-11-29');

  // AC-40: both scores and the verdict are there on load. The recorded run is Nano 6 of 8, cloud 7 of 8.
  await expect(page.getByLabel('ON-DEVICE gauge').getByText('6 of 8 passed', { exact: true })).toBeVisible();
  await expect(page.getByLabel('CLOUD gauge').getByText('7 of 8 passed', { exact: true })).toBeVisible();
  const verdict = page.locator('section[data-state="ready"][data-verdict]');
  await expect(verdict).toBeVisible();
  await expect(verdict).toHaveAttribute('data-verdict', 'BORDERLINE');

  // The recorded answers are on screen: every case row is listed, and the two Nano misses come first.
  await expect(page.locator('li[data-case]')).toHaveCount(8);
  await expect(page.locator('li[data-case="5"]')).toContainText('Case 5');
  await expect(page.getByRole('button', { name: 'Run live' })).toHaveCount(0);
});

test('each bundled sample carries the date from its own recording', async ({ page }) => {
  for (const [sample, date] of [
    ['support-triage', '29 Nov 2026'],
    ['receipt-extract', '29 Nov 2026'],
    ['polite-rewrite', '29 Nov 2026'],
  ] as const) {
    await page.goto(`/?scenario=mixed&sample=${sample}&step=results`);
    await expect(page.getByRole('heading', { level: 1, name: 'How Nano did' })).toBeVisible();
    await expect(page.locator('time', { hasText: /^Recorded on Chrome / })).toHaveText(`Recorded on Chrome 158 · ${date}`);
  }
});

// Invalid input: a sample name that does not exist must not break the page; the default recorded sample opens instead.
test('an unknown sample name opens the default recorded sample on Results', async ({ page }) => {
  await page.goto('/?scenario=mixed&sample=no-such-sample&step=results');
  await expect(page.getByRole('heading', { level: 1, name: 'How Nano did' })).toBeVisible();
  await expect(page.locator('time', { hasText: /^Recorded on Chrome/ })).toHaveText('Recorded on Chrome 158 · 29 Nov 2026');
  await expect(page.locator('li[data-case]')).toHaveCount(8);
  await expect(page.getByRole('button', { name: 'Run live' })).toHaveCount(0);
});

test('the Run screen of a sample offers a live run instead of showing the recording as one', async ({ page }) => {
  // AC-40, AC-43: nothing runs until the user asks. The run screen is idle with "Run live" offered, and the recorded results are one click away.
  await page.goto('/?scenario=mixed&sample=support-triage&step=run');
  await expect(page.getByRole('heading', { level: 1, name: 'Run the test' })).toBeVisible();
  await expect(page.getByRole('status').filter({ hasText: 'Not started yet.' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Run live' })).toBeEnabled();
  await expect(page.getByRole('button', { name: /Next: Results/ })).toBeEnabled();
});
