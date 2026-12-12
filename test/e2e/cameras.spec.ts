import { expect, test } from '@playwright/test';

test('respond to a flight while watching it from different cameras', async ({ page }) => {
  await page.goto('test/e2e/legacy.html');
  await page.locator('.atc-stage').first().click();
  await page.locator('.atc-duty').nth(1).click();
  const next = page.locator('.next-request');
  await expect(next).toBeEnabled({ timeout: 30000 });
  await next.click();
  await expect(page.locator('.strip-selected')).toContainText('JAL123');
  await expect(page.locator('.map-mode')).not.toContainText('読み込み中');
  if (await page.locator('.camera-bar').isVisible()) {
    await page.locator('[data-shot="27"]').click();
    await expect(page.locator('.map-mode')).toContainText('RWY 27');
    await page.locator('[data-shot="chase"]').click();
    await expect(page.locator('.map-mode')).toContainText('JAL123');
  }
  await page.locator('[data-command="PUSHBACK_APPROVED"]').click();
  await page.locator('[data-action="zoom-radar"]').click();
  await expect(page.locator('.camera-bar')).toBeHidden();
  await expect(page.locator('.strip-selected')).toContainText('JAL123');
});
