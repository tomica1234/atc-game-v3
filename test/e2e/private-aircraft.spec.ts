import { expect, test } from '@playwright/test';

test.skip(!process.env.PRIVATE_AIRCRAFT_TEST, 'Requires private local asset cache');

test('renders imported A380 and switches actual airline textures', async ({ page }) => {
  await page.goto('?external=A388');
  await expect(page.locator('#app')).toHaveAttribute('data-model-ready', 'A388');
  await expect(page.locator('canvas')).toBeVisible();
  console.log('A388 triangles', await page.locator('#app').getAttribute('data-triangles'));
  console.log('A388 source bounds', await page.locator('#app').getAttribute('data-source-size'));
  for (const view of ['perspective', 'front', 'side', 'top']) {
    await page.locator('button[data-view="' + view + '"]').click();
    await page.waitForTimeout(250);
    await page.screenshot({ path: 'test-results/import-a388-' + view + '.png' });
  }
  for (const airline of ['UAE', 'SIA', 'DLH']) {
    await page.getByLabel('Airline livery').selectOption(airline);
    await expect(page.locator('#app')).toHaveAttribute('data-paint-ready', airline);
    await expect(page.locator('#app')).not.toHaveAttribute('data-paint-materials', '0');
    await page.locator('button[data-view="perspective"]').click();
    await page.waitForTimeout(250);
    await page.screenshot({ path: 'test-results/import-a388-' + airline + '.png' });
  }
  for (const [id, airline] of [
    ['B738', 'JEX'],
    ['B788', 'AAL'],
    ['E170', 'AFR'],
    ['DH8D', 'ASA'],
  ]) {
    await page.getByLabel('External aircraft').selectOption(id!);
    await expect(page.locator('#app')).toHaveAttribute('data-model-ready', id!);
    console.log(id, 'triangles', await page.locator('#app').getAttribute('data-triangles'));
    await page.getByLabel('Airline livery').selectOption(airline!);
    await expect(page.locator('#app')).toHaveAttribute('data-paint-ready', airline!);
    await page.waitForTimeout(250);
    await page.screenshot({ path: 'test-results/import-' + id + '-' + airline + '.png' });
  }
});
