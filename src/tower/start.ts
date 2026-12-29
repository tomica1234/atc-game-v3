import { selectAirport, airport, kix, fuk, type AirportCode } from '../content/airports/kansai';
import { rushDays } from '../content/airports/rjoo';
import type * as TowerDesk from './desk';
import { gsap } from 'gsap';
import '@fontsource-variable/geist';
import './start.css';
import { days } from './operations';
import { loadRecording, type Recording } from './recording';
import { createScenarioSeed, makeRandomDay } from './random-scenario';
import { currentRank, renderCareerModalHtml } from './achievements';
import {
  bestEndless,
  customConfigToSearch,
  DEFAULT_CUSTOM_CONFIG,
  makeCustomDay,
  makeEndlessDay,
  parseCustomConfigFromSearch,
  renderCustomBuilderHtml,
  type CustomFlightConfig,
} from './custom-endless';
import {
  brand,
  mixer,
  bindMixer,
  icon,
  hhmmss,
  pad,
  audioButton,
  bindFullScreen,
  best,
  preferences,
  save,
  type Options,
} from './interface';
import photos from './photos.json';

export function guide(): string {
  return `<h2>管制の進め方</h2>
 <p>勤務時間はシナリオごとに異なります。右の運航便から機体を選び、下のボタンで指示します。全便を定刻に、復行なしで終えると星3つです。</p>
 <h3>${icon('departure')} 出発便（DELIVERY → GROUND → TOWER → DEPARTURE）</h3>
 <p>デリバリー承認（SID・SQUAWK付与で＋15pt） → プッシュバック → 地上走行 → 離陸許可 → 離陸上昇中にデパーチャー移管（＋25pt、必要に応じて左右旋回クライム）。急ぐときはそのままプッシュバックから始めることもできます。</p>
 <h3>${icon('arrival')} 到着便</h3>
 <p>8 NMの進入報告から着陸許可を出せます。「進入継続」だけでは着陸できず、接地15秒前に復行します。滑走中や横断中は「早期離脱・迅速横断」で急がせたり、離脱後に空きスポットへ変更したりできます。${kix ? '06Lから離脱したら連絡誘導路J4経由でスポットへ誘導します。' : fuk ? '34Lに着陸した国内線便は中央C2/C8での34R横断か外周誘導路での迂回を選べます。' : '32Lからの到着機には、32Rを横断させてから駐機場への指示を出します。'}</p>
 <h3>${icon('clock')} 時間と得点</h3>
 <p>出発準備から9分以内に離陸許可を出すと定刻扱いです。定刻の連続運航と短い地上待ちで加点されます。手が空いたら「次の交信」で時間を進められます。ヒントがオンのときは、着陸未許可の便が接地45秒前になると等速に戻ります。</p>
 <h3>機体の視点</h3>
 <p>機体をドラッグすると周囲を見渡せます。左下の「前方」を押すと機首から進路を見られます。もう一度押すと追尾に戻ります。</p>
 <h3>地図とレーダー</h3>
 <p>地上走行や滑走路の指示ボタンにカーソルを重ねると、候補経路を青緑の線で確認できます。地図では誘導経路を、北が上のレーダーでは飛行中の便を確認できます。レーダーの距離環は2海里ごと、点は5秒ごとの航跡、破線は60秒先までの予測です。便名を押すと指示対象が切り替わります。点検中は滑走路欄の残り時間を押すと点検車を追えます。</p>
 <h3>中断とリプレイ</h3>
 <p>この端末のブラウザにシナリオごとの直近のプレイを自動保存します。途中で閉じたら「続きから」で再開できます。一時停止中や終了後にリプレイを開くと、時刻を選んで見直したり、そこから指示をやり直したりできます。</p>
 <h3>ショートカット</h3>
 <div class="keys"><kbd>Space</kbd>一時停止・再開<kbd>↑ / ↓</kbd>運航便を選択<kbd>C</kbd>主要な許可を送信<kbd>D</kbd>デリバリー承認・DEP移管<kbd>E</kbd>早期離脱督促・スポット変更<kbd>H</kbd>待機・走行再開<kbd>S</kbd>減速・通常速度<kbd>O</kbd>右360°旋回待機<kbd>G</kbd>復行指示（2回）<kbd>1 – 6</kbd>視点変更<kbd>N</kbd>次の交信</div>`;
}
function sources(): string {
  if (fuk)
    return `<h2>福岡空港</h2><p>地図 © <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a> ／ 国土地理院・地理院タイル（加工） <a href="./fuk/SOURCES.md">データと出典</a></p><p>平行滑走路（16L/34R・16R/34L）・国内線/国際線ターミナル・誘導路・管制手順はゲーム用に簡略化しています。実際の運航には使用できません。</p><p><a href="./aircraft-preview/AIRCRAFT-CREDITS.md">機体モデル</a> ／ <a href="./environment/CREDITS.txt">環境素材</a></p>`;
  if (kix)
    return `<h2>関西国際空港</h2><p>地図 © <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a> ／ 国土地理院・地理院タイル（加工） <a href="./kix/SOURCES.md">データと出典</a></p><p>空港島・施設・誘導路・管制手順・機種はゲーム用に簡略化しています。実際の運航には使用できません。</p><p>朝の7便は<a href="https://www.kansai-airport.or.jp/en/search/flight">関空公式発着表</a>から抜粋。他のダイヤは架空です。</p><p><a href="./aircraft-preview/AIRCRAFT-CREDITS.md">機体モデル</a> ／ <a href="./environment/CREDITS.txt">環境素材</a></p>`;

  return `<h2>データと出典</h2>
 <p>伊丹空港の地形と施設を参考にしたゲームです。便名・運航ダイヤは架空です。経路、分離、管制手順はゲーム用に簡略化しています。実際の運航には使用できません。</p>
 <h3>空港・地図</h3>
 <p><a href="https://www.pref.osaka.lg.jp/o020060/kutai/kuusen/osakakokusai_gaiyou.html">大阪府・空港概要</a> ／ <a href="https://www.osaka-airport.co.jp/">大阪国際空港</a><br>
 <a href="https://www.openstreetmap.org/copyright">© OpenStreetMap contributors</a> · <a href="https://opendatacommons.org/licenses/odbl/1-0/">ODbL 1.0</a><br>
 <a href="https://download.geofabrik.de/asia/japan/kansai/">Geofabrik 関西</a> のデータを抜粋・変換。
 <a href="./itm/airport.json">空港データ</a> ／ <a href="./itm/city.json">周辺データ</a> ／ <a href="./itm/radar.json">海岸線・河川・駅</a></p>
 <p>出典 <a href="https://maps.gsi.go.jp/development/ichiran.html#seamlessphoto">国土地理院・地理院タイル（全国最新写真）</a>を加工して作成。<br>
 標高 <a href="https://registry.opendata.aws/terrain-tiles/">Mapzen Terrain Tiles</a>（USGS ほか）<br>
 建物 <a href="https://www.mlit.go.jp/plateau/open-data/">国土交通省 Project PLATEAU</a>（© 豊中市・池田市・大阪市、<a href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a>）の3D都市モデルを加工。建物の外装や空港施設の一部は独自に作成しています。</p>
 <h3>シナリオ写真</h3>
 <p>Wikimedia Commons 経由。画面の大きさに合わせて表示範囲を調整しています。</p>
 <ol>${photos.map((p) => `<li><a href="${p.source}">${p.author}</a> · <a href="${p.url}">${p.license}</a></li>`).join('')}</ol>
 <p>機体音・環境音は <a href="https://freesound.org/people/SoundsLikeYukon/sounds/732866/">SoundsLikeYukon</a>、<a href="https://freesound.org/people/UnderlinedDesigns/sounds/195051/">UnderlinedDesigns</a>、<a href="https://freesound.org/people/courter/sounds/447826/">courter</a>、<a href="https://freesound.org/people/papedo/sounds/478218/">papedo</a> の録音（Freesound / CC0）を加工しました。</p>
 <p>爆発音は <a href="https://commons.wikimedia.org/wiki/File:Explosion-LS100155.ogg">Fg2 の録音（Wikimedia Commons / パブリックドメイン）</a>を使用しています。</p>
 <p>ゲーム内の機体は機体ビューアと同じ <a href="./aircraft-preview/AIRCRAFT-CREDITS.md">Flightradar24 / FlightGear由来のモデル（GPL-2.0）</a>を使用しています。</p>
 <p>燃料緊急事態の宣言用語は国土交通省航空局の<a href="https://safetyp.cab.mlit.go.jp/wp-content/uploads/2025/04/%E7%89%B9%E5%AE%9A%E6%93%8D%E7%B8%A6%E6%8A%80%E8%83%BD%E5%AF%A9%E6%9F%BB%E5%8F%A3%E8%BF%B0%E3%82%AC%E3%82%A4%E3%83%80%E3%83%B3%E3%82%B9%EF%BC%88R7.3.28%E6%94%B9%E6%AD%A3%E3%80%81R7.4.1%E9%81%A9%E7%94%A8%EF%BC%89.pdf#page=15">特定操縦技能審査口述ガイダンス</a>を参考にしています。</p>
 <p>無線音声は <a href="https://huggingface.co/KittenML/kitten-tts-nano-0.8-int8">KittenTTS Nano（Apache 2.0）</a>によるブラウザ内リアルタイム合成（WebGPU）とVHF航空無線フィルタを使用しています。</p>
 <p>空・路面素材 <a href="./environment/CREDITS.txt">Poly Haven / CC0</a><br>書体 <a href="./itm/OFL-Geist.txt">Geist Sans / SIL OFL 1.1</a></p>
 <p><a href="./itm/SOURCES.md">各素材の出典と加工内容</a></p>`;
}
function settings(options: Options): string {
  return `<h2>表示・音声設定</h2>
 <label class="pref">3D画質<select id="quality"><option value="auto">自動</option><option value="fine">高画質</option><option value="lite">軽量</option></select></label>
 ${mixer(options)}
 <label class="pref">指示のヒント<input type="checkbox" id="assist" ${options.assist ? 'checked' : ''}></label>
 <p>無線はオンデバイスの軽量 Neural TTS（TinyTTS / WebGPU）でその場で英語音声を合成し、VHF無線フィルタをかけて再生します（非対応環境では端末の読み上げに自動切替）。</p><p>設定とベスト記録はこのブラウザに保存されます。</p>`;
}

