import { test, expect, type Page } from '@playwright/test';

const click = (page: Page, selector: string) => page.locator(selector).dispatchEvent('click');

/** Exercise actual time and UI transitions without paying for 30 minutes of frame rendering. */
async function start(page: Page, day = 0, mapOnly = true, kansai = false) {
  // Browser tests verify transmitted text without playing unexpectedly loud system voices.
  await page.addInitScript(() => {
    const synth = window.speechSynthesis;
    (window as unknown as { spoken: string[] }).spoken = [];
    synth.speak = (utterance) => {
      (window as unknown as { spoken: string[] }).spoken.push(utterance.text);
      if (utterance.onend)
        setTimeout(() => {
          const finish = utterance.onend;
          if (finish) finish.call(utterance, {} as SpeechSynthesisEvent);
        }, 0);
    };
  });
  if (mapOnly)
    await page.addInitScript(() => {
      const proto = HTMLCanvasElement.prototype;
      const getter = Object.getOwnPropertyDescriptor(proto, 'getContext')!
        .value as typeof proto.getContext;
      proto.getContext = new Proxy(getter, {
        apply(target, canvas, args) {
          if (args[0] === 'webgl2') return null;
          return Reflect.apply(target, canvas, args) as RenderingContext | null;
        },
      });
    });
  await page.clock.install({ time: '2026-01-01T12:00:00Z' });
  await page.goto((kansai ? './kix/?day=' : './?day=') + day);
  await page.clock.pauseAt('2026-01-01T12:01:00Z');
  await expect(page.locator('h1')).toHaveText(kansai ? '関西国際空港' : '大阪国際空港');
  await click(page, '#volume-toggle');
  await click(page, '#start');
  await expect(page.locator('.desk')).toBeVisible();
  await expect(page.locator('#loading')).toBeHidden();
  let time = 0;
  return async (at: number) => {
    if (at > time) await page.clock.fastForward((at - time) * 1000);
    time = at;
  };
}
async function command(page: Page, id: string, order: string) {
  const action = '[data-order="' + order + '"]';
  await expect(page.locator('#' + id)).toBeVisible();
  await click(page, '#' + id);
  await expect(page.locator(action)).toBeVisible();
  await expect(page.locator(action)).toBeEnabled();
  await click(page, action);
}
test('runs the morning roster through both runways and saves the result without WebGL', async ({
  page,
}) => {
  const advance = await start(page);
  await expect(page.locator('.desk')).toHaveClass(/map-open/);
  await expect(page.locator('.track')).toHaveCount(2);
  for (const [at, id, order] of [
    [1, 'JAL103', 'push'],
    [92, 'JAL103', 'taxi'],
    [101, 'ANA202', 'clear'],
    [243, 'JAL103', 'cross'],
    [356, 'ANA202', 'park'],
    [395, 'JAL103', 'depart'],
    [461, 'JAL121', 'push'],
    [552, 'JAL121', 'taxi'],
    [704, 'JAL121', 'depart'],
    [725, 'ANA216', 'clear'],
    [976, 'ANA216', 'park'],
    [1051, 'JAL139', 'push'],
    [1142, 'JAL139', 'taxi'],
    [1294, 'JAL139', 'cross'],
    [1302, 'ANA230', 'clear'],
    [1557, 'ANA230', 'cross'],
    [1558, 'JAL139', 'depart'],
    [1594, 'ANA230', 'park'],
  ] as const) {
    await advance(at);
    if (at === 101) {
      await expect(page.locator('#log')).toContainText('eight mile final, runway three two right');
      await expect(page.locator('#clock')).toHaveText('07:01:41');
    }
    await command(page, id, order);
    if (at === 243)
      await expect(page.locator('#log')).toContainText('Charlie one, Bravo, Whiskey two');
    if (at === 1557)
      await expect(page.locator('#log')).toContainText(
        'cross runway three two right at Charlie four',
      );
    expect(await page.locator('.viewport').evaluate((e) => e.clientHeight)).toBeGreaterThan(520);
  }
  await advance(1726);
  await expect(page.locator('dialog h2')).toHaveText('全便の管制を完了');
  await expect(page.locator('.won')).toHaveCount(3);
  await expect(page.locator('dialog .plan>div')).toHaveCount(6);
  await click(page, '[data-flight-review="ANA202"]');
  await expect(page.locator('#focus')).toContainText('ANA202');
  await expect(page.locator('#clock')).toHaveText('07:04:37');
  await expect(page.locator('#playback')).toBeVisible();
  await click(page, '#back-live');
  await expect(page.locator('dialog .won')).toHaveCount(3);
  await click(page, '#again');
  await expect(page.locator('#mission')).toContainText('交差する便');
  await expect(page.locator('.total')).toContainText(
    '3 / ' + 3 * (await page.locator('.mission').count()),
  );
});
test('a 787 follows W1 and respects a near-runway arrival', async ({ page }) => {
  const advance = await start(page, 4);
  await advance(1);
  await command(page, 'JAL103', 'push');
  await advance(92);
  await expect(page.locator('[data-order="taxiW1"]')).toBeVisible();
  await expect(page.locator('[data-order="taxiW2"]')).toBeVisible();
  await expect(page.locator('[data-order="taxiC1"]')).toBeVisible();
  await command(page, 'JAL103', 'far');
  await advance(249);
  await command(page, 'JAL103', 'cross');
  await advance(250);
  await expect(page.locator('.track .cross')).toContainText('JAL103');
  await click(page, '.track .pending:has-text("ANA202")');
  await expect(page.locator('#focus')).toContainText('ANA202');
  await command(page, 'ANA202', 'clear');
  await advance(295);
  await click(page, '#JAL103');
  await expect(page.locator('#focus')).toContainText('W1');
  await expect(page.locator('[data-order="depart"]')).toBeHidden();
  await advance(445);
  await command(page, 'JAL103', 'depart');
  await expect(page.locator('#log')).toContainText('runway three two left, cleared for takeoff');
});
test('time controls, pause, readback and manual go-around confirmation', async ({ page }) => {
  await start(page);
  await click(page, '#ANA202');
  await click(page, '[data-order="continue"]');
  await expect(page.locator('#log')).toContainText('continue approach');
  await page.keyboard.press('n');
  await expect(page.locator('#clock')).toHaveText('07:01:40');
  await expect(page.locator('#log')).toContainText('continuing approach');
  await click(page, '#speed');
  await expect(page.locator('#speed')).toHaveText('×2');
  await page.keyboard.press('Space');
  await expect(page.locator('#resume')).toBeVisible();
  await page.clock.fastForward(46000);
  await expect(page.locator('#clock')).toHaveText('07:01:40');
  await page.keyboard.press('Space');
  await command(page, 'ANA202', 'clear');
  await click(page, '[data-order="around"]');
  await expect(page.locator('#focus')).toContainText('着陸許可済み');
  await page.keyboard.press('Escape');
  await expect(page.locator('[data-order="around"]')).not.toContainText('確定');
  await click(page, '[data-order="around"]');
  await click(page, '[data-order="around"]');
  await expect(page.locator('#focus')).toContainText('復行中');
  await expect(page.locator('#log')).toContainText('go around');
});
test('narrow touch layout keeps controls, map and communication history reachable', async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 760 });
  const advance = await start(page, 1);
  await advance(2);
  await click(page, '#ANA202');
  await expect(page.locator('#actions .order:visible')).toHaveCount(4);
  await expect(page.locator('[data-order="change"]')).toBeInViewport();
  await click(page, '[data-order="change"]');
  await expect(page.locator('#focus .strip-id')).toHaveText('RWY 32L');
  await click(page, '#history');
  await expect(page.locator('dialog #log')).toContainText('expect runway three two left');
  await page.keyboard.press('Escape');
  await expect(page.locator('.comms #log')).toHaveCount(1);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(375);
});
test('starts an actual 3D session and switches between cameras and map', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error' && /three|webgl|shader/i.test(m.text())) errors.push(m.text());
  });
  const supported = await page.evaluate(() =>
    Boolean(document.createElement('canvas').getContext('webgl2')),
  );
  const advance = await start(page, 0, false);
  await advance(1);
  if (supported) {
    await expect(page.locator('#world canvas')).toBeVisible();
    expect(
      await page.locator('.desk [id]').evaluateAll((els) => {
        const ids = els.map((el) => el.id);
        return ids.filter((id, i) => ids.indexOf(id) !== i);
      }),
    ).toEqual([]);
    await page.keyboard.press('2');
    await advance(2);
    await expect(page.locator('[data-view="1"]')).toHaveAttribute('aria-pressed', 'true');
    await page.keyboard.press('3');
    await advance(3);
    await expect(page.locator('[data-view="2"]')).toHaveAttribute('aria-pressed', 'true');
    await page.keyboard.press('6');
    await advance(3.1);
    await expect(page.locator('#nose-view')).toHaveAttribute('aria-pressed', 'true');
    await click(page, '#nose-view');
    await expect(page.locator('#nose-view')).toHaveAttribute('aria-pressed', 'false');
    await page.keyboard.press('4');
    await advance(4);
    await expect(page.locator('#world')).toBeHidden();
  }
  await expect(page.locator('#map')).toBeVisible();
  expect(errors).toEqual([]);
});

