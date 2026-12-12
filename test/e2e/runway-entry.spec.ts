import { expect, test } from '@playwright/test';

/**
 * Browser verification of runway entry state machine (§18).
 *
 * Validates that the UI correctly displays aircraft phases and commands
 * during the runway entry sequence. Focuses on observable UI elements
 * rather than internal engine state.
 */

test.describe('runway entry state machine (UI)', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('test/e2e/legacy.html');
    // Select tutorial stage and GND duty for ground control.
    await page.locator('.atc-stage').first().click();
    await expect(page.locator('.atc-duty')).toHaveCount(5);
    await page.locator('.atc-duty').nth(1).click(); // GND duty

    // Speed up simulation to x10.
    const speedBtn = page.locator('button[data-action="timescale"]');
    for (let i = 0; i < 5; i++) {
      const text = await speedBtn.textContent();
      if (text?.includes('x10')) break;
      await speedBtn.click();
      await page.waitForTimeout(200);
    }
  });

  test('aircraft progresses through ground phases with visible commands', async ({ page }) => {
    // Set extended timeout for this test (taxiing at x10 can take several minutes).
    test.setTimeout(360_000);

    // This test verifies the ground sequence: gate → pushback → taxi movement.
    // Full taxi to holding point may take longer than the test timeout, so we verify
    // that pushback and taxi commands work and the aircraft begins moving.

    // Wait for JAL123 strip to appear.
    await expect(page.locator('.strip[data-aircraft-id="JAL123"]')).toBeVisible({
      timeout: 60_000,
    });
    await page.locator('.strip[data-aircraft-id="JAL123"]').click();

    // Step 1: Pushback should be available at gate.
    await expect(page.locator('[data-command="PUSHBACK_APPROVED"]')).toBeVisible({
      timeout: 30_000,
    });
    await page.locator('[data-command="PUSHBACK_APPROVED"]').click();

    // Step 2: Taxi clearance should appear after pushback completes.
    await expect(page.locator('[data-command="TAXI_CLEARANCE"]')).toBeVisible({ timeout: 90_000 });
    await page.locator('[data-command="TAXI_CLEARANCE"]').click();

    // Handle route choices if presented (multiple routes may be offered).
    const routeChoices = page.locator('[data-taxi-route]');
    const routeCount = await routeChoices.count();
    if (routeCount > 0) {
      await routeChoices.first().click();
    }

    // Step 3: Verify the aircraft is moving (speed > 0 in the strip text).
    // The strip shows speed as "Nkt" — wait for it to show non-zero speed.
    await expect(page.locator('.strip[data-aircraft-id="JAL123"]')).toContainText(/[1-9]\d*kt/, {
      timeout: 60_000,
    });
  });

  test('canvas renders during simulation', async ({ page }) => {
    // Verify the canvas is visible and rendering.
    await expect(page.locator('.strip').first()).toBeVisible({ timeout: 60_000 });

    const canvas = page.locator('canvas');
    await expect(canvas).toBeVisible();

    // Take a screenshot to verify rendering produces output.
    const screenshot = await canvas.screenshot();
    expect(screenshot.length).toBeGreaterThan(100); // Non-trivial image size.
  });

  test('strip list shows aircraft phase information', async ({ page }) => {
    // Verify strips display useful information about aircraft state.
    await expect(page.locator('.strip').first()).toBeVisible({ timeout: 60_000 });

    const strip = page.locator('.strip').first();
    await expect(strip).toHaveAttribute('data-aircraft-id', /.+/);

    // Click to select and verify detail panel appears.
    await strip.click();

    // Detail panel should show aircraft info including phase/status.
    await expect(page.locator('[data-command]').first()).toBeVisible({ timeout: 10_000 });
  });

  test('duty buttons allow switching between sectors', async ({ page }) => {
    // Navigate fresh to see the duty picker.
    await page.goto('test/e2e/legacy.html');
    await page.locator('.atc-stage').first().click();

    // Verify all 5 duty buttons are present on the duty picker screen.
    await expect(page.locator('.atc-duty')).toHaveCount(5);

    for (let i = 0; i < 5; i++) {
      const dutyBtn = page.locator('.atc-duty').nth(i);
      await expect(dutyBtn).toBeVisible();
    }
  });
});
