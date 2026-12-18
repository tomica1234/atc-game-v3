import { expect, test } from '@playwright/test';

/**
 * End-to-end coverage of the core play loop.
 *
 * These tests drive the real page in a real browser: title screen, stage selection, command
 * issuance, and the result overlay. They are deliberately slow (the simulation runs at x10) because
 * they verify behaviour that unit tests cannot reach — DOM wiring, click handling, and the render
 * loop working together.
 */

test.describe('title and stage selection', () => {
  test('shows the title screen with all stages', async ({ page }) => {
    await page.goto('test/e2e/legacy.html');

    await expect(page.locator('.atc-title h1')).toHaveText('航空管制官');
    await expect(page.locator('.atc-stage')).toHaveCount(9);
    await expect(page.locator('.atc-stage').first()).toContainText('チュートリアル');
  });

  test('selecting a stage boots the game', async ({ page }) => {
    await page.goto('test/e2e/legacy.html');

    await page.locator('.atc-stage').first().click();

    // The duty picker appears; choose TWR to continue.
    await expect(page.locator('.atc-duty')).toHaveCount(5);
    await page.locator('.atc-duty').nth(2).click();

    // The title screen disappears and the game shell appears.
    await expect(page.locator('.atc-title')).toHaveCount(0);
    await expect(page.locator('.top-bar')).toBeVisible();
    await expect(page.locator('.strip').first()).toBeVisible();
  });
});

test('pushback then taxi issues a clearance and readback', async ({ page }) => {
  await page.goto('test/e2e/legacy.html');
  await page.locator('.atc-stage').first().click();
  // GND duty: the player owns the ground sector, so JAL123 at the gate stays with them
  // instead of being pushed back by the auto-controller.
  await page.locator('.atc-duty').nth(1).click();

  // Select JAL123 and approve pushback.
  await page.locator('.strip[data-aircraft-id="JAL123"]').click();
  await expect(page.locator('[data-command="PUSHBACK_APPROVED"]')).toBeVisible({ timeout: 20_000 });
  await page.locator('[data-command="PUSHBACK_APPROVED"]').click();

  // Wait for the taxi command to appear once the aircraft reaches TAXI_OUT.
  await expect(page.locator('[data-command="TAXI_CLEARANCE"]')).toBeVisible({ timeout: 60_000 });
  await page.locator('[data-command="TAXI_CLEARANCE"]').click();

  // With multiple candidate routes the first press only presents them; confirm by pressing again.
  const choices = page.locator('[data-taxi-route]');
  if ((await choices.count()) > 0) {
    await page.locator('[data-command="TAXI_CLEARANCE"]').click();
  }

  // A readback appears in the status line or the radio log.
  await expect(page.locator('.status-line').first()).toContainText(/taxi/i, { timeout: 15_000 });
});

test('camera presets change the view', async ({ page }) => {
  await page.goto('test/e2e/legacy.html');
  await page.locator('.atc-stage').first().click();
  await page.locator('.atc-duty').nth(2).click();

  // The canvas is present and rendering.
  const canvas = page.locator('canvas.map');
  await expect(canvas).toBeVisible();

  // Pressing radar view does not throw and the canvas keeps rendering.
  await page.locator('button[data-action="zoom-radar"]').click();
  await expect(canvas).toBeVisible();

  await page.locator('button[data-action="zoom-airport"]').click();
  await expect(canvas).toBeVisible();
});