const lastStage = new Map<AirportCode, number>();
export function boot(root: HTMLElement): void {
  document.title =
    'SKYPORT | ' +
    (kix ? '関西国際空港（関空）' : fuk ? '福岡空港（博多）' : '大阪国際空港（伊丹）') +
    '管制シミュレーター';
  const life = new AbortController();
  const options = preferences();
  const search = new URLSearchParams(location.search);
  const seedValue = search.get('seed');
  const parsedSeed = seedValue !== null && /^\d+$/.test(seedValue) ? Number(seedValue) : NaN;
  const validSeed = Number.isSafeInteger(parsedSeed) && parsedSeed <= 0xffffffff;
  let randomStage = days.findIndex((day) => day.randomSeed !== undefined);
  const randomSeed = validSeed
    ? parsedSeed
    : randomStage >= 0
      ? days[randomStage]!.randomSeed!
      : createScenarioSeed();
  if (randomStage >= 0) days[randomStage] = makeRandomDay(randomSeed);
  else {
    randomStage = days.length;
    days.push(makeRandomDay(randomSeed), ...(kix || fuk ? [] : rushDays));
  }
  const scenarioUrl = (index: number): string => {
    const query = new URLSearchParams({ day: String(index) });
    if (index === randomStage) query.set('seed', String(days[index]!.randomSeed));
    return location.pathname + '?' + query.toString();
  };
  let stage = Math.max(
    0,
    Math.min(
      days.length - 1,
      Number.parseInt(search.get('day') ?? String(lastStage.get(airport) ?? 0), 10) || 0,
    ),
  );
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const photoIndex = (i: number): number => (i % (kix || fuk ? 3 : photos.length)) + 1;
  const total = days.reduce((sum, _, i) => sum + best(i).stars, 0);
  const rank = currentRank();
  const endlessRec = bestEndless();
  const photoPath = kix ? './kix/kix-' : fuk ? './fuk/fuk-' : './itm/itm-';
  const photosHtml = days
    .map(
      (_, i) =>
        `<img alt="" class="backdrop shot-${i}" ${i === stage ? 'fetchpriority="high" src="' + photoPath + photoIndex(i) + '.jpg"' : ''}>`,
    )
    .join('');
  root.innerHTML = `<main class="home">
  <div class="photowall" aria-hidden="true">${photosHtml}</div>
  <header>${brand}<div class="home-tools">
    <button id="career" class="guide career" title="管制官ランクと実績">${icon('star')}<span>${rank.title}</span></button>
    <button id="guide" class="guide">${icon('help')}<span>遊び方</span></button>
    <button id="volume-toggle" class="tool"></button>
    <button id="setup" class="tool" aria-label="設定" title="設定">${icon('settings')}</button>
    <button id="fullscreen" class="tool"></button>
  </div></header>
  <section class="hero">
    <div class="airport-code"><div class="airport-tabs" role="group" aria-label="空港選択"><button data-airport="ITM" aria-pressed="${airport === 'ITM'}">伊丹 ITM</button><button data-airport="KIX" aria-pressed="${airport === 'KIX'}">関空 KIX</button><button data-airport="FUK" aria-pressed="${airport === 'FUK'}">福岡 FUK</button></div><span>${kix ? 'RJBB' : fuk ? 'RJFF' : 'RJOO'}</span></div>
    <h1>${kix ? '関西国際空港' : fuk ? '福岡空港' : '大阪国際空港'}</h1>
    <div class="english">${kix ? 'KANSAI INTERNATIONAL AIRPORT <span> / </span> OSAKA' : fuk ? 'FUKUOKA AIRPORT <span> / </span> HAKATA' : 'OSAKA INTERNATIONAL AIRPORT <span> / </span> ITAMI'}</div>
    <div class="briefing" aria-live="polite"><h2 id="mission"></h2><p id="brief"></p></div>
    <div class="start-actions"><button class="primary" id="start">${icon('play')} 管制を開始 ${icon('arrow')}</button>
    <button id="continue" hidden></button><button id="reroll" hidden>🎲 別の組み合わせ</button>
    <button id="endless-mode" class="mode-btn" title="時間制限なし・3回ミスで終了のサバイバル">∞ エンドレス${endlessRec.flights ? ` <small>BEST ${endlessRec.flights}便</small>` : ''}</button>
    <button id="custom-mode" class="mode-btn" title="便数・天候・緊急イベントを自由に設定">⚙ カスタム便</button></div>
  </section>
  <section class="schedule">
   <div class="roster"><h2>シナリオ選択</h2><div class="rail"></div><span class="total">${icon('star')} ${total} <span>/ ${days.length * 3}</span></span>
    <button aria-label="前のシナリオ" class="step" id="prev">${icon('left')}</button>
    <button aria-label="次のシナリオ" class="step" id="next">${icon('right')}</button>
   </div>
   <nav aria-label="シナリオ選択">${days
     .map((d, i) => {
       const record = best(i);
       const difficulty = d.difficulty ?? [1, 2, 2, 3, 3, 4][i] ?? 4;
       return `<button class="mission ${d.randomSeed !== undefined ? 'random' : ''}" aria-pressed="${i === stage}">
       <img src="${photoPath}${photoIndex(i)}-sm.jpg" alt="">
       <span class="number">${pad(i + 1)}</span><span class="difficulty" aria-label="難易度 ${difficulty} / 4">${Array.from({ length: 4 }, (_, k) => `<i class="${k < difficulty ? 'lit' : ''}"></i>`).join('')}</span>
       <b>${d.randomSeed !== undefined ? '🎲 ' : ''}${d.title}</b>
       <span class="when">${icon(d.hour >= 17 ? 'sunset' : d.rain ? 'rain' : 'sun')}${hhmmss(d.hour).slice(0, 5)} <em></em> ${d.out.length + d.incoming.length} 便</span>
       ${record.stars ? `<span class="medals">${icon('star').repeat(record.stars)}</span>` : ''}
     </button>`;
     })
     .join('')}</nav>
   <footer><button id="sources">${icon('info')} データと出典</button><span>航空管制シミュレーター</span></footer>
  </section>
  <dialog class="sheet"><button class="tool close" aria-label="閉じる">${icon('close')}</button><section></section></dialog>
 </main>`;
  const btn = (id: string): HTMLButtonElement => root.querySelector('#' + id)!;
  const audio = btn('volume-toggle');
  audioButton(audio, options);
  bindFullScreen(btn('fullscreen'), life.signal);
  const cards = Array.from(root.querySelectorAll<HTMLButtonElement>('.mission'));
  const images = Array.from(root.querySelectorAll<HTMLImageElement>('.backdrop'));
  const sheet = root.querySelector('dialog')!;
  sheet.querySelector('button')!.onclick = () => sheet.close();
  sheet.onclick = (e) => {
    if (e.target === sheet) {
      const b = sheet.getBoundingClientRect();
      if (e.clientX < b.left || e.clientX > b.right || e.clientY < b.top || e.clientY > b.bottom)
        sheet.close();
    }
  };
  function show(html: string): void {
    const body = sheet.querySelector('section')!;
    body.innerHTML = html;
    body.querySelectorAll('a').forEach((a) => {
      a.target = '_blank';
      a.rel = 'noopener';
    });
    sheet.showModal();
    sheet.scrollTop = 0;
  }
  btn('career').onclick = () => show(renderCareerModalHtml());
  btn('guide').onclick = () => show(guide());
  btn('sources').onclick = () => show(sources());
  btn('setup').onclick = () => {
    show(settings(options));
    const quality = sheet.querySelector<HTMLSelectElement>('#quality')!,
      assist = sheet.querySelector<HTMLInputElement>('#assist')!;
    quality.value = options.quality;
    bindMixer(sheet, options, audio);
    quality.onchange = () => {
      options.quality = quality.value as Options['quality'];
      save('settings', options);
    };
    assist.onchange = () => {
      options.assist = assist.checked;
      save('settings', options);
    };
  };
  let previous: Recording | undefined;
  function choose(i: number, initial = false): void {
    stage = (i + cards.length) % cards.length;
    lastStage.set(airport, stage);
    const d = days[stage]!,
      active = images[stage]!;
    const record = best(stage);
    previous = loadRecording(stage);
    const extra = btn('continue');
    extra.hidden = !previous;
    btn('reroll').hidden = stage !== randomStage;
    if (previous)
      extra.innerHTML =
        icon(previous.finished ? 'repeat' : 'clock') +
        (previous.finished
          ? '前回を再生'
          : '続きから <small>' + hhmmss(d.hour, previous.until) + '</small>');
    cards.forEach((b, n) => {
      b.setAttribute('aria-pressed', String(n === stage));
      b.disabled = n === stage;
    });
    if (!initial || stage)
      cards[stage]!.scrollIntoView({
        block: 'nearest',
        inline: 'nearest',
        behavior: initial || reduced.matches ? 'instant' : 'smooth',
      });
    root.querySelector('#mission')!.innerHTML =
      `<b>${pad(stage + 1)}</b>${d.title}<span>${icon('clock')}${d.limit / 60}分</span>${record.points ? `<span>BEST ${record.points} pt</span>` : ''}`;
    root.querySelector('#brief')!.textContent = d.brief;
    const reveal = (): void => {
      if (active !== images[stage] || !active.isConnected) return;
      images.forEach((el) => el.classList.toggle('shown', el === active));
      if (!reduced.matches)
        gsap.fromTo(
          active,
          { scale: 1.055 },
          { scale: 1, duration: 2.5, ease: 'power3.out', overwrite: true },
        );
    };
    active.onload = reveal;
    if (!active.hasAttribute('src')) active.src = photoPath + photoIndex(stage) + '.jpg';
    if (active.complete) reveal();
    if (!initial || stage === randomStage)
      history.replaceState(history.state, '', scenarioUrl(stage));
  }
  cards.forEach((b, i) => {
    b.onclick = () => choose(i);
  });
  btn('prev').onclick = () => choose(stage - 1);
  btn('next').onclick = () => choose(stage + 1);
  btn('reroll').onclick = () => {
    const query = new URLSearchParams({
      day: String(randomStage),
      seed: String(createScenarioSeed()),
    });
    history.replaceState(history.state, '', location.pathname + '?' + query.toString());
    location.reload();
  };
  choose(stage, true);
  const keys = (e: KeyboardEvent): void => {
    if (sheet.open || e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
      e.preventDefault();
      choose(stage + (e.key === 'ArrowRight' ? 1 : -1));
    }
    if (e.key === 'Enter' && e.target === document.body) btn('start').click();
  };
  document.addEventListener('keydown', keys, { signal: life.signal });
  for (const button of root.querySelectorAll<HTMLButtonElement>('[data-airport]')) {
    button.onclick = () => {
      const next = (button.dataset.airport as AirportCode) ?? 'ITM';
      if (next === airport) return;
      life.abort();
      gsap.killTweensOf(images);
      selectAirport(next);
      boot(root);
      root
        .querySelector<HTMLButtonElement>('[data-airport][aria-pressed=true]')
        ?.focus({ preventScroll: true });
    };
  }
  const load = (): Promise<typeof TowerDesk> => import('./desk');
  const launchSpecialDay = async (
    specialDay: (typeof days)[number],
    urlQuery: URLSearchParams,
  ): Promise<void> => {
    btn('start').disabled = btn('endless-mode').disabled = btn('custom-mode').disabled = true;
    try {
      const desk = await load();
      if (life.signal.aborted) return;
      life.abort();
      gsap.killTweensOf(images);
      history.replaceState(history.state, '', location.pathname + '?' + urlQuery.toString());
      const saved = loadRecording(-1, specialDay);
      desk.openDesk(root, -1, options, saved && !saved.finished ? saved : undefined, specialDay);
    } catch (e) {
      console.error(e);
      btn('start').disabled = btn('endless-mode').disabled = btn('custom-mode').disabled = false;
    }
  };
  btn('endless-mode').onclick = () => {
    const seed = validSeed && search.get('mode') === 'endless' ? parsedSeed : createScenarioSeed();
    const q = new URLSearchParams({ mode: 'endless', seed: String(seed) });
    void launchSpecialDay(makeEndlessDay(seed), q);
  };
  let builderConfig: CustomFlightConfig =
    search.get('mode') === 'custom'
      ? parseCustomConfigFromSearch(search)
      : { ...DEFAULT_CUSTOM_CONFIG, seed: createScenarioSeed() };
  const openCustomBuilder = (): void => {
    show(renderCustomBuilderHtml(builderConfig));
    const readBuilder = (): CustomFlightConfig => ({
      departures: Math.max(
        1,
        Math.min(12, Number(sheet.querySelector<HTMLInputElement>('#cb-dep')!.value) || 5),
      ),
      arrivals: Math.max(
        1,
        Math.min(14, Number(sheet.querySelector<HTMLInputElement>('#cb-arr')!.value) || 6),
      ),
      spacing: sheet.querySelector<HTMLSelectElement>('#cb-spacing')!
        .value as CustomFlightConfig['spacing'],
      hour: Number(sheet.querySelector<HTMLSelectElement>('#cb-hour')!.value) || 16,
      emergency: sheet.querySelector<HTMLSelectElement>('#cb-em')!
        .value as CustomFlightConfig['emergency'],
      heavyMix: sheet.querySelector<HTMLInputElement>('#cb-heavy')!.checked,
      rain: sheet.querySelector<HTMLInputElement>('#cb-rain')!.checked,
      windShift: sheet.querySelector<HTMLInputElement>('#cb-ws')!.checked,
      birdStrike: sheet.querySelector<HTMLInputElement>('#cb-bs')!.checked,
      seed: (Number(sheet.querySelector<HTMLInputElement>('#cb-seed')!.value) || 1) >>> 0,
    });
    sheet.querySelector<HTMLButtonElement>('#cb-random-seed')!.onclick = () => {
      sheet.querySelector<HTMLInputElement>('#cb-seed')!.value = String(createScenarioSeed());
    };
    sheet.querySelector<HTMLButtonElement>('#cb-launch')!.onclick = () => {
      builderConfig = readBuilder();
      sheet.close();
      void launchSpecialDay(makeCustomDay(builderConfig), customConfigToSearch(builderConfig));
    };
  };
  btn('custom-mode').onclick = openCustomBuilder;
  if (search.get('mode') === 'endless' && location.hash === '#restart') {
    void launchSpecialDay(
      makeEndlessDay(validSeed ? parsedSeed : createScenarioSeed()),
      new URLSearchParams({
        mode: 'endless',
        seed: String(validSeed ? parsedSeed : createScenarioSeed()),
      }),
    );
  } else if (search.get('mode') === 'custom' && location.hash === '#restart') {
    void launchSpecialDay(makeCustomDay(builderConfig), customConfigToSearch(builderConfig));
  } else if (search.get('mode') === 'custom') {
    openCustomBuilder();
  }
  btn('start').onpointerenter = () => void load().catch(() => {});
  for (const id of ['start', 'continue']) {
    btn(id).onclick = async () => {
      const recording = id === 'continue' ? previous : undefined;
      const start = btn(id),
        target = stage;
      btn('start').disabled = btn('continue').disabled = true;
      start.textContent = '管制室を準備中…';
      try {
        const desk = await load();
        if (life.signal.aborted) return;
        life.abort();
        gsap.killTweensOf(images);
        desk.openDesk(root, target, options, recording);
      } catch (e) {
        console.error(e);
        start.disabled = false;
        start.textContent = '再読み込み';
        start.onclick = () => location.reload();
      }
    };
  }
  if (location.hash === '#restart') {
    history.replaceState(history.state, '', location.pathname + location.search);
    btn('start').click();
  }
}