test('fast-forward assist stops short of a missed landing even on a long frame', async ({
  page,
}) => {
  await start(page);
  await command(page, 'JAL103', 'push');
  for (let i = 0; i < 4; i++) await click(page, '#speed');
  await expect(page.locator('#speed')).toHaveText('×16');
  await page.clock.fastForward(20000);
  await expect(page.locator('#speed')).toHaveText('×1');
  await expect(page.locator('#clock')).toHaveText('07:04:15');
  await expect(page.locator('#ANA202')).toHaveClass(/urgent/);
  await expect(page.locator('#event')).toContainText('未許可');
  await command(page, 'ANA202', 'clear');
  await page.clock.fastForward(46000);
  await expect(page.locator('#focus')).toContainText('着陸滑走中');
  await expect(page.locator('.jump.request')).toContainText('JAL103');
  await click(page, '.jump.request');
  await expect(page.locator('#clock')).toHaveText('07:05:01');
  await expect(page.locator('[data-order=taxi]')).toBeEnabled();
});

test('an old go-around confirmation expires, restarting opens the same shift directly', async ({
  page,
}) => {
  const advance = await start(page, 1);
  await advance(60);
  await command(page, 'ANA202', 'clear');
  await click(page, '[data-order=around]');
  await expect(page.locator('[data-order=around]')).toContainText('確定');
  await advance(66);
  await expect(page.locator('[data-order=around]')).not.toContainText('確定');
  await click(page, '[data-order=around]');
  await expect(page.locator('#focus')).toContainText('着陸許可済み');
  await click(page, '#pause');
  await click(page, '#restart');
  await expect(page.locator('#clock')).toHaveText('10:00:00');
  await expect(page.locator('[data-order=push]')).toBeVisible();
  await expect(page.locator('#log')).not.toContainText('cleared to land');
});

