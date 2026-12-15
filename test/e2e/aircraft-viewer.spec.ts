import { expect, test } from '@playwright/test';

test('shared aircraft viewer renders A380 and the existing fleet', async ({ page }) => {
  await page.goto('?model=A388');
  await expect(page.locator('#app')).toHaveAttribute('data-model-ready', 'A388');
  await expect(page.locator('canvas')).toBeVisible();
  for (const view of ['perspective', 'front', 'side', 'top']) {
    await page.locator('button[data-view="' + view + '"]').click();
    await page.waitForTimeout(300);
    await page.screenshot({ path: 'test-results/aircraft-a388-' + view + '.png' });
  }
  for (const id of ['B738', 'B788', 'E170', 'DH8D']) {
    await page.getByLabel('Aircraft model').selectOption(id);
    await expect(page.locator('#app')).toHaveAttribute('data-model-ready', id);
    await page.waitForTimeout(300);
    await page.screenshot({ path: 'test-results/aircraft-' + id + '.png' });
  }
});
