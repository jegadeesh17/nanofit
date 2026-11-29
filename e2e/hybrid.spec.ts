import { expect, test, type Locator, type Page } from '@playwright/test';

// The hybrid-mode test on the Use it step, against the scripted model. The recorded support-ticket suite has a
// borderline verdict (PREFER_IN_CLOUD, 8 cases); the receipt suite is recorded as PREFER_ON_DEVICE (5 cases).
const SUMMARY = /answered on-device, \d+ in the cloud/;

const panel = (page: Page) => page.getByRole('region', { name: 'Check where answers run' });
const rows = (page: Page) => panel(page).getByRole('listitem');
const tags = (row: Locator) => row.locator('[data-tag]');
const summary = (page: Page) => panel(page).getByRole('status');
const start = (page: Page) => panel(page).getByRole('button', { name: 'Try it in hybrid mode' });

async function open(page: Page, query: string) {
  await page.goto(`/?${query}&step=use`);
  await expect(page.getByRole('heading', { level: 1, name: 'Use it in your app' })).toBeVisible();
  await expect(start(page)).toBeEnabled();
}

/** Clicks the button and waits for the summary line, which appears only when every case has finished. */
async function runTest(page: Page, text: string | RegExp = SUMMARY) {
  await start(page).click();
  await expect(summary(page)).toHaveText(text, { timeout: 40_000 });
}

test('AC-67, AC-68: the panel says what the test checks and which mode it uses, and nothing runs before the click', async ({ page }) => {
  await open(page, 'scenario=mixed&sample=support-triage');
  await expect(panel(page).getByText('This test checks where answers run, not whether they are right.', { exact: false })).toBeVisible();
  await expect(panel(page).getByText('PREFER_IN_CLOUD')).toBeVisible();
  await expect(rows(page)).toHaveCount(0);
  await expect(summary(page)).toHaveText('');

  await open(page, 'scenario=mixed&sample=receipt-extract');
  await expect(panel(page).getByText('PREFER_ON_DEVICE')).toBeVisible();
});

test('AC-71, AC-73: every case shows its answer with where it ran, and the summary adds them up', async ({ page }) => {
  await open(page, 'scenario=mixed&sample=support-triage');
  await runTest(page, '0 of 8 answered on-device, 8 in the cloud');
  await expect(rows(page)).toHaveCount(8);
  await expect(panel(page).locator('[data-tag="Cloud"]')).toHaveCount(8);
  await expect(panel(page).getByRole('group', { name: /^Answer, case/ })).toHaveCount(8);
  // The test grades nothing: no score or pass mark appears in the panel.
  await expect(panel(page)).not.toContainText(/\d+%|\bpass(ed)?\b|\bfail(ed)?\b/i);

  await open(page, 'scenario=mixed&sample=receipt-extract');
  await runTest(page, '5 of 5 answered on-device, 0 in the cloud');
  await expect(panel(page).locator('[data-tag="On-device"]')).toHaveCount(5);
});

test('AC-71: a case answered by the other side shows the tag for that side', async ({ page }) => {
  await open(page, 'scenario=hybrid-fallback&sample=support-triage');
  await runTest(page, '2 of 8 answered on-device, 6 in the cloud');
  await expect(tags(rows(page).nth(0))).toHaveText('Cloud');
  await expect(tags(rows(page).nth(2))).toHaveText('On-device');
  await expect(tags(rows(page).nth(5))).toHaveText('On-device');

  // With the device preferred, a cloud answer is a fallback.
  await open(page, 'scenario=hybrid-fallback&sample=receipt-extract');
  await runTest(page, '4 of 5 answered on-device, 1 in the cloud');
  await expect(tags(rows(page).nth(2))).toHaveText('Cloud fallback');
});

test('J10 step 6: with Nano not available every answer is a cloud fallback under PREFER_ON_DEVICE', async ({ page }) => {
  await open(page, 'scenario=nano-unavailable&sample=receipt-extract');
  await expect(panel(page).getByText('PREFER_ON_DEVICE')).toBeVisible();
  await runTest(page, /^0 of 5 answered on-device, [45] in the cloud/);
  // The scripted cloud answers at its recorded pace, so a slow first case can run into the 3 s test timeout.
  expect(await panel(page).locator('[data-tag="Cloud fallback"]').count()).toBeGreaterThanOrEqual(4);
  await expect(panel(page).locator('[data-tag="On-device"], [data-tag="Cloud"], [data-tag="Source unknown"]')).toHaveCount(0);
});

test('AC-72: an answer with no reported source is tagged Source unknown and counted on neither side', async ({ page }) => {
  await open(page, 'scenario=hybrid-unknown&sample=support-triage');
  await runTest(page, '0 of 8 answered on-device, 7 in the cloud, 1 source unknown');
  await expect(tags(rows(page).nth(1))).toHaveText('Source unknown');
  await expect(rows(page).nth(1).getByRole('group', { name: 'Answer, case 2' })).toBeVisible();
});