test('small runway slots retain a readable flight number and an accessible callsign', async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 740 });
  const advance = await start(page, 1);
  await advance(55);
  await command(page, 'ANA202', 'clear');
  await advance(298);
  const slot = page.getByRole('button', { name: /32R ANA202/ });
  await expect(slot).toBeVisible();
  await expect(slot.locator('em')).toBeHidden();
  await expect(slot.locator('strong')).toBeInViewport();
  expect(await slot.locator('strong').evaluate((e) => e.clientWidth >= e.scrollWidth)).toBe(true);
  await click(page, '#JAL103');
  await slot.dispatchEvent('click');
  await expect(page.locator('#focus')).toContainText('ANA202');
});

test('replays an out-and-back circuit, branches before the decision, and restores after reload', async ({
  page,
}) => {
  const advance = await start(page);
  await command(page, 'JAL103', 'push');
  await advance(93);
  await command(page, 'JAL103', 'taxi');
  await advance(101);
  await command(page, 'ANA202', 'clear');
  await advance(121);
  await click(page, '[data-order="around"]');
  await click(page, '[data-order="around"]');
  await advance(158);
  await expect(page.locator('#focus')).toContainText('復行中');
  await click(page, '#pause');
  await click(page, '#review');
  await expect(page.locator('#playback')).toBeVisible();
  await expect(page.locator('#actions')).toBeHidden();
  const seek = async (t: number) =>
    page.locator('#seek').evaluate((node, at) => {
      const slider = node as HTMLInputElement;
      slider.value = String(at);
      slider.dispatchEvent(new Event('input'));
    }, t);
  await seek(125);
  await expect(page.locator('#log')).toContainText('go around');
  await seek(114);
  await expect(page.locator('#log')).not.toContainText('go around');
  await expect(page.locator('#log .readback').first()).toContainText('07:01:42');
  await expect(page.locator('#log .readback').first()).not.toContainText('wind');
  await expect(page.locator('#log .atc').first()).toContainText(
    'wind three one zero at five knots',
  );
  await click(page, '#branch');
  await expect(page.locator('#playback')).toBeHidden();
  await expect(page.locator('#focus')).toContainText('着陸許可済み');
  await click(page, '#pause');
  await page.reload();
  await expect(page.locator('#continue')).toContainText('続きから');
  await click(page, '#continue');
  await expect(page.locator('.desk')).toBeVisible();
  await expect(page.locator('#loading')).toBeHidden();
  await expect(page.locator('#clock')).toHaveText('07:01:54');
  await page.clock.fastForward(18000);
  await expect(page.locator('#focus')).toContainText('着陸許可済み');
  await expect(page.locator('#log')).not.toContainText('go around');
});

