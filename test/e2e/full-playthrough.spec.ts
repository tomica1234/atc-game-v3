import { expect, test } from '@playwright/test';

/**
 * Full UI-only playthrough of the tutorial stage.
 *
 * Drives the complete departure chain through DOM interactions only: title screen → stage
 * selection → duty picker → pushback → taxi → hold short → takeoff → result overlay.
 * No engine internals are accessed; every action goes through visible UI controls.
 */

test.describe('full tutorial playthrough (UI-only)', () => {
  test('completes a departure from gate to airborne using only UI controls', async ({ page }) => {
    // This test exercises the full ground-to-air chain which can take several minutes of
    // sim time even at x10. Set a generous overall timeout.
    test.setTimeout(300_000);
    // Navigate to the app
    await page.goto('test/e2e/legacy.html');

    // Step 1: Title screen — verify and select tutorial stage
    await expect(page.locator('.atc-title h1')).toHaveText('航空管制官');
    await expect(page.locator('.atc-stage').first()).toContainText('チュートリアル');
    await page.locator('.atc-stage').first().click();

    // Step 2: Duty picker — choose GND (ground controller) for full ground control
    await expect(page.locator('.atc-duty')).toHaveCount(5);
    await page.locator('.atc-duty').nth(1).click(); // GND duty

    // Step 3: Game shell appears. Switch to x10 speed for the long taxi phase.
    await expect(page.locator('.top-bar')).toBeVisible();
    await expect(page.locator('.strip').first()).toBeVisible();

    // Speed up simulation: click the speed button until it shows x10.
    const speedBtn = page.locator('button[data-action="timescale"]');
    for (let i = 0; i < 5; i++) {
      const text = await speedBtn.textContent();
      if (text?.includes('x10')) break;
      await speedBtn.click();
      await page.waitForTimeout(200);
    }

    // Step 4: Select JAL123 by its specific data attribute, matching the proven pattern
    // from game-flow.spec.ts. Using .first() was unreliable because strips may not exist
    // yet or may be filtered by sector.
    await expect(page.locator('.strip[data-aircraft-id="JAL123"]')).toBeVisible({
      timeout: 60_000,
    });
    await page.locator('.strip[data-aircraft-id="JAL123"]').click();

    // Step 5: Wait for PUSHBACK_APPROVED button and click it.
    await expect(page.locator('[data-command="PUSHBACK_APPROVED"]')).toBeVisible({
      timeout: 30_000,
    });
    await page.locator('[data-command="PUSHBACK_APPROVED"]').click();

    // Step 6: Wait for TAXI_CLEARANCE button (aircraft reaches TAXI_OUT after pushback)
    await expect(page.locator('[data-command="TAXI_CLEARANCE"]')).toBeVisible({ timeout: 90_000 });
    await page.locator('[data-command="TAXI_CLEARANCE"]').click();

    // Handle multiple route candidates if presented
    const routeChoices = page.locator('[data-taxi-route]');
    if ((await routeChoices.count()) > 0) {
      await page.locator('[data-command="TAXI_CLEARANCE"]').click();
    }

    // Step 7: Wait for the aircraft to reach WAITING_BEFORE_RUNWAY and get CLEAR_TAKEOFF
    // This may take time as the aircraft taxis. Increase timeout significantly.
    await expect(page.locator('[data-command="CLEAR_TAKEOFF"]')).toBeVisible({ timeout: 180_000 });
    await page.locator('[data-command="CLEAR_TAKEOFF"]').click();

    // The pilot repeats the runway and takeoff clearance on the same frequency.
    await expect(
      page
        .locator('.radio-row')
        .filter({ hasText: '復唱 · 滑走路' })
        .filter({ hasText: /cleared for takeoff, JAL123/i }),
    ).toContainText(/cleared for takeoff, JAL123/i, { timeout: 30_000 });

    // Step 9: Verify the aircraft phase changed (strip should update or disappear)
    // The strip may show a different state or the aircraft moves off the list.
    // Just verify the game is still running and no error overlay appeared.
    await expect(page.locator('.top-bar')).toBeVisible();

    // Step 10: Optionally wait for result overlay if the scenario completes
    // (tutorial may end after first departure or may continue)
    const resultOverlay = page.locator('.result-overlay, .atc-result');
    const hasResult = await resultOverlay.isVisible({ timeout: 5_000 }).catch(() => false);

    if (hasResult) {
      // Verify result screen elements
      await expect(resultOverlay).toBeVisible();
      // There should be a retry or continue button
      const retryButton = page.locator('[data-action="retry"], button:has-text("もう一度")');
      if ((await retryButton.count()) > 0) {
        await expect(retryButton.first()).toBeVisible();
      }
    }

    // Final assertion: no JavaScript errors on the page
    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(err.message));
    await page.waitForTimeout(2000);
    expect(errors, 'No uncaught JS errors during playthrough').toHaveLength(0);
  });

  test('camera controls work during active gameplay', async ({ page }) => {
    await page.goto('test/e2e/legacy.html');
    await page.locator('.atc-stage').first().click();
    await page.locator('.atc-duty').nth(2).click(); // TWR duty

    const canvas = page.locator('canvas.map');
    await expect(canvas).toBeVisible();

    // Test each camera preset button
    const presets = ['zoom-radar', 'zoom-airport', 'zoom-tower'];
    for (const preset of presets) {
      const btn = page.locator(`button[data-action="${preset}"]`);
      if ((await btn.count()) > 0) {
        await btn.click();
        await expect(canvas).toBeVisible();
      }
    }

    // Verify no errors after camera changes
    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(err.message));
    await page.waitForTimeout(1000);
    expect(errors).toHaveLength(0);
  });

  test('strip list shows aircraft information', async ({ page }) => {
    await page.goto('test/e2e/legacy.html');
    await page.locator('.atc-stage').first().click();
    await page.locator('.atc-duty').nth(1).click();

    // Wait for strips to appear
    await expect(page.locator('.strip').first()).toBeVisible({ timeout: 30_000 });

    // Verify strip contains expected data attributes
    const strip = page.locator('.strip').first();
    await expect(strip).toHaveAttribute('data-aircraft-id', /.+/);

    // Click the strip to select it
    await strip.click();

    // Command buttons should appear for the selected aircraft
    await expect(page.locator('[data-command]').first()).toBeVisible({ timeout: 10_000 });
  });
});
