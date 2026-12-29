import {
  selectAirport,
  airport,
  kix,
  fuk,
  designator,
  type AirportCode,
} from '../content/airports/kansai';
import { activeAirport, airportAsset } from '../content/airports';
import {
  aircraft,
  days,
  duration,
  taxiRoute,
  returning,
  Tower,
  type Order,
  reciprocal,
  type Plane,
} from './operations';
import type { Day } from '../content/airports/rjoo';
import { saveEndlessBest } from './custom-endless';
import {
  best,
  brand,
  mixer,
  bindMixer,
  icon,
  hhmmss,
  audioButton,
  bindFullScreen,
  save,
  pad,
  type Options,
  type Icon,
} from './interface';
import { rainReport } from './weather';
import { boot, guide } from './start';
import { chart } from './map';
import { runwayConflict } from './collision';
import { ambience } from './ambience';
import { radar } from './radar';
import { timeline } from './timeline';
import { radio } from './communications';
import {
  actionName,
  countdown,
  hint,
  remaining,
  status,
  urgent,
  priority,
  nextRequest,
  waiting,
} from './guidance';
import { pose, routeGuide, type Airport } from './itami';
import type { SceneView } from './field';
import type { AircraftImpact } from './engine';
import { playback, reviewControls } from './playback';
import { reviewPoint, type Recording } from './recording';
import { conflictedCallsigns, createAlertChime, detectConflicts } from './alerts';
import { computeScoreBreakdown, recordShiftCareer, renderScoreBreakdownHtml } from './achievements';
import './desk.css';

const cameraIcons: Icon[] = ['focus', 'tower', 'pin', 'map', 'radar', 'expand'];
const speeds = [1, 2, 4, 8, 16];
const impactPresentationMs = 2600;