test('shows approach radar and separate ground control on a phone without WebGL', async ({
  page,
}) => {
  await page.setViewportSize({ width: 340, height: 650 });
  const advance = await start(page, 1);
  await page.keyboard.press('5');
  await advance(374);
  await expect(page.locator('#radar')).toBeVisible();
  await expect(page.locator('#map')).toBeHidden();
  await click(page, '#ANA202');
  await expect(page.locator('#focus')).toContainText('復行中');
  await expect(page.locator('.order:visible')).toHaveCount(0);
  const canvas = page.locator('#radar');
  const frame = () => canvas.evaluate((el) => (el as HTMLCanvasElement).toDataURL());
  const before = await frame();
  await click(page, '#plus');
  await advance(375);
  expect((await frame()) !== before).toBe(true);
  await page.keyboard.press('4');
  await advance(376);
  await expect(page.locator('#map')).toBeVisible();
  await expect(page.locator('#radar')).toBeHidden();
  await expect(page.locator('#map')).toHaveJSProperty('width', 340);
});

test('voice picker previews neural/fallback voices and persists playback speed on a phone', async ({
  page,
}) => {
  await page.addInitScript(() => {
    (window as unknown as { spokenCount: number }).spokenCount = 0;
    if (window.speechSynthesis) {
      window.speechSynthesis.speak = (u: SpeechSynthesisUtterance) => {
        (window as unknown as { spokenCount: number }).spokenCount += 1;
        setTimeout(() => {
          u.onend?.call(u, {} as SpeechSynthesisEvent);
        }, 0);
      };
    }
    const proto = AudioBufferSourceNode.prototype;
    const origStart = Object.getOwnPropertyDescriptor(proto, 'start')?.value as
      ((when?: number, offset?: number, duration?: number) => void) | undefined;
    if (origStart) {
      proto.start = function (when?: number, offset?: number, duration?: number): void {
        if (!this.loop) {
          (window as unknown as { spokenCount: number }).spokenCount += 1;
        }
        Reflect.apply(origStart, this, [when, offset, duration]);
      };
    }
  });
  await page.setViewportSize({ width: 360, height: 740 });
  await page.goto('./');
  await click(page, '#setup');
  await page.locator('.voice-picker summary').click();
  await expect(page.locator('#tower-voice')).toContainText('Jasper');
  await expect(page.locator('#pilot-voice')).toContainText('自動');
  await page.locator('#tempo').evaluate((el: HTMLInputElement) => {
    el.value = '89';
    el.dispatchEvent(new Event('input'));
  });
  await click(page, '[data-sample="controller"]');
  await expect
    .poll(() => page.evaluate(() => (window as unknown as { spokenCount: number }).spokenCount))
    .toBeGreaterThanOrEqual(1);
  await click(page, '[data-sample="pilot"]');
  await expect
    .poll(() => page.evaluate(() => (window as unknown as { spokenCount: number }).spokenCount))
    .toBeGreaterThanOrEqual(2);
  expect(await page.locator('dialog').evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(
    true,
  );
  await page.reload();
  await click(page, '#setup');
  await expect(page.locator('#tempo')).toHaveValue('89');
});

test('radio audio follows the selected aircraft while keeping other traffic in the log', async ({
  page,
}) => {
  await page.addInitScript(() => {
    const proto = AudioBufferSourceNode.prototype;
    const origStart = Object.getOwnPropertyDescriptor(proto, 'start')?.value as
      ((when?: number, offset?: number, duration?: number) => void) | undefined;
    if (origStart) {
      proto.start = function (when?: number, offset?: number, duration?: number): void {
        if (!this.loop) {
          const w = window as unknown as { spoken?: string[] };
          (w.spoken ??= []).push('vhf-buffer');
        }
        Reflect.apply(origStart, this, [when, offset, duration]);
      };
    }
  });
  const advance = await start(page);
  await click(page, '#audio');
  await advance(100);
  await expect(page.locator('#log')).toContainText('ANA202');
  expect(
    await page.evaluate(() => (window as unknown as { spoken: string[] }).spoken),
  ).toHaveLength(0);
  await command(page, 'ANA202', 'clear');
  await expect
    .poll(() => page.evaluate(() => (window as unknown as { spoken: string[] }).spoken.length > 0))
    .toBe(true);
});

test('Kansai uses the shared tower with independent departure and arrival runways', async ({
  page,
}) => {
  const advance = await start(page, 0, true, true);
  await expect(page.locator('#timeline')).toContainText('06L');
  await expect(page.locator('#timeline')).toContainText('06R');
  await expect(page.locator('#log')).toContainText('Kansai Ground');
  await advance(1);
  await command(page, 'JAL103', 'push');
  await advance(92);
  await command(page, 'JAL103', 'taxi');
  await advance(101);
  await command(page, 'ANA202', 'clear');
  await advance(243);
  await command(page, 'JAL103', 'depart');
  await advance(356);
  await command(page, 'ANA202', 'park');
  await advance(487);
  await expect(page.locator('#completed')).toContainText('2 / 4');
});

test('changes airports in the same document and restores the selected shift', async ({ page }) => {
  const advance = await start(page, 1, true, true);
  await advance(10);
  await click(page, '#pause');
  const original = page.url().split('?')[0];
  const marker = await page.evaluateHandle(() => document);
  await click(page, '#switch-airport');
  await expect(page.locator('h1')).toHaveText('大阪国際空港');
  await page.locator('[data-airport=KIX]').click();
  await expect(page.locator('#mission')).toContainText('実ダイヤ');
  await expect(page.locator('#continue')).toBeVisible();
  await page.locator('[data-airport=ITM]').click();
  await expect(page.locator('.mission')).toHaveCount(12);
  expect(page.url()).toBe(original);
  expect(await marker.evaluate((d) => d === document)).toBe(true);
  await click(page, '#start');
  await expect(page.locator('#timeline')).toContainText('32L');
});

test('renders Kansai 3D terminal, 06R inspection, intersection taxi and Osaka Bay radar', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error' && /three|webgl|shader/i.test(m.text())) errors.push(m.text());
  });
  const supported = await page.evaluate(() =>
    Boolean(document.createElement('canvas').getContext('webgl2')),
  );
  const advance = await start(page, 3, false, true);
  await expect(page.locator('.comms h2')).toContainText('TWR 118.2');
  await expect(page.locator('#inspect')).toContainText('06R 点検まで');
  await advance(211);
  await command(page, 'MM215', 'push');
  await advance(302);
  await click(page, '#MM215');
  await expect(page.locator('[data-order="taxiW2"]')).toContainText('A12');
  await expect(page.locator('[data-order="change"]')).toContainText('06L');
  if (supported) {
    await expect(page.locator('#world canvas')).toBeVisible();
    await page.keyboard.press('2');
    await advance(303);
    await page.keyboard.press('3');
    await advance(304);
    await page.keyboard.press('7');
    await advance(305);
  }
  await page.keyboard.press('5');
  await advance(306);
  await expect(page.locator('#radar')).toBeVisible();
  expect(errors).toEqual([]);
});

