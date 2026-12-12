import { Rush, shifts, type Flight } from '../core/rush';
import { seconds } from '../core/units/time';
import { createRadioSpeech } from '../rendering/audio/browser-speech';
import './rush.css';

export function startRush(root: HTMLElement, index: number): void {
  const game = new Rush(shifts[index]!);
  const voice = createRadioSpeech();
  const key = 'rush-v1-' + index;
  let best = 0;
  try {
    best = Number(localStorage.getItem(key)) || 0;
  } catch {
    /* storage unavailable */
  }
  root.innerHTML = `<main class="rush">
 <header><button id="home">‹ タイトル</button><b>RWY 09 / ${index + 1} ${game.shift.name}</b><button id="rate">×1</button><button id="mute">音声 ON</button><button id="pause">一時停止</button></header>
 <div class="rush-stats"><strong id="clock"></strong><b id="count"></b><b id="score"></b><span id="combo"></span></div>
 <section class="rush-view"><canvas></canvas><b id="busy"></b><div id="notice"></div></section>
 <div class="rush-line"><div id="track"></div><div class="scale"><span>現在</span><span>+5秒</span><span>+10秒</span><span>+15秒</span><span>+20秒</span></div></div>
 <div id="comms">到着予定は青、出発はオレンジ。点検中は滑走路を使用できません。</div>
 <section class="rush-board"><div><h3>↗ 出発 <span>定刻 / 使用時間</span></h3><div id="dep"></div></div><div><h3>↘ 到着 <span>9秒前から許可可能</span></h3><div id="arr"></div></div></section>
 <aside><article></article></aside></main>`;
  const get = (id: string): HTMLElement => root.querySelector<HTMLElement>('#' + id)!;
  const modal = root.querySelector('aside')!;
  const panel = root.querySelector('article')!;
  let playing = false,
    muted = false,
    last = 0,
    frame = 0,
    disposed = false;
  let closeView = (): void => {};
  const canvas = root.querySelector('canvas')!;
  void import('../rendering/3d/rush-view')
    .then(({ rushView }) => {
      if (!disposed) closeView = rushView(canvas, game);
    })
    .catch(() => {
      if (!disposed) canvas.replaceWith('RWY 09 ・ タイムライン表示');
    });
  function leave(next?: number): void {
    disposed = true;
    cancelAnimationFrame(frame);
    closeView();
    voice?.cancel();
    document.removeEventListener('visibilitychange', hide);
    if (next === undefined) location.reload();
    else startRush(root, next);
  }
  let rate = 1;
  get('rate').onclick = () => {
    rate = rate === 1 ? 2 : 1;
    get('rate').textContent = '×' + rate;
  };
  get('home').onclick = () => leave();
  get('mute').onclick = () => {
    muted = !muted;
    voice?.setOptions({ muted });
    get('mute').textContent = muted ? '音声 OFF' : '音声 ON';
  };
  function radio(f: Flight, phrase: string): void {
    const text = f.id + ', ' + phrase;
    get('comms').textContent = text;
    voice?.replay({
      id: String(game.time),
      atSeconds: seconds(game.time),
      type: 'CONTROLLER_INSTRUCTION',
      from: 'Tower',
      to: f.id,
      text,
      priority: 'NORMAL',
      acknowledged: false,
    });
  }
  function message(s: string): void {
    get('notice').textContent = s;
  }
  function operate(f: Flight, extend = false): void {
    if (!playing) return;
    if (extend) {
      if (!game.extend(f)) return;
      radio(f, 'reduce speed to one six zero knots.');
      message(f.id + ' の到着を6秒遅らせました');
    } else {
      if (!game.issue(f)) return;
      radio(f, 'runway zero niner, cleared ' + (f.arrival ? 'to land.' : 'for takeoff.'));
      message(f.id + (f.arrival ? ' 着陸枠を確保' : ' 離陸開始'));
    }
    paint();
  }
  const cards = game.flights.map((f) => {
    const row = document.createElement('div');
    row.className = 'rush-card';
    row.innerHTML = `<div><strong>${f.id}</strong> <small>${f.duration === 10 ? '大型 ' : ''}${f.duration}秒</small><br><span></span></div><button class="issue"></button>`;
    const issue = row.querySelector('button')!;
    issue.onclick = () => operate(f);
    const extend = document.createElement('button');
    extend.textContent = '減速 +6秒';
    extend.onclick = () => operate(f, true);
    if (f.arrival) row.append(extend);
    get(f.arrival ? 'arr' : 'dep').append(row);
    const bar = document.createElement('div');
    bar.className = f.arrival ? 'in' : 'out';
    bar.textContent = f.id;
    get('track').append(bar);
    return { row, issue, extend, bar, f, info: row.querySelector('span')! };
  });
  const maintenance = document.createElement('div');
  maintenance.textContent = '点検';
  maintenance.className = 'check';
  get('track').append(maintenance);
  function segment(el: HTMLElement, start: number, duration: number): void {
    const offset = start - game.time;
    el.hidden = offset >= 20 || offset + duration <= 0;
    el.style.left = offset * 5 + '%';
    el.style.width = duration * 5 + '%';
  }
  function paint(): void {
    const t = game.time,
      c = game.shift.closure;
    get('clock').textContent = '残り ' + Math.ceil(game.shift.limit - t) + ' 秒';
    get('count').textContent = game.done + ' / ' + cards.length + ' 便';
    get('score').textContent = game.points + ' pt';
    get('combo').textContent = game.streak + ' 連続定刻';
    const busy = game.busy;
    get('busy').textContent = busy
      ? busy.id + ' 使用中 あと ' + Math.ceil(busy.start + busy.duration - t) + ' 秒'
      : c && t >= c[0] && t < c[1]
        ? '滑走路点検中'
        : 'RWY 09 空き';
    if (c) segment(maintenance, c[0], c[1] - c[0]);
    else maintenance.hidden = true;
    for (const { row, issue, extend, bar, f, info } of cards) {
      const left = Math.ceil(f.due - t),
        reason = game.reason(f);
      row.hidden = f.status === 'done';
      row.classList.toggle('urgent', f.status === 'waiting' && left <= 5);
      const risk =
        !reason &&
        !f.arrival &&
        game.flights.find((a) => a.arrival && a.status === 'waiting' && a.due < t + f.duration);
      issue.disabled = !!reason;
      issue.classList.toggle('risk', !!risk);
      issue.textContent =
        f.status === 'rolling'
          ? '走行中'
          : f.status === 'cleared'
            ? '許可済'
            : reason || (f.arrival ? '着陸許可' : '離陸許可');
      extend.disabled = !game.stretch || f.due - t < 3 || f.status !== 'waiting';
      info.textContent =
        f.status === 'rolling'
          ? '滑走路使用中'
          : t < f.ready
            ? '準備あと ' + Math.ceil(f.ready - t) + '秒'
            : f.arrival
              ? '接地まで ' + left + '秒'
              : f.late
                ? '遅延中'
                : '定刻まで ' + left + '秒';
      if (risk) info.textContent = '⚠ ' + risk.id + ' と重複';
      if (f.arrival || f.status === 'rolling')
        segment(bar, f.arrival ? f.due : f.start, f.duration);
      else bar.hidden = true;
      bar.classList.toggle('reserved', f.status === 'cleared');
    }
    if (game.events.length) message(game.events.splice(0).join(' ／ '));
  }
  function tick(now: number): void {
    if (!playing) return;
    game.advance((rate * (now - last)) / 1000);
    last = now;
    paint();
    if (game.over) {
      playing = false;
      dialog();
      return;
    }
    frame = requestAnimationFrame(tick);
  }
  function resume(): void {
    modal.hidden = true;
    playing = true;
    last = performance.now();
    frame = requestAnimationFrame(tick);
  }
  function dialog(): void {
    modal.hidden = false;
    const end = game.over;
    if (end && game.points > best) {
      best = game.points;
      try {
        localStorage.setItem(key, String(best));
      } catch {
        /* optional */
      }
    }
    panel.innerHTML = `<small>RUNWAY RUSH  / 0${index + 1}  BEST ${best}</small>
 <h2>${end ? (game.stars ? 'クリア ' + '★'.repeat(game.stars) : '時間切れ') : game.time ? '一時停止' : game.shift.name}</h2>
 ${end ? `<p>${game.done} / ${cards.length} 便 ${game.points} pt<br>出発遅延 ${game.delays} 件 復行 ${game.misses} 回</p><p>${game.misses ? '到着の9秒前から着陸枠を確保できます。' : game.delays ? '出発の定刻と滑走路を使う秒数を見比べよう。' : game.stars ? '全便を定刻で処理しました！' : '減速で出発のための時間を作ろう。'}</p>` : `<p>${game.shift.limit}秒で全${cards.length}便の離着陸を完了しよう。</p><p>① 青い到着枠の手前に出発便を入れる。大型機は10秒、それ以外は5秒使います。<br>② 到着の9秒前から着陸許可。間に合わないと復行し、21秒後に戻ります。<br>③ 減速は全便で1回だけ。接地の3秒前までに使うと6秒の余裕が生まれます。</p><p>★ 全便完了 ★★ 復行なし ★★★ 遅延もゼロ</p>`}`;
    const add = (label: string, fn: () => void): void => {
      const b = document.createElement('button');
      b.textContent = label;
      b.onclick = fn;
      panel.append(b);
    };
    if (!end) add(game.time ? '再開' : '管制開始', resume);
    if (end && game.stars && index + 1 < shifts.length)
      add('次のステージへ', () => leave(index + 1));
    if (!game.time) {
      const nav = document.createElement('div');
      nav.className = 'rush-nav';
      shifts.forEach((shift, i) => {
        const b = document.createElement('button');
        b.textContent = '0' + (i + 1) + ' ' + shift.limit + '秒';
        b.disabled = i === index;
        b.onclick = () => leave(i);
        nav.append(b);
      });
      panel.prepend(nav);
    }
    if (game.time) add('やり直す', () => leave(index));
    add('タイトル', () => leave());
  }
  function pause(): void {
    if (playing) {
      playing = false;
      cancelAnimationFrame(frame);
      voice?.cancel();
      dialog();
    }
  }
  function hide(): void {
    if (document.hidden) pause();
  }
  get('pause').onclick = pause;
  document.addEventListener('visibilitychange', hide);
  paint();
  dialog();
}