export function openDesk(
  root: HTMLElement,
  stage: number,
  options: Options,
  previous?: Recording,
  customDay?: Day,
): void {
  const cameras = [
    '機体',
    '管制塔',
    kix ? '展望台' : fuk ? '展望デッキ' : '千里川',
    '地図',
    'レーダー',
  ];
  if (kix || fuk) cameras.push('全景');
  const life = new AbortController(),
    signal = life.signal;
  const day = customDay ?? days[stage]!;
  const dayUrl = (index: number, hash = ''): string => {
    if (customDay?.endless) {
      const q = new URLSearchParams({ mode: 'endless', seed: String(customDay.randomSeed ?? 1) });
      return location.pathname + '?' + q.toString() + hash;
    }
    if (customDay) {
      return location.pathname + location.search + hash;
    }
    const query = new URLSearchParams({ day: String(index) });
    const seed = days[index]?.randomSeed;
    if (seed !== undefined) query.set('seed', String(seed));
    return location.pathname + '?' + query.toString() + hash;
  };
  const airportFull = kix ? '関西国際空港' : fuk ? '福岡空港' : '大阪国際空港';
  const airportShort = kix ? '関空' : fuk ? '福岡' : '伊丹';
  const nextAirport: AirportCode = airport === 'KIX' ? 'ITM' : airport === 'ITM' ? 'FUK' : 'KIX';
  const nextAirportLabel =
    nextAirport === 'ITM' ? '伊丹 ITM' : nextAirport === 'FUK' ? '福岡 FUK' : '関空 KIX';
  const game = new Tower(day);
  game.collisionCheck = (plane, order) => runwayConflict(game, plane, order);
  root.innerHTML = `<main class="desk">
 <header class="console-bar">
   ${brand}<section class="identity"><b>${airport}</b><span>${airportFull}</span></section>
   <div class="score"><span id="points"></span> pt</div>
   <div class="sim-time"><time id="clock"></time><span>残り <b id="left"></b></span></div>
   <div class="time-controls">
    <button id="pause" aria-label="一時停止" title="一時停止・メニュー（Space）">${icon('pause')}</button>
    <button id="speed" aria-label="時間の倍率を変更" title="時間の倍率を変更">×1</button>
    <button id="skip" title="次の交信または状況変化まで進める（N）">${icon('skip')}次の交信</button>
   </div>
   <button id="help" class="bar-tool" aria-label="遊び方">${icon('help')}</button>
   <button id="audio" class="bar-tool"></button>
   <button id="fs" class="bar-tool"></button>
   <span class="elapsed"></span>
 </header>
 <section class="viewport" aria-label="空港">
   <div id="world"></div>
   <canvas id="radar" hidden aria-label="${airportFull} 進入レーダー"></canvas>
   <canvas id="map" aria-label="${airportFull} 管制マップ"></canvas>
   <div class="lens"><nav aria-label="視点">${cameras.map((name, i) => `<button data-view="${i === 5 ? 7 : i}" title="${name}（${i === 5 ? 7 : i + 1}）">${icon(cameraIcons[i]!)}${name}</button>`).join('')}</nav>
   <div id="metar">${day.rain ? icon('rain') + '<span id="conditions"></span>' : ''}${icon('wind')} <span id="wind-readout">${day.wind[0]}° ${day.wind[1]} kt</span></div></div>
   <div id="stca-banner" role="alert" hidden></div>
   <div id="loading" role="status">空港を読み込み中</div>
   <button id="inset" title="地図を開く" aria-label="地図を開く">${icon('expand')}</button>
   <div id="zoom"><button id="nose-view" title="機首から前を見る（6）" aria-label="機首から前を見る" aria-pressed="false">前方</button><button id="plus" aria-label="拡大">+</button><button id="reset" title="視点を戻す" aria-label="視点を戻す">${icon('focus')}</button><button id="minus" aria-label="縮小">−</button></div>
   <div id="event" role="status" hidden></div>
   <div id="impact" role="status" hidden><b>空中衝突</b><span></span></div>
   <small class="sources"><a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">© OpenStreetMap contributors</a><span> / <a href="https://maps.gsi.go.jp/development/ichiran.html" target="_blank" rel="noopener">地理院タイル（加工）</a> / <a href="${kix ? './kix/SOURCES.md' : fuk ? './fuk/SOURCES.md' : './itm/SOURCES.md'}" target="_blank" rel="noopener">${kix ? '関空データ' : fuk ? '福岡データ' : 'PLATEAU · Mapzen'}</a></span></small>
 </section>
 <aside class="traffic">
   <div class="traffic-head"><h2>運航便</h2><span id="completed"></span><button id="plan">${icon('list')} ダイヤ</button></div>
   <div id="flights"></div>
 </aside>
 <section class="lanes"><h2>滑走路 <button id="inspect" disabled></button></h2><div id="timeline"></div></section>
 <section class="comms"><h2>${icon('radio')} 交信記録 <span class="freqs">${kix ? 'DLV 121.65 ・ GND 121.6 ・ TWR 118.2 ・ DEP 119.2' : fuk ? 'DLV 121.65 ・ GND 121.7 ・ TWR 118.4 ・ DEP 119.65' : 'DLV 121.65 ・ GND 121.7 ・ TWR 118.1 ・ DEP 119.5'}</span><button id="radio-scope" type="button" aria-pressed="${options.allRadio}" title="無線音声の対象を切替（選択機のみ / 全便聴受）">${options.allRadio ? '全便聴受' : '選択機のみ'}</button><button id="history" title="交信記録を開く" aria-label="交信記録を開く">${icon('expand')}</button></h2><div id="log"></div></section>
 <section class="command">
   <div id="focus"></div><div id="hint"></div><div id="actions"></div>${reviewControls}
 </section>
 <dialog class="sheet desk-modal"><button class="tool close" aria-label="閉じる">${icon('close')}</button><section></section></dialog>
 </main>`;
  const get = (id: string): HTMLElement => document.getElementById(id)!;
  const button = (id: string): HTMLButtonElement => get(id) as HTMLButtonElement;
  const desk = root.querySelector<HTMLElement>('.desk')!;
  const sheet = root.querySelector('dialog')!;
  const close = sheet.querySelector<HTMLButtonElement>('.close')!;
  const content = sheet.querySelector('section')!;
  const elapsed = root.querySelector<HTMLElement>('.elapsed')!;
  const fields = root.querySelectorAll<HTMLButtonElement>('[data-view]');
  const statusText = (id: string, text: string): void => {
    const el = get(id);
    if (el.textContent !== text) el.textContent = text;
  };
  const log = get('log');
  let field: SceneView | undefined;
  let layout: ReturnType<typeof chart> | undefined;
  let selected: Plane | undefined = priority(game),
    speed = 1,
    view = 0;
  let loaded = false,
    fallback = false,
    over = false,
    staged: Order | undefined,
    previewOrder: Order | undefined,
    validUntil = 0;
  let changed = true,
    drawMap = true,
    last = performance.now(),
    until = 0,
    cache = '',
    lastUi = -1;
  let reopenLog = false;
  let shownImpact: AircraftImpact | undefined,
    impactStartedAt = 0;
  const impactNotice = get('impact');
  function note(text: string): void {
    statusText('event', text);
    get('event').hidden = false;
    until = performance.now() + 4600;
  }
  const voice = radio(game, log, options, note);
  voice.focus(selected?.id);
  const sound = ambience(game, options);
  const alertChime = createAlertChime(options);
  const syncRadioScope = (): void => {
    const scopeBtn = button('radio-scope');
    scopeBtn.textContent = options.allRadio ? '全便聴受' : '選択機のみ';
    scopeBtn.setAttribute('aria-pressed', String(options.allRadio));
  };
  button('radio-scope').onclick = () => {
    options.allRadio = !options.allRadio;
    save('settings', options);
    syncRadioScope();
    note(
      options.allRadio
        ? '無線モニタ: 全便の交信を順番に音声再生します'
        : '無線モニタ: 選択中の機体のみ音声再生します',
    );
  };
  const updateSound = (): void => {
    voice.configure();
    sound.activate();
    syncRadioScope();
  };
  sound.activate();
  desk.addEventListener('pointerdown', sound.activate);
  desk.addEventListener('keydown', sound.activate);
  audioButton(button('audio'), options, updateSound);
  bindFullScreen(button('fs'), signal);
  const stripUpdate = timeline(get('timeline'), game, select);
  const repaint = (): void => {
    drawMap = true;
  };
  let approach: ReturnType<typeof radar> | undefined;
  const review = playback(stage, game, voice, previous, {
    chosen: () => selected,
    sync: (id) => {
      selected = game.visible.find((p) => p.id === id) ?? priority(game);
      voice.focus(selected?.id);
      staged = undefined;
      cache = '';
      get('event').hidden = true;
      changed = drawMap = true;
      last = performance.now();
      paint();
    },
    exit: (done) => {
      speed = 1;
      statusText('speed', '×1');
      if (done) finish();
      else {
        refresh();
        paint();
        last = performance.now();
      }
    },
  });
  function watch(): void {
    openReplay();
  }
  function openReplay(flight?: Plane): void {
    const from = flight ? reviewPoint(flight, game.time).at : Math.max(0, game.time - 60);
    over = false;
    resume();
    speed = 1;
    statusText('speed', '×1');
    if (flight) {
      setView(fallback ? 3 : 0);
    }
    review.show(from, flight?.id);
  }
  function select(p: Plane): void {
    if (p.phase === 'done' || p.release > game.time) return;
    if (view === 5) setView(0);
    selected = p;
    voice.focus(p.id);
    staged = undefined;
    previewOrder = undefined;
    field?.reset();
    changed = true;
    drawMap = true;
    paint();
    const b = button(p.id);
    if (!b.hidden) b.scrollIntoView({ behavior: 'instant', block: 'nearest', inline: 'nearest' });
  }
  const flights = game.planes.map((p) => {
    const b = document.createElement('button');
    b.id = p.id;
    b.className =
      'flight ' +
      (p.arriving ? 'in' : 'out') +
      (p.emergency ? ' emergency' : '') +
      (p.heavy ? ' heavy-flight' : '');
    b.innerHTML = `<span class="leg">${icon(p.arriving ? 'arrival' : 'departure')}</span><span class="call-name">${p.id}${p.heavy ? '<em class="heavy-tag">H</em>' : ''}</span><span class="place">${p.route}${p.arriving ? '発' : '行'}</span><b class="rwy"></b><span class="state"></span><span class="due"></span>`;
    b.onclick = () => select(p);
    get('flights').append(b);
    return {
      b,
      p,
      r: b.querySelector('.rwy')!,
      s: b.querySelector('.state')!,
      t: b.querySelector('.due')!,
    };
  });
  const nextUp = document.createElement('div');
  nextUp.className = 'next-up';
  get('flights').append(nextUp);
  const controls = (
    [
      'push',
      'clearance',
      'taxi',
      'far',
      'taxiW1',
      'taxiW2',
      'taxiC1',
      'cross',
      'depart',
      'handoff',
      'turnLeft',
      'turnRight',
      'lineup',
      'holdShort',
      'clear',
      'continue',
      'slow',
      'resumeSpeed',
      'orbit',
      'change',
      'park',
      'spotChange',
      'expedite',
      'groundHold',
      'resumeGround',
      'around',
    ] as Order[]
  ).map((o) => {
    const b = document.createElement('button');
    b.dataset.order = o;
    b.className = 'order';
    b.hidden = true;
    const showPreview = (): void => {
      previewOrder = o;
      if (selected) voice.prefetchOrder(selected, o);
      drawMap = true;
      changed = true;
    };
    const clearPreview = (): void => {
      if (previewOrder === o) {
        previewOrder = undefined;
        drawMap = true;
        changed = true;
      }
    };
    b.addEventListener('pointerenter', showPreview);
    b.addEventListener('pointerleave', clearPreview);
    b.addEventListener('focus', showPreview);
    b.addEventListener('blur', clearPreview);
    b.onclick = () => {
      const p = selected;
      if (!p || sheet.open || game.finished || review.active) return;
      if (
        (o === 'around' || game.risk(p, o)) &&
        (staged !== o || performance.now() >= validUntil)
      ) {
        staged = o;
        validUntil = performance.now() + 4600;
        note(
          o === 'around'
            ? '復行すると再着陸は8分後です。もう一度押すと確定します。'
            : game.risk(p, o) + '。もう一度押すと確定します。',
        );
        paint();
        return;
      }
      if (!game.command(p, o)) return;
      previewOrder = undefined;
      review.capture(p, o);
      staged = undefined;
      get('event').hidden = true;
      voice.order(p, o);
      voice.update();
      refresh();
      paint();
    };
    get('actions').append(b);
    return { o, b };
  });
  const silent = document.createElement('div');
  silent.className = 'silent';
  get('actions').append(silent);
  const jump = document.createElement('button');
  jump.className = 'jump';
  let request: Plane | undefined;
  jump.onclick = () => (request ? select(request) : skip());
  get('actions').append(jump);
  function focus(p: Plane | undefined): void {
    if (!p && view === 6) setView(0);
    button('nose-view').hidden = !p || (view !== 0 && view !== 6);
    const k = p
      ? [
          p.id,
          p.phase,
          p.strip,
          p.entry,
          p.spot,
          p.clearedDelivery ? '1' : '0',
          p.climbTurn ?? 0,
        ].join('-')
      : 'none';
    if (k !== cache) {
      cache = k;
      const xpdr =
        p && !p.arriving && p.squawk
          ? `<span class="xpdr-tag${p.clearedDelivery ? ' cleared' : ''}">SQ ${p.squawk}${p.sid ? ' · ' + p.sid.split(' ')[0] : ''}${p.clearedDelivery ? ' ✓' : ''}</span>`
          : '';
      get('focus').innerHTML = p
        ? `<b class="ident ${p.arriving ? 'in' : 'out'}">${icon(p.arriving ? 'arrival' : 'departure')}${p.id}</b>
    <span class="route">${p.arriving ? p.route + ' ' + icon('arrow') + ' ' + airportShort : airportShort + ' ' + icon('arrow') + ' ' + p.route}</span>
    <span class="model">${aircraft[p.type]}${p.heavy ? ' <em class="heavy-tag">HEAVY</em>' : ''}</span>
    <span class="bay">SPOT ${p.spot}</span><span class="strip-id">RWY ${designator(p.strip)}</span>${xpdr}
    <button id="reverse-runway" class="runway-reverse" type="button">反対向きの滑走路へ</button>
    <span id="deadline"></span>
    <div class="realtime"><span id="activity"></span><span id="instruments"></span></div>`
        : `<b>管制待機中</b><span>${day.title}</span>`;
    }
    const msg = p ? hint(p, game) : '次の便が交信するまで時間を進められます。';
    const cue = get('hint');
    cue.hidden = !previewOrder && !options.assist && (!p || !urgent(p, game));
    cue.classList.toggle('urgent', !!p && urgent(p, game));
    statusText(
      'hint',
      p && previewOrder ? actionName(p, previewOrder) + ' の経路を青緑の破線で表示中' : msg,
    );
    const possible = p && !returning(p, game.time) ? game.options(p) : [];
    const reverseButton = document.getElementById('reverse-runway') as HTMLButtonElement | null;
    if (reverseButton) {
      reverseButton.hidden = !p || !possible.includes('reverse');
      reverseButton.textContent = p
        ? designator(reciprocal(p.strip)) + ' 方向に変更'
        : '反対向きの滑走路へ';
      reverseButton.onclick = () => {
        const aircraft = selected;
        if (!aircraft || sheet.open || game.finished || review.active) return;
        if (!game.command(aircraft, 'reverse')) return;
        previewOrder = undefined;
        review.capture(aircraft, 'reverse');
        get('event').hidden = true;
        voice.order(aircraft, 'reverse');
        voice.update();
        refresh();
        paint();
      };
      reverseButton.onpointerenter = () => {
        previewOrder = 'reverse';
        drawMap = true;
        changed = true;
      };
      reverseButton.onpointerleave = () => {
        if (previewOrder === 'reverse') {
          previewOrder = undefined;
          drawMap = true;
          changed = true;
        }
      };
      reverseButton.onfocus = () => {
        previewOrder = 'reverse';
        drawMap = true;
        changed = true;
      };
      reverseButton.onblur = () => {
        if (previewOrder === 'reverse') {
          previewOrder = undefined;
          drawMap = true;
          changed = true;
        }
      };
    }
    const canAct =
      p && possible.some((o) => !game.reason(p, o) && !['around', 'expedite'].includes(o));
    if (p) {
      statusText('deadline', remaining(p, game));
      get('deadline').classList.toggle('urgent', urgent(p, game));
      const a = pose(p, game.time);
      const units = Math.round(a.speed * 1.94384) + ' kt';
      statusText('activity', status(p, game));
      statusText(
        'instruments',
        a.alt > 0.5
          ? Math.round(a.alt * 3.28084).toLocaleString('en-US') + ' ft　' + units
          : taxiRoute(p) + '　' + units,
      );
    }
    let focusOrder = false;
    for (const { o, b } of controls) {
      b.hidden = !p || !possible.includes(o);
      if (b.hidden || !p) continue;
      const reason = game.reason(p, o);
      const main =
        !focusOrder &&
        !reason &&
        ![
          'around',
          'change',
          'slow',
          'resumeSpeed',
          'continue',
          'orbit',
          'clearance',
          'turnLeft',
          'turnRight',
          'spotChange',
          'expedite',
        ].includes(o);
      if (main) focusOrder = true;
      b.disabled = !!reason;
      const risk = o === 'around' || game.risk(p, o);
      const label = (staged === o ? '確定　' : '') + actionName(p, o);
      const v = label + (reason ? '　' + reason : '');
      if (b.dataset.text !== v) {
        b.dataset.text = v;
        b.innerHTML = `<span>${main ? icon('radio') : ''}${label}</span>${reason ? '<small>' + reason + '</small>' : ''}`;
      }
      b.className = 'order' + (risk ? ' caution' : main ? ' send' : '');
      b.title = reason || game.risk(p, o) || label;
    }
    silent.hidden = possible.length > 0;
    const upcoming = game.planes.find((q) => q.release > game.time);
    if (!possible.length) {
      const msg = p
        ? p.phase === 'done'
          ? '離陸完了'
          : returning(p, game.time)
            ? countdown(p, game)
            : status(p, game) + '　' + duration(p.end - game.time)
        : upcoming
          ? '次の便まで ' + duration(upcoming.release - game.time)
          : '全便完了';
      if (silent.textContent !== msg) silent.textContent = msg;
    }
    jump.hidden = !!canAct;
    if (!canAct) {
      request = options.assist && !staged ? nextRequest(game, p) : undefined;
      const target = request?.id ?? 'skip';
      if (jump.dataset.target !== target) {
        jump.dataset.target = target;
        jump.classList.toggle('request', !!request);
        jump.innerHTML = request
          ? request.id + ' を選択 ' + icon('arrow')
          : '次の交信 ' + icon('skip');
      }
    }
  }
  function paint(): void {
    const now = game.time;
    if (day.rain) statusText('conditions', rainReport(now));
    const [wd, ws] = game.currentWind;
    const selTailwind = selected ? game.tailwindKnots(selected.strip) : 0;
    statusText(
      'wind-readout',
      `${wd}° ${ws} kt` + (selTailwind >= 10 ? ` (追い風 ${selTailwind} kt)` : ''),
    );
    get('metar').classList.toggle('tailwind-warn', selTailwind >= 10);
    const activeAlerts = game.finished || review.active ? [] : detectConflicts(game);
    const conflictIds = conflictedCallsigns(activeAlerts);
    const stcaBanner = get('stca-banner');
    stcaBanner.hidden = activeAlerts.length === 0;
    if (activeAlerts[0]) {
      statusText('stca-banner', '⚠ ' + activeAlerts[0].label);
      if (!sheet.open && !over) alertChime.notify(activeAlerts);
    }
    statusText('clock', hhmmss(day.hour, now));
    statusText(
      'left',
      day.endless ? `残機 ${Math.max(0, 3 - game.misses)}` : duration(day.limit - now),
    );
    statusText('points', game.points.toLocaleString('en-US'));
    statusText(
      'completed',
      day.endless
        ? `${game.completed} 便完了 ・ 復行 ${game.misses}/3`
        : game.completed + ' / ' + game.planes.length + ' 便完了',
    );
    elapsed.style.width = (now / day.limit) * 100 + '%';
    for (const { p, b, r, s, t } of flights) {
      b.hidden = p.phase === 'done' || now < p.release;
      if (b.hidden) continue;
      if (r.textContent !== designator(p.strip)) r.textContent = designator(p.strip);
      r.classList.toggle('tailwind', game.tailwindKnots(p.strip) >= 10);
      const state = status(p, game),
        count = countdown(p, game);
      if (s.textContent !== state) s.textContent = state;
      if (t.textContent !== count) t.textContent = count;
      b.classList.toggle('active', p === selected);
      b.classList.toggle('request', waiting(p, game));
      b.classList.toggle('urgent', urgent(p, game));
      b.classList.toggle('stca', conflictIds.has(p.id));
      b.setAttribute('aria-pressed', String(p === selected));
    }
    const next = game.planes.find((p) => p.release > now);
    nextUp.hidden = !next;
    if (next && nextUp.dataset.id !== next.id) {
      nextUp.dataset.id = next.id;
      nextUp.innerHTML = `<span>次の便</span>${icon(next.arriving ? 'arrival' : 'departure')} <b>${next.id}</b> ${next.route} <time>${hhmmss(day.hour, next.release)}</time>`;
    }
    const c = game.activeClosure;
    const inspecting = !!c && now >= c[0] && now < c[1];
    if (view === 5 && !inspecting) setView(0);
    const watch = button('inspect');
    watch.disabled = !inspecting || fallback;
    watch.hidden = !c || now >= c[1];
    watch.title = watch.disabled ? '' : view === 5 ? '機体を追尾' : '点検車を追尾';
    watch.setAttribute('aria-pressed', String(view === 5));
    const nearName = designator(game.near);
    statusText(
      'inspect',
      c && now < c[1]
        ? now < c[0]
          ? nearName + ' 点検まで ' + duration(c[0] - now)
          : (view === 5 ? '機体に戻る　' : nearName + ' 点検中　') + duration(c[1] - now)
        : '',
    );
    stripUpdate();
    focus(selected);
    review.paint();
    drawMap = true;
    lastUi = now;
  }
  function refresh(): void {
    voice.update();
    while (game.events.length) note(game.events.shift()!);
    // Keep the climb-out in frame until the gear is stowed. A time-critical
    // flight or an explicit selection always takes priority over this short hold.
    const climbing =
      view !== 3 &&
      view !== 4 &&
      selected?.phase === 'done' &&
      !selected.arriving &&
      game.time - selected.end < 12 &&
      !game.visible.some((p) => urgent(p, game));
    if (!selected || (selected.phase === 'done' && !climbing)) {
      selected = priority(game);
      voice.focus(selected?.id);
      staged = undefined;
      field?.reset();
    }
    if (game.finished && !game.impact && !over && !review.active) finish();
  }
  function skip(): void {
    if (over || sheet.open || !loaded) return;
    if (review.active) {
      review.jump();
      return;
    }
    if (game.finished) return;
    const critical = game.visible.filter(
      (p) => urgent(p, game) && p.eta - game.time <= (p.arriving ? 20.01 : 10.01),
    );
    if (critical[0]) {
      select(critical[0]);
      note(critical[0].id + ' の期限が近いため早送りを止めました。');
      speed = 1;
      statusText('speed', '×1');
      return;
    }
    staged = undefined;
    voice.stop();
    const t = game.nextEvent();
    game.advanceTo(t);
    review.checkpoint(true);
    refresh();
    const first = priority(game);
    if (
      first &&
      waiting(first, game) &&
      (!selected || !waiting(selected, game) || urgent(first, game))
    )
      select(first);
    paint();
    changed = true;
    last = performance.now();
  }
  button('skip').onclick = skip;
  button('speed').onclick = () => {
    speed = speeds[(speeds.indexOf(speed) + 1) % speeds.length]!;
    statusText('speed', '×' + speed);
  };

  function setView(i: number): void {
    view = i;
    const map = i === 3 || i === 4;
    get('map').hidden = i === 4;
    get('radar').hidden = i !== 4;
    if (i === 4) approach ??= radar(get('radar') as HTMLCanvasElement, game, select, repaint);
    desk.classList.toggle('map-open', map);
    fields.forEach((b) => {
      const k = Number(b.dataset.view);
      b.disabled = fallback && (k < 3 || k === 7);
      b.setAttribute('aria-pressed', String(k === i || (k === 0 && i === 6)));
    });
    const ahead = button('nose-view');
    ahead.hidden = !selected || (i !== 0 && i !== 6);
    ahead.setAttribute('aria-pressed', String(i === 6));
    ahead.title = i === 6 ? '機体を追尾（1）' : '機首から前を見る（6）';
    field?.reset();
    changed = true;
    drawMap = true;
  }
  button('nose-view').onclick = () => {
    if (selected && !fallback) setView(view === 6 ? 0 : 6);
  };
  fields.forEach((b) => {
    b.onclick = () => setView(Number(b.dataset.view));
  });
  button('inspect').onclick = () => {
    setView(view === 5 ? 0 : 5);
    paint();
  };
  button('inset').onclick = () => setView(3);
  function zoom(f: number): void {
    if (view === 4) approach?.changeZoom(f);
    else if (view === 3) {
      layout?.changeZoom(f);
      drawMap = true;
    } else field?.zoom(f);
  }
  button('plus').onclick = () => zoom(1.35);
  button('minus').onclick = () => zoom(1 / 1.35);
  button('reset').onclick = () => {
    if (view === 3 || view === 4) zoom(1 / 6);
    else field?.reset();
  };
  function open(html: string): void {
    staged = undefined;
    voice.stop();
    if (reopenLog) {
      get('history').closest('.comms')!.append(log);
      reopenLog = false;
    }
    content.innerHTML = html;
    close.hidden = over;
    if (!sheet.open) sheet.showModal();
  }
  function resume(): void {
    if (over) return;
    if (reopenLog) {
      get('history').closest('.comms')!.append(log);
      reopenLog = false;
    }
    sheet.close();
    last = performance.now();
    changed = true;
  }
  function menu(): void {
    history.replaceState(history.state, '', customDay ? location.pathname : dayUrl(stage));
    location.reload();
  }
  function again(i: number): void {
    history.replaceState(history.state, '', dayUrl(i, i === stage ? '#restart' : ''));
    location.reload();
  }
  function pause(): void {
    if (game.impact && !review.active) return;
    if (over) return;
    if (sheet.open) {
      resume();
      return;
    }
    if (review.active) {
      review.toggle();
      return;
    }
    review.checkpoint(true);
    open(`<span class="modal-kicker">SCENARIO ${pad(stage + 1)} / ${day.title}</span>
   <h2>一時停止</h2><p>${day.brief}</p>
   <p>${game.accident ? game.accident + '。指示を見直して最初から再挑戦できます。' : ''}${game.completed} / ${game.planes.length} 便完了 ・ 復行 ${game.misses} ・ 遅延 ${game.delays}</p>
   ${mixer(options)}
   <div class="modal-buttons">
   <button class="primary" id="resume">${icon('play')} 管制を再開</button>
   ${day.endless && game.completed > 0 ? '<button id="bank-endless">勤務を終了して記録</button>' : ''}
   ${review.available ? '<button id="review">リプレイ</button>' : ''}
   <button id="how">${icon('help')} 遊び方</button>
   <button id="restart">${icon('repeat')} 最初から</button>
   <button id="switch-airport">${nextAirportLabel}へ切替</button>
   <button id="home">${icon('list')} シナリオ選択</button>
   </div>`);
    bindMixer(sheet, options, button('audio'), updateSound);
    button('resume').onclick = resume;
    if (day.endless && game.completed > 0) {
      button('bank-endless').onclick = () => {
        game.endEndless();
        sheet.close();
        finish();
      };
    }
    if (review.available) button('review').onclick = watch;
    button('how').onclick = help;
    button('switch-airport').onclick = () => {
      if (!loaded) return;
      if (signal.aborted) return;
      life.abort();
      resize.disconnect();
      sound.close();
      alertChime.close();
      voice.stop();
      field?.dispose();
      sheet.close();
      selectAirport(nextAirport);
      boot(root);
    };
    button('restart').onclick = () => again(stage);
    button('home').onclick = menu;
  }
  function help(): void {
    open(
      guide() +
        `<p>機体視点ではドラッグで周囲を見渡せます。地図では拡大してドラッグで移動、便名の選択で指示対象を変更できます。端末の負荷により描画を調整します。</p>`,
    );
  }
  button('pause').onclick = pause;
  button('help').onclick = help;
  close.onclick = resume;
  sheet.oncancel = (e) => {
    e.preventDefault();
    resume();
  };
  sheet.onclick = (e) => {
    if (
      e.target === sheet &&
      !(
        e.clientX >= sheet.getBoundingClientRect().left &&
        e.clientX <= sheet.getBoundingClientRect().right &&
        e.clientY >= sheet.getBoundingClientRect().top &&
        e.clientY <= sheet.getBoundingClientRect().bottom
      )
    )
      resume();
  };
  function flightPlan(completed: boolean): string {
    const rows = game.planes.map((p) => {
      const id = `<span class="${p.arriving ? 'in' : 'out'}">${icon(p.arriving ? 'arrival' : 'departure')}${p.id}</span>`;
      const route = `<span>${p.route}<small>${p.type} ・ ${designator(p.strip)}</small></span>`;
      if (!completed)
        return `<div>${id}${route}<span>${hhmmss(day.hour, p.arriving ? p.eta : p.release)}<small>${p.arriving ? '接地予定' : '出発準備'}</small></span></div>`;
      const gain = p.award ? '+' + p.award + ' pt' : '未完了';
      const why =
        p.delayReason ?? (p.award ? '定刻 ・ 地上待ち ' + duration(p.groundWait) : status(p, game));
      const cue = reviewPoint(p, game.time);
      const desc = p.id + ' の' + cue.label + 'を再生';
      return `<div class="review-row"><button data-flight-review="${p.id}" title="${desc}（${hhmmss(day.hour, cue.at)}）" aria-label="${desc} ${gain} ${why}">
        ${id}${route}<span class="credit ${p.delay || !p.award ? 'delayed' : ''}">${gain}<small>${why}</small></span>${icon('play')}
      </button></div>`;
    });
    return `<div class="plan">${rows.join('')}</div>`;
  }
  button('plan').onclick = () => open(`<h2>運航ダイヤ</h2><p>${day.brief}</p>${flightPlan(false)}`);
  button('history').onclick = () => {
    open('<h2>交信記録</h2><p>交信を選ぶと音声を再生します。</p>');
    content.append(log);
    reopenLog = true;
  };
  function finish(): void {
    over = true;
    impactNotice.hidden = true;
    review.checkpoint(true);
    const isEndless = Boolean(day.endless);
    const isStandard = !customDay;
    const record = isStandard ? best(stage) : { stars: 0, points: 0 };
    const endlessHigh = isEndless ? saveEndlessBest(game.completed, game.points) : false;
    const high = isEndless
      ? endlessHigh
      : isStandard &&
        (record.stars < game.stars || (record.stars === game.stars && game.points > record.points));
    if (isStandard && high && game.stars) {
      save('record.' + stage, { stars: game.stars, points: game.points });
    }
    const newAchievements = recordShiftCareer(game, day, airport, isEndless);
    const breakdown = computeScoreBreakdown(game);
    const success = isEndless ? !game.accident && game.completed > 0 : game.stars > 0;
    const unlocked = isStandard && success && stage + 1 < days.length;
    const heading = game.accident
      ? '事故発生　勤務終了'
      : isEndless
        ? game.misses >= 3
          ? `サバイバル終了（${game.completed} 便達成）`
          : `サバイバル完走（${game.completed} 便達成）`
        : success
          ? '全便の管制を完了'
          : '勤務時間終了';
    open(`<span class="modal-kicker">${customDay ? day.title : pad(stage + 1) + ' ' + day.title}</span><h2>${heading}</h2>
   <div class="outcome"><b>${game.points.toLocaleString('en-US')} pt</b>
   ${[0, 1, 2].map((i) => '<span class="' + (i < game.stars ? 'won' : '') + '">' + icon('star') + '</span>').join('')} ${high && success ? 'BEST' : ''}</div>
   <p>${game.accident ? game.accident + '。指示を見直して最初から再挑戦できます。' : ''}${isEndless ? `${game.completed} 便完了` : `${game.completed} / ${game.planes.length} 便完了`} ・ 復行 ${game.misses} ・ 遅延 ${game.delays}</p>
   ${renderScoreBreakdownHtml(breakdown, newAchievements)}
   <div class="modal-buttons"><button class="primary" id="again">${unlocked ? '次のシナリオへ' : 'もう一度挑戦'} ${icon('arrow')}</button>
   <button id="review">リプレイ</button><button id="home">シナリオ選択</button></div>
   <div class="review-tip">便を選ぶと、離着陸や遅延・復行の直前から再生します。</div>
   ${flightPlan(true)}`);
    for (const b of content.querySelectorAll<HTMLButtonElement>('[data-flight-review]')) {
      const p = game.planes.find((q) => q.id === b.dataset.flightReview);
      if (p) b.onclick = () => openReplay(p);
    }
    button('review').onclick = watch;
    button('again').onclick = () => again(unlocked ? stage + 1 : stage);
    button('home').onclick = menu;
  }
  document.addEventListener(
    'keydown',
    (e) => {
      if (e.ctrlKey || e.altKey || e.metaKey || e.repeat || over) return;
      if (e.code === 'Space') {
        e.preventDefault();
        pause();
        return;
      }
      if (sheet.open) return;
      if (e.key === 'Escape') {
        if (review.active) {
          review.close();
          return;
        }
        if (staged) {
          staged = undefined;
          get('event').hidden = true;
          paint();
        } else pause();
      }
      if (e.code === 'KeyN') skip();
      if (!review.active) {
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
          const activeFlights = flights.filter(({ b }) => !b.hidden).map(({ p }) => p);
          if (activeFlights.length > 0) {
            e.preventDefault();
            const idx = selected ? activeFlights.indexOf(selected) : -1;
            const step = e.key === 'ArrowDown' ? 1 : -1;
            const nextIdx =
              idx < 0 ? 0 : (idx + step + activeFlights.length) % activeFlights.length;
            select(activeFlights[nextIdx]!);
          }
          return;
        }
        const triggerOrder = (candidates: readonly Order[], primaryFallback = false): void => {
          for (const candidate of candidates) {
            const ctrl = controls.find(
              (item) => item.o === candidate && !item.b.hidden && !item.b.disabled,
            );
            if (ctrl) {
              ctrl.b.click();
              return;
            }
          }
          if (primaryFallback) {
            const sendBtn = controls.find(
              (item) => item.b.classList.contains('send') && !item.b.hidden && !item.b.disabled,
            );
            sendBtn?.b.click();
          }
        };
        if (e.code === 'KeyC') {
          triggerOrder(['clear', 'depart', 'handoff', 'push', 'taxi', 'cross', 'park'], true);
        } else if (e.code === 'KeyD') {
          triggerOrder(['handoff', 'clearance']);
        } else if (e.code === 'KeyE') {
          triggerOrder(['expedite', 'spotChange']);
        } else if (e.code === 'KeyH') {
          triggerOrder(['groundHold', 'resumeGround', 'holdShort', 'lineup']);
        } else if (e.code === 'KeyS') {
          triggerOrder(['slow', 'resumeSpeed']);
        } else if (e.code === 'KeyO') {
          triggerOrder(['orbit']);
        } else if (e.code === 'KeyG') {
          triggerOrder(['around']);
        }
      }
      if ((kix || fuk) && e.key === '7' && !fallback) setView(7);
      if (e.key === '6' && selected && !fallback) setView(6);
      if (e.key >= '1' && e.key <= '5' && e.key.length === 1 && (!fallback || e.key >= '4'))
        setView(Number(e.key) - 1);
    },
    { signal },
  );
  document.addEventListener(
    'visibilitychange',
    () => {
      if (document.hidden) sound.render(undefined, true, false, speed);
      if (document.hidden && review.active) review.stop();
      else if (document.hidden && !sheet.open && loaded && !over) pause();
      last = performance.now();
    },
    { signal },
  );
  window.addEventListener(
    'pagehide',
    () => {
      if (loaded && !over) review.checkpoint(true);
      sound.close();
      alertChime.close();
      voice.stop();
    },
    { signal },
  );
  const ready = (ok: boolean): void => {
    if (!loaded) review.restore();
    loaded = true;
    fallback = !ok;
    setView(fallback && view !== 4 ? 3 : view);
    get('loading').hidden = true;
    if (fallback) note('3D表示を使用できないため、地図で管制を開始します。');
    voice.update();
    paint();
    last = performance.now();
  };
  const retry = (): void => {
    get('loading').innerHTML = '<button>空港データを再読み込み</button>';
    get('loading').querySelector('button')!.onclick = () => location.reload();
  };
  function animate(t: number): void {
    if (signal.aborted) return;
    const dt = Math.max(0, (t - last) / 1000);
    last = t;
    if (loaded && !sheet.open && !over) {
      if (staged && t >= validUntil) {
        staged = undefined;
        changed = true;
      }
      let elapsed = dt * speed;
      let slowedFor: Plane | undefined;
      // Give the player time to act even if one high-speed frame crosses the warning.
      if (speed > 1 && options.assist && !review.active) {
        const atRisk = game.planes
          .filter((q) => q.phase === 'inbound' && q.eta - 45 <= game.time + elapsed)
          .sort((a, b) => a.eta - b.eta)[0];
        if (atRisk) {
          speed = 1;
          statusText('speed', '×1');
          elapsed = Math.max(0, atRisk.eta - 45 - game.time);
          slowedFor = atRisk;
          changed = true;
        }
      }
      if (review.active) review.advance(elapsed);
      else {
        game.advance(elapsed);
        review.checkpoint();
      }
      refresh();
      if (slowedFor) note(slowedFor.id + ' 着陸未許可です。等速に戻しました。');
      if (game.time - lastUi >= 0.18 || over || changed) paint();
      const previewPath = selected
        ? previewOrder ||
          [
            'ready',
            'taxi',
            'taxiQueue',
            'taxiC1',
            'crossWait',
            'crossOut',
            'bravo',
            'hold',
            'lineup',
            'lined',
          ].includes(selected.phase)
          ? routeGuide(selected, previewOrder, game.alternateSpot(selected))
          : undefined
        : undefined;
      const impact = game.impact;
      if (impact !== shownImpact) {
        shownImpact = impact;
        impactStartedAt = t;
        impactNotice.hidden = !impact;
        if (impact) {
          statusText('event', '');
          get('event').hidden = true;
          impactNotice.querySelector('b')!.textContent =
            impact.kind === 'ground' ? '誘導路接触' : '空中衝突';
          impactNotice.querySelector('span')!.textContent = `${impact.first} / ${impact.second}`;
          if (!review.active) {
            voice.stop();
            sound.impact(impact.kind);
            if (field && !fallback) setView(0);
          }
        }
      }
      const impactAge = impact ? Math.max(0, (t - impactStartedAt) / 1000) : undefined;
      if (impact && !review.active && t - impactStartedAt >= impactPresentationMs) finish();
      if (!over && view !== 3 && view !== 4)
        field?.draw(
          view === 7 ? 0 : view,
          view === 7 ? undefined : selected,
          dt,
          changed,
          previewPath,
          impactAge,
        );
      changed = false;
      if (t >= until) get('event').hidden = true;
    }
    const listener = view === 3 || view === 4 ? undefined : field?.listener();
    sound.render(
      listener,
      !loaded || sheet.open || over || !!game.impact || document.hidden || review.paused,
      voice.speaking(),
      speed,
    );
    if (drawMap && layout && !sheet.open) {
      if (view === 4) approach?.paint(selected);
      else layout.paint(selected, view !== 3, previewOrder);
      drawMap = false;
    }
    requestAnimationFrame(animate);
  }
  const resize = new ResizeObserver(() => {
    changed = true;
    drawMap = true;
  });
  resize.observe(desk);
  setView(0);
  paint();
  requestAnimationFrame(animate);
  const data = (
    kix
      ? import('./kix').then((m) => m.loadLayout())
      : fuk
        ? import('./fuk').then((m) => m.loadFukuokaLayout())
        : fetch(airportAsset(activeAirport, 'airport.json')).then(async (r) => {
            if (!r.ok) throw new Error('Airport geometry ' + r.status);
            return (await r.json()) as Airport;
          })
  ).then((d) => {
    layout = chart(get('map') as HTMLCanvasElement, d, game, select, repaint);
    drawMap = true;
    return d;
  });
  void data.then(async (d) => {
    try {
      const { fieldView } = await import('./field');
      field = await fieldView(get('world'), d, game, options.quality, select, () => ready(false));
      ready(true);
    } catch (e) {
      console.warn('3D', e);
      ready(false);
    }
  }, retry);
}