test('supports Fukuoka (FUK) tab, Career rank modal, Custom Flight Builder, and hotkeys', async ({
  page,
}) => {
  await page.addInitScript(() => {
    if (window.speechSynthesis) {
      window.speechSynthesis.speak = (u: SpeechSynthesisUtterance) => {
        setTimeout(() => {
          u.onend?.call(u, {} as SpeechSynthesisEvent);
        }, 0);
      };
    }
  });
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('./');
  await click(page, '#career');
  await expect(page.locator('dialog h2')).toContainText('管制官キャリア');
  await click(page, 'dialog .close');
  await click(page, '#custom-mode');
  await expect(page.locator('dialog h2')).toContainText('カスタム運航ビルダー');
  await click(page, 'dialog .close');

  await page.locator('[data-airport="FUK"]').click();
  await expect(page.locator('h1')).toHaveText('福岡空港');
  await expect(page.locator('.airport-code')).toContainText('RJFF');
  await click(page, '#volume-toggle');
  await click(page, '#start');
  await expect(page.locator('.desk')).toBeVisible();
  await expect(page.locator('#loading')).toBeHidden();
  await expect(page.locator('#timeline')).toContainText('34L');
  await expect(page.locator('#timeline')).toContainText('34R');
  await expect(page.locator('#log')).toContainText('Fukuoka Ground');

  // Issue pushback clearance using keyboard shortcut 'c'
  await click(page, '#ANA420');
  await page.keyboard.press('c');
  await expect(page.locator('#log')).toContainText('pushback approved');
  await page.keyboard.press('5');
  await expect(page.locator('#radar')).toBeVisible();
  expect(errors).toEqual([]);
});
