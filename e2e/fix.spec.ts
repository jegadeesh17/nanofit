import { expect, test, type Page } from '@playwright/test';

// A fix needs a live run on this device, so before and after come from the same place: the recorded sample alone
// cannot start one. This runs the support-ticket suite live on the scripted model and opens the Fix screen.
async function runLiveThenOpenFix(page: Page, scenario: string) {
  await page.goto(`/?scenario=${scenario}&sample=support-triage&step=run`);
  await page.getByRole('button', { name: 'Run live' }).click();
  await expect(page.getByRole('button', { name: 'Run again' })).toBeVisible({ timeout: 45_000 });
  await page.getByRole('button', { name: 'Next: Results' }).click();
  await page.getByRole('button', { name: 'Next: Fix' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Fix the prompt' })).toBeVisible();
}

// The recorded support-ticket run has Nano at 6 of 8 (75%). In the fix-improves scenario the suggested prompt makes
// Nano pass every case, so the re-run scores 8 of 8.
test('suggest a fix, re-run on Nano, compare before and after, then keep it', async ({ page }) => {
  await runLiveThenOpenFix(page, 'fix-improves');
  await expect(page.getByRole('heading', { level: 2, name: 'Nano got 2 of 8 cases wrong.' })).toBeVisible();

  // The cloud model proposes a new prompt, and nothing has run on Nano yet.
  await page.getByRole('button', { name: 'Suggest a fix' }).click();
  const rerun = page.getByRole('button', { name: 'Re-run on Nano' });
  await expect(rerun).toBeVisible({ timeout: 20_000 });
  await expect(page.getByRole('heading', { level: 3, name: 'Suggested prompt' })).toBeVisible();
  await expect(page.getByText('Runs Nano only, on the same cases. No cloud answers are regenerated.')).toBeVisible();

  // AC-33: the re-run is Nano only; it ends with a graded comparison.
  await rerun.click();
  const panel = page.locator('section[data-fix="done"]');
  await expect(panel).toBeVisible({ timeout: 45_000 });

  // AC-35: before and after scores of the Nano side, and the note that the verdict now uses the new Nano score.
  await expect(panel.getByText('On-device score, same cases')).toBeVisible();
  await expect(panel.getByText('75%')).toBeVisible();
  await expect(panel.getByText('100%')).toBeVisible();
  await expect(panel.getByText('The verdict now uses the new Nano score and the original cloud score.')).toBeVisible();

  // Keep saves the new prompt and opens the way to the code.
  await page.getByRole('button', { name: 'Keep new prompt' }).click();
  await expect(page.getByText(/^Kept\. Saved as your copy of “.+”\. The sample stays unchanged\.$/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Next: Use it' })).toBeEnabled();
});

test('after the re-run the results screen shows the new Nano score and a verdict computed from it', async ({ page }) => {
  await runLiveThenOpenFix(page, 'fix-improves');
  await page.getByRole('button', { name: 'Suggest a fix' }).click();
  await page.getByRole('button', { name: 'Re-run on Nano' }).click({ timeout: 20_000 });

  // AC-33: the progress line counts Nano cases of the same 8.
  await expect(page.getByRole('status').filter({ hasText: /Re-running on Nano: \d+ of 8|Warming up Nano|Grading the Nano answers/ })).toBeVisible();
  await expect(page.locator('section[data-fix="done"]')).toBeVisible({ timeout: 45_000 });

  // AC-35: Nano at 8 of 8 against the original cloud 7 of 8 moves the verdict off the recorded BORDERLINE.
  await page.getByRole('button', { name: 'Back', exact: true }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'How Nano did' })).toBeVisible();
  await expect(page.getByLabel('ON-DEVICE gauge').getByText(/^8 of 8 passed/)).toBeVisible();
  await expect(page.getByLabel('CLOUD gauge').getByText('7 of 8 passed', { exact: true })).toBeVisible();
  await expect(page.locator('section[data-state="ready"][data-verdict]')).toHaveAttribute('data-verdict', 'PREFER_ON_DEVICE');
});

// Invalid input: with Nano not available on this device a fix cannot be re-run on it, so Suggest a fix is disabled and says why.
test('with Nano not available the fix cannot start, and the reason is shown', async ({ page }) => {
  await page.goto('/?scenario=nano-unavailable&sample=support-triage&step=fix');
  await expect(page.getByRole('heading', { level: 1, name: 'Fix the prompt' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Suggest a fix' })).toBeDisabled();
  await expect(page.locator('p#fix-hint')).toHaveText('Nano is not available on this device.');
  await expect(page.getByRole('button', { name: 'Re-run on Nano' })).toHaveCount(0);
  await expect(page.locator('section[data-fix]')).toHaveCount(0);
});

// AC-31: on the recorded sample the fix waits for a live run, so before and after are measured on the same device.
test('on a replayed sample Suggest a fix is disabled and says to run live first', async ({ page }) => {
  await page.goto('/?scenario=fix-improves&sample=support-triage&step=fix');
  await expect(page.getByRole('heading', { level: 1, name: 'Fix the prompt' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Suggest a fix' })).toBeDisabled();
  await expect(page.locator('p#fix-hint')).toHaveText('Run live first, so before and after are measured on this device.');
  await expect(page.locator('section[data-fix]')).toHaveCount(0);
});

test('Discard drops the suggestion and offers Suggest a fix again', async ({ page }) => {
  await runLiveThenOpenFix(page, 'fix-improves');
  await page.getByRole('button', { name: 'Suggest a fix' }).click();
  await expect(page.getByRole('button', { name: 'Re-run on Nano' })).toBeVisible({ timeout: 20_000 });
  await page.getByRole('button', { name: 'Discard' }).click();
  await expect(page.getByRole('button', { name: 'Suggest a fix' })).toBeEnabled();
  await expect(page.getByRole('heading', { level: 2, name: 'Suggested fix' })).toHaveCount(0);
});

// After the re-run the decision is in view: Keep new prompt sits under the scores, not under the sticky Back row, and
// not below the fold on a short laptop window.
for (const viewport of [
  { width: 1440, height: 900 },
  { width: 1366, height: 625 },
]) {
  test(`after the re-run, Keep new prompt is inside the window and not covered by the Back row at ${viewport.width}x${viewport.height}`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await runLiveThenOpenFix(page, 'fix-improves');
    await page.getByRole('button', { name: 'Suggest a fix' }).click();
    await page.getByRole('button', { name: 'Re-run on Nano' }).click({ timeout: 20_000 });
    await expect(page.locator('section[data-fix="done"]')).toBeVisible({ timeout: 45_000 });
    await page.evaluate(() => Promise.all(document.getAnimations().map((animation) => animation.finished)));

    const keep = page.getByRole('button', { name: 'Keep new prompt' });
    await expect(keep).toBeInViewport({ ratio: 1 });
    const box = await keep.boundingBox();
    const row = await page.locator('[data-screen-nav]').boundingBox();
    expect(box, 'Keep new prompt has a box').not.toBeNull();
    expect(row, 'the Back and Skip row has a box').not.toBeNull();
    expect(box!.y + box!.height, 'Keep new prompt ends inside the window').toBeLessThanOrEqual(viewport.height);
    const overlaps = box!.y < row!.y + row!.height && box!.y + box!.height > row!.y;
    expect(overlaps, 'the Back and Skip row does not cover Keep new prompt').toBe(false);
  });
}