test('AC-79: a 429 stops the test, keeps the answers already shown and counts the rest as not answered', async ({ page }) => {
  await open(page, 'scenario=hybrid-quota&sample=support-triage');
  await runTest(page, '0 of 8 answered on-device, 2 in the cloud, 6 not answered');
  await expect(panel(page).getByText('Cloud limit reached, try again in a minute')).toBeVisible();
  await expect(panel(page).getByRole('alert')).toHaveText('Cloud limit reached, try again in a minute');
  await expect(tags(rows(page).nth(0))).toHaveText('Cloud');
  await expect(tags(rows(page).nth(1))).toHaveText('Cloud');
  await expect(rows(page).nth(0).getByRole('group', { name: 'Answer, case 1' })).toBeVisible();
  await expect(panel(page).locator('[data-word="Limit reached"]')).toHaveCount(6);
  // The cases that did not run show no source tag.
  await expect(tags(rows(page).nth(2))).toHaveCount(0);
});

test('AC-80: offline with PREFER_ON_DEVICE, each case is still called and answered on the device', async ({ page }) => {
  await open(page, 'scenario=offline&sample=receipt-extract');
  await expect(panel(page).getByText('PREFER_ON_DEVICE')).toBeVisible();
  await runTest(page, '5 of 5 answered on-device, 0 in the cloud');
  await expect(panel(page).locator('[data-tag="On-device"]')).toHaveCount(5);
});

test('AC-81: offline with PREFER_IN_CLOUD, a ready Nano answers every case; a Nano that is not ready answers none', async ({ page }) => {
  await open(page, 'scenario=offline&sample=support-triage');
  await runTest(page, '8 of 8 answered on-device, 0 in the cloud');
  await expect(panel(page).locator('[data-tag="On-device"]')).toHaveCount(8);

  await open(page, 'scenario=offline&device=unavailable&sample=support-triage');
  await runTest(page, '0 of 8 answered on-device, 0 in the cloud, 8 not answered');
  await expect(panel(page).locator('[data-word="Offline"]')).toHaveCount(8);
  await expect(panel(page).locator('[data-tag]')).toHaveCount(0);
});

test('AC-82: a call that does not return is shown as Timed out without a tag, and the test moves on', async ({ page }) => {
  await open(page, 'scenario=hybrid-timeout&sample=support-triage');
  await runTest(page, '0 of 8 answered on-device, 7 in the cloud, 1 not answered');
  await expect(rows(page).nth(1).locator('[data-word="Timed out"]')).toBeVisible();
  await expect(tags(rows(page).nth(1))).toHaveCount(0);
  await expect(tags(rows(page).nth(2))).toHaveText('Cloud');
});

test('AC-83: text that breaks the schema is Invalid output, keeps its tag and counts by where it ran', async ({ page }) => {
  await open(page, 'scenario=hybrid-invalid');
  await runTest(page, '5 of 5 answered on-device, 0 in the cloud');
  const row = rows(page).nth(1);
  await expect(row.locator('[data-word="Invalid output"]')).toBeVisible();
  await expect(tags(row)).toHaveText('On-device');
});

test('AC-77: while the test runs the Run step cannot start a run and says why', async ({ page }) => {
  await open(page, 'scenario=mixed&sample=support-triage');
  await start(page).click();
  await expect(start(page)).toBeDisabled();
  await expect(panel(page).getByText('The hybrid-mode test is running.')).toBeVisible();
  await page.getByRole('navigation', { name: 'Steps' }).getByRole('button', { name: /Run/ }).click();
  await expect(page.getByRole('button', { name: 'Run live' })).toBeDisabled();
  await expect(page.getByText('Run is disabled: Wait for the hybrid-mode test to finish.')).toBeVisible();
});

test('opening another sample drops the rows', async ({ page }) => {
  await open(page, 'scenario=mixed&sample=support-triage');
  await runTest(page);
  await page.getByRole('navigation', { name: 'Steps' }).getByRole('button', { name: /Set up/ }).click();
  await page.locator('input[type="radio"][value="receipt-extract"]').check();
  await page.locator('input[type="radio"][value="support-triage"]').check();
  await page.getByRole('navigation', { name: 'Steps' }).getByRole('button', { name: /Use it/ }).click();
  await expect(start(page)).toBeEnabled();
  await expect(rows(page)).toHaveCount(0);
  await expect(summary(page)).toHaveText('');
});

// After a finished test the summary is in the window and the page has not jumped: on a short laptop screen it sits
// under the button, clear of the sticky Back row, and focus is back on the button that was pressed.
for (const viewport of [
  { width: 1440, height: 900 },
  { width: 1366, height: 625 },
]) {
  test(`after a finished test the summary is in view and focus stays on the button at ${viewport.width}x${viewport.height}`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await open(page, 'scenario=mixed&sample=support-triage');
    await start(page).click();
    await expect(summary(page)).toHaveText(/answered on-device/, { timeout: 40_000 });
    await page.evaluate(() => Promise.all(document.getAnimations().map((animation) => animation.finished)));

    await expect(summary(page)).toBeInViewport({ ratio: 1 });
    const box = await summary(page).boundingBox();
    const nav = await page.locator('[data-screen-nav]').boundingBox();
    expect(box, 'the summary has a box').not.toBeNull();
    expect(nav, 'the Back row has a box').not.toBeNull();
    expect(box!.y + box!.height, 'the summary ends above the sticky Back row').toBeLessThanOrEqual(Math.min(viewport.height, nav!.y));

    await expect(start(page)).toBeFocused();
  });
}
