import { test, expect } from '@playwright/test';
test('control a full day from the new opening screen', async ({ page }) => {
  await page.clock.install({ time: '2026-01-01T12:00:00Z' });
  await page.goto('.');
  await page.clock.pauseAt('2026-01-01T12:01:00Z');
  await expect(page.locator('h1')).toHaveText('海風空港');
  const click = async (selector: string) => page.locator(selector).dispatchEvent('click');
  await click('.primary');
  await click('#audio');
  let time = 0;
  for (const [at, id, order] of [
    [1, 'JAL103', 'push'],
    [92, 'JAL103', 'taxi'],
    [101, 'ANA202', 'clear'],
    [356, 'JAL103', 'depart'],
    [360, 'ANA202', 'park'],
    [465, 'JAL121', 'push'],
    [556, 'JAL121', 'taxi'],
    [707, 'JAL121', 'depart'],
    [725, 'ANA216', 'clear'],
    [980, 'ANA216', 'park'],
    [1051, 'JAL139', 'push'],
    [1142, 'JAL139', 'taxi'],
    [1295, 'JAL139', 'depart'],
    [1303, 'ANA230', 'clear'],
    [1560, 'ANA230', 'park'],
  ] as const) {
    await page.clock.fastForward((at - time) * 1000);
    time = at;
    if (at === 101) {
      await expect(page.locator('#log')).toContainText('eight mile final');
      await expect(page.locator('#clock')).toHaveText('07:01:41');
    }
    await page.locator('#list button').filter({ hasText: id }).dispatchEvent('click');
    await expect(page.locator('[data-order=' + order + ']')).toBeEnabled();
    await click('[data-order=' + order + ']');
  }
  await page.clock.fastForward(132000);
  await expect(page.locator('h1')).toContainText('★★★');
  await click('.primary');
  await expect(page.locator('nav button:disabled')).toContainText('交差する便');
});
test('cross to 09L while sequencing traffic on 09R', async ({ page }) => {
  await page.clock.install({ time: '2026-01-01T12:00:00Z' });
  await page.goto('./?day=4');
  await page.clock.pauseAt('2026-01-01T12:01:00Z');
  const click = async (selector: string) => page.locator(selector).dispatchEvent('click');
  await click('.primary');
  await click('#audio');
  await expect(page.locator('.track')).toHaveCount(2);
  await click('[data-order=push]');
  await page.clock.fastForward(91000);
  await click('[data-order=far]');
  await page.clock.fastForward(158000);
  await click('[data-order=cross]');
  await expect(page.locator('.track .cross')).toContainText('JAL103');
  await click('.track .pending:has-text("ANA202")');
  await expect(page.locator('#focus')).toContainText('ANA202');
  await click('[data-order=clear]');
  await page.clock.fastForward(46000);
  await page.locator('#list button').filter({ hasText: 'JAL103' }).dispatchEvent('click');
  await click('[data-order=depart]');
  await page.clock.fastForward(57000);
  await expect(page.locator('#conditions')).toContainText('09L JAL103 / 09R ANA202');
});
