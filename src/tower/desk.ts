import { duration, miles, onFinal, timing } from './operations';
import { timeline } from './timeline';
import { days, orders, labels, Tower, type Plane, type Order } from './operations';
import { createRadioSpeech } from '../rendering/audio/browser-speech';
import { seconds } from '../core/units/time';
import './desk.css';

export function boot(root: HTMLElement): void {
  const query = new URLSearchParams(location.search);
  const level = Math.max(0, Math.min(days.length - 1, parseInt(query.get('day') ?? '0') || 0));
  const game = new Tower(days[level]!);
  const voice = createRadioSpeech();
  const key = 'skyport-realtime-';
  function record(i: number): number {
    try {
      return Number(localStorage.getItem(key + i)) || 0;
    } catch {
      return 0;
    }
  }
  function go(i: number): void {
    location.assign(location.pathname + '?day=' + i);
  }
  root.innerHTML = `<main class="desk opening">
 <header><b class="logo">✈ SKYPORT</b><span>海風空港 / 管制塔</span><strong id="clock"></strong><button id="audio">音声 ON</button><button id="speed">×1</button><button id="pause">Ⅱ 停止</button></header>
 <div class="metrics"><b id="goal"></b><span id="remaining"></span><span id="issue"></span><strong id="points"></strong></div>
 <div id="timeline"></div><div class="workspace"><div class="scene"><canvas class="follow"></canvas><div id="views"><button id="tower">管制塔</button><button id="view">全景へ</button></div><div id="conditions"></div><div id="tags"></div><div id="event"></div></div>
 <section class="flights"><h3>運航便 <small>便を選択</small></h3><div id="list"></div></section>
 <section class="radio"><small> TOWER 118.0 / 交信記録</small><div id="log"></div></section>
 <section class="controls"><div id="focus"></div><div id="hint"></div><div id="actions"></div></section></div>
 <aside><article></article></aside></main>`;
  const el = (id: string): HTMLElement => document.getElementById(id)!;
  const canvas = root.querySelector('canvas')!;
  const overlay = root.querySelector('aside')!;
  const panel = root.querySelector('article')!;
  let draw: (p: Plane | undefined) => void = () => {};
  let selected: Plane | undefined = game.visible[0],
    playing = false,
    last = 0,
    rate = 1,
    muted = false,
    frame = 0,
    until = 0;
  const updateTimeline = timeline(el('timeline'), game, (p) => {
    if (game.visible.includes(p)) {
      selected = p;
      paint();
      el('list').querySelector('.active')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }
  });
  const cards = game.planes.map((p) => {
    const card = document.createElement('button');
    card.className = p.arriving ? 'arrival' : 'departure';
    card.innerHTML = '<b>' + (p.arriving ? '↘ ' : '↗ ') + p.id + '</b><span></span><small></small>';
    const tag = document.createElement('button');
    tag.dataset.tag = p.id;
    tag.textContent = p.id;
    tag.hidden = true;
    card.onclick = tag.onclick = () => {
      selected = p;
      paint();
    };
    el('list').append(card);
    el('tags').append(tag);
    return {
      p,
      card,
      tag,
      status: card.querySelector('span')!,
      time: card.querySelector('small')!,
    };
  });
  const replies: { at: number; plane: Plane; text: string }[] = [];
  const buttons = (Object.keys(orders) as Order[]).map((o) => {
    const b = document.createElement('button');
    b.dataset.order = o;
    b.textContent = orders[o][0];
    b.onclick = () => {
      const p = selected;
      if (!playing || !p || !game.command(p, o)) return;
      const text = p.id + ', ' + game.phrase(p, o) + '.';
      transmit(p, text, true);
      const reply =
        o === 'continue'
          ? 'continuing approach'
          : o === 'slow'
            ? 'reducing to one three zero knots'
            : game.phrase(p, o);
      replies.push({ at: game.time + 1.4, plane: p, text: reply + ', ' + p.id + '.' });
      if (o === 'continue') note(p.id + ' 進入継続 · 着陸許可は別に必要です');
      if (o === 'slow') note(p.id + ' 130 kt · 接地まで ' + duration(p.eta - game.time));
      paint();
    };
    el('actions').append(b);
    return { o, b };
  });
  function transmit(p: Plane, text: string, controller = false, readback = false): void {
    const row = document.createElement('div');
    row.textContent = (controller ? 'TWR ' : 'AIR ') + text;
    el('log').prepend(row);
    if (el('log').children.length > 12) el('log').lastElementChild?.remove();
    if (controller)
      voice?.replay({
        id: String(game.time),
        type: 'CONTROLLER_INSTRUCTION',
        from: 'Tower',
        to: p.id,
        text,
        acknowledged: false,
        priority: 'NORMAL',
        atSeconds: seconds(game.time),
      });
    else
      voice?.speak({
        id: String(game.time),
        type: readback ? 'PILOT_READBACK' : 'PILOT_REQUEST',
        from: p.id,
        to: 'Tower',
        text,
        acknowledged: false,
        priority: 'NORMAL',
        atSeconds: seconds(game.time),
      });
  }
  function note(text: string): void {
    el('event').textContent = text;
    until = game.time + 5;
  }
  const warned = new Set<Plane>();
  const reports = new Map<Plane, string>();
  function calls(): void {
    while (replies[0] && replies[0].at <= game.time) {
      const reply = replies.shift()!;
      transmit(reply.plane, reply.text, false, true);
    }
    for (const p of game.visible) {
      if (
        p.phase === 'inbound' &&
        game.time - p.missed >= 180 &&
        p.eta - game.time <= 60 &&
        !warned.has(p)
      ) {
        warned.add(p);
        note(p.id + ' 未許可 · 接地15秒前に自動復行');
        transmit(p, p.id + ', confirm cleared to land.');
      }
      if (game.time - p.missed < 180) warned.delete(p);
      const phase = p.phase === 'inbound' && onFinal(p, game.time) ? 'approach' : p.phase;
      if (reports.get(p) === phase) continue;
      reports.set(p, phase);
      const line: Record<string, string> = {
        gate: 'request pushback',
        ready: 'ready to taxi',
        hold: 'ready for departure',
        crossWait: 'holding short of runway zero niner right',
        returnWait: 'runway zero niner left vacated, holding short of runway zero niner right',
        approach:
          'eight mile final runway zero niner' +
          (p.strip === '09L' ? ' left' : p.strip === '09R' ? ' right' : ''),
        exit: 'runway vacated',
      };
      if (phase === 'inbound' && game.time - p.missed < 180) transmit(p, p.id + ', going around.');
      if (line[phase]) transmit(p, p.id + ', ' + line[phase] + '.');
      if (phase === 'approach') note(p.id + ' 8 NM · 着陸許可を確認');
    }
  }
  function hint(p: Plane): string {
    const left = Math.ceil(p.eta - game.time);
    if (p.phase === 'inbound') {
      if (game.time < p.missed + timing.return - 300)
        return (
          '復行経路を飛行中 · 再進入まで ' + duration(p.missed + timing.return - 300 - game.time)
        );
      const block = game.reason(p, 'clear');
      return (
        (p.continued ? '進入継続中 · ' : '') +
        '接地まで ' +
        duration(left) +
        ' · ' +
        (block || '着陸許可が必要です')
      );
    }
    if (p.phase === 'final')
      return (
        '接地まで ' +
        duration(left) +
        ' · ' +
        (p.strip === '09L' ? '着陸後に09Rの横断許可が必要です' : '着陸後に駐機場へ誘導')
      );
    const action = game.options(p)[0];
    if (p.phase === 'lined')
      return (
        game.reason(p, 'depart') ||
        game.risk(p, 'depart') ||
        '滑走路を占有中 · 離陸許可で45秒後に解放'
      );
    if (p.phase === 'ready' && game.day.dual)
      return (
        game.reason(p, p.heavy ? 'far' : 'taxi') ||
        (p.heavy
          ? '大型機は09L専用。09R手前で横断許可を出してください'
          : '09Rは直行、09Lは横断に追加35秒。空いている側を選択')
      );

    if (action) {
      const block = game.reason(p, action);
      if (block) return block;
      const risk = game.risk(p, action);
      if (risk) return risk;
      return {
        far: '09R手前へ誘導',
        change: '滑走路変更',
        lineup: '滑走路に進入して待機',
        cross: '09Rを35秒間使用 · ' + (p.arriving ? '横断後に駐機場へ誘導' : '横断後に09Lで離陸'),
        push: '機体を駐機場から押し出します（90秒）',
        taxi: '共用誘導路 A を2分30秒使用します',
        park: '共用誘導路 A を2分10秒使用します',
        depart: '離陸は65秒。進入待機は20秒で整列し、別途離陸許可が必要',
        slow: '',
        clear: '',
        continue: '',
      }[action];
    }
    return 'あと ' + duration(p.end - game.time) + ' · 他の便にも指示できます';
  }
  function paint(): void {
    const t = game.time,
      c = game.day.closure;
    const shown = game.visible;
    if (!selected || !shown.includes(selected))
      selected = shown.find((p) => game.options(p).length) ?? shown[0];
    el('clock').textContent =
      String(game.day.hour).padStart(2, '0') +
      ':' +
      String(Math.floor(t / 60)).padStart(2, '0') +
      ':' +
      String(Math.floor(t % 60)).padStart(2, '0');
    el('goal').textContent =
      'DAY 0' + (level + 1) + ' ' + game.completed + ' / ' + game.planes.length + ' 便';
    el('remaining').textContent = '残り ' + duration(game.day.limit - t);
    el('issue').textContent = '遅延 ' + game.delays + ' 復行 ' + game.misses;
    el('points').textContent = game.points + ' pt';
    updateTimeline();
    el('conditions').textContent =
      (game.day.dual ? '09L ' + (game.occupied('09L')?.id ?? '空き') + ' / ' : '') +
      game.near +
      ' ' +
      (game.occupied(game.near)?.id ?? (game.inspection(t, 0.01) ? '点検中' : '空き')) +
      '  /  誘導路 A ' +
      (game.taxiway?.id ?? '空き') +
      (c && t < c[0]! ? '  点検まで ' + duration(c[0]! - t) : '');
    for (const { p, card, tag, status, time } of cards) {
      card.hidden = !shown.includes(p);
      card.classList.toggle('active', p === selected);
      tag.classList.toggle('active', p === selected);
      const left = Math.ceil(p.eta - t);
      const urgent = p.phase === 'inbound' && onFinal(p, t);
      card.classList.toggle('urgent', urgent);
      tag.classList.toggle('urgent', urgent);
      status.textContent = (p.heavy ? '大型 · ' : '') + p.strip + ' · ' + labels[p.phase];
      if (p.phase === 'inbound' || p.phase === 'final') {
        if (t < p.missed + 180) status.textContent = '復行中';
        else
          status.textContent =
            p.strip +
            ' · ' +
            miles(p, t).toFixed(1) +
            ' NM · ' +
            Math.round((miles(p, t) * 318) / 10) * 10 +
            ' ft · ' +
            Math.round(p.speed * 144) +
            ' kt' +
            (p.phase === 'final' ? ' 許可済' : '');
      }
      time.textContent = p.arriving
        ? p.phase === 'inbound' || p.phase === 'final'
          ? '接地 ' + duration(left)
          : '到着'
        : p.phase === 'depart'
          ? '出発'
          : left > 0
            ? '定刻 ' + duration(left)
            : '遅延';
    }
    el('focus').textContent = selected
      ? selected.id +
        '　' +
        (selected.heavy ? '大型' : '中型') +
        ' · G' +
        (selected.index + (selected.arriving ? 6 : 1)) +
        ' · RWY ' +
        selected.strip +
        '　' +
        labels[selected.phase]
      : '次の便を待っています';
    el('hint').textContent = selected ? hint(selected) : '速度ボタンで早送りできます';
    for (const { o, b } of buttons) {
      b.hidden = !selected || !game.options(selected).includes(o);
      if (selected && !b.hidden) {
        if (o === 'change') b.textContent = (selected.strip === '09L' ? '09R' : '09L') + ' に変更';
        if (o === 'taxi' && game.day.dual) b.textContent = '手前 09R へ';
        if (o === 'clear') b.textContent = selected.strip + ' 着陸許可';
        b.classList.toggle('risk', !!game.risk(selected, o));
        b.disabled = !!game.reason(selected, o);
        b.title = game.reason(selected, o);
      }
    }
    if (!selected) {
      const next = game.planes.find((p) => p.release > t);
      if (next) el('focus').textContent = next.id + ' 交信まで ' + duration(next.release - t);
    }
    if (t > until) el('event').textContent = '';
    if (game.events.length) note(game.events.splice(0).join(' / '));
    draw(selected);
  }
  function tick(now: number): void {
    if (!playing) return;
    game.advance(((now - last) * rate) / 1000);
    last = now;
    calls();
    paint();
    if (game.finished) {
      playing = false;
      voice?.cancel();
      menu();
      return;
    }
    frame = requestAnimationFrame(tick);
  }
  function play(): void {
    root.firstElementChild!.classList.remove('opening');
    overlay.hidden = true;
    playing = true;
    last = performance.now();
    calls();
    paint();
    frame = requestAnimationFrame(tick);
  }
  function menu(): void {
    overlay.hidden = false;
    const end = game.finished;
    if (end && game.stars > record(level))
      try {
        localStorage.setItem(key + level, String(game.stars));
      } catch {
        /* private storage */
      }
    panel.innerHTML = `<small>SKYPORT  /  UMIKAZE AIRPORT</small><h1>${end ? (game.stars ? '管制完了 ' + '★'.repeat(game.stars) : '時間切れ') : game.time ? '一時停止' : '海風空港'}</h1>`;
    const add = (label: string, fn: () => void, cls = ''): void => {
      const b = document.createElement('button');
      b.textContent = label;
      b.onclick = fn;
      b.className = cls;
      panel.append(b);
    };
    if (!game.time) {
      const list = document.createElement('nav');
      days.forEach((d, i) => {
        const b = document.createElement('button');
        b.innerHTML =
          '0' +
          (i + 1) +
          ' ' +
          d.title +
          '<small>' +
          ('★'.repeat(record(i)) || d.out.length + d.incoming.length + ' 便') +
          '</small>';
        b.onclick = () => go(i);
        b.disabled = i === level;
        list.append(b);
      });
      panel.append(list);
    }
    const desc = document.createElement('p');
    desc.textContent = end
      ? game.completed +
        ' / ' +
        game.planes.length +
        '便 ' +
        game.points +
        ' pt 遅延 ' +
        game.delays +
        ' 復行 ' +
        game.misses
      : '30分枠 · 実時間 ×1　' + game.day.brief;
    panel.append(desc);
    if (end) {
      const table = document.createElement('div');
      table.className = 'debrief';
      table.innerHTML = '<div><b>便名</b><b>滑走路</b><b>地上待ち</b><b>結果</b></div>';
      for (const p of game.planes) {
        const row = document.createElement('div');
        const waiting = [
          'gate',
          'ready',
          'exit',
          'crossWait',
          'returnWait',
          'hold',
          'lined',
        ].includes(p.phase)
          ? Math.max(0, game.time - Math.max(p.release, p.start))
          : 0;
        row.innerHTML =
          '<b>' +
          p.id +
          '</b><span>' +
          p.strip +
          '</span><span>' +
          Math.round(p.groundWait + waiting) +
          '秒</span><span>' +
          (p.delayReason ?? (p.phase === 'done' ? '+' + p.award + ' pt' : labels[p.phase])) +
          '</span>';
        if (p.delay || p.phase !== 'done') row.className = 'late';
        table.append(row);
      }
      panel.append(table);
    }
    const help = document.createElement('p');
    help.className = 'help';
    help.textContent = end
      ? game.misses
        ? '滑走路の8海里手前から着陸許可が出せます。'
        : game.delays
          ? '出発便は準備完了から9分以内に離陸許可を。'
          : game.stars
            ? '全便定刻。お疲れさまでした。'
            : '誘導路が空いたら次の便を動かそう。'
      : '便を選んで画面下から指示。出発は準備から9分以内に離陸許可、到着は滑走路の8海里手前から着陸許可で星3を目指そう。';
    panel.append(help);
    if (game.time && !end) {
      const rule = document.createElement('p');
      rule.className = 'help';
      rule.textContent =
        '予定表の破線は進入中、青は着陸許可済み、橙は出発、紫は横断。予定を押して選択できます。定刻便は地上待ちが短いほど最大30点加算。';
      panel.append(rule);
    }
    if (!end) add(game.time ? '再開' : '管制を始める →', play, 'primary');
    if (end && game.stars && level + 1 < days.length)
      add('翌日へ →', () => go(level + 1), 'primary');
    if (game.time) {
      add('やり直す', () => go(level));
      add('日程選択', () => go(0));
    }
  }
  function pause(): void {
    if (playing) {
      playing = false;
      cancelAnimationFrame(frame);
      voice?.cancel();
      menu();
    }
  }
  for (const id of ['view', 'tower']) {
    el(id).onclick = () => {
      const name = id === 'view' ? 'follow' : 'tower';
      canvas.className = canvas.classList.contains(name) ? '' : name;
      if (canvas.className)
        note(
          name === 'follow'
            ? 'ドラッグで回転 · スクロールで拡大'
            : '選択便を追尾 · スクロールで拡大',
        );
      el('view').textContent = canvas.classList.contains('follow') ? '全景へ' : '機体カメラ';
      el('tower').textContent = canvas.classList.contains('tower') ? '全景へ' : '管制塔';
      paint();
    };
  }
  el('pause').onclick = pause;
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) pause();
  });
  el('speed').onclick = () => {
    rate = rate === 1 ? 2 : rate === 2 ? 4 : rate === 4 ? 8 : rate === 8 ? 16 : 1;
    el('speed').textContent = '×' + rate;
  };
  el('audio').onclick = () => {
    muted = !muted;
    voice?.setOptions({ muted });
    el('audio').textContent = muted ? '音声 OFF' : '音声 ON';
  };
  canvas.addEventListener('scenechange', paint);
  window.addEventListener('resize', paint);
  paint();
  menu();
  void import('./field')
    .then(({ field }) => {
      draw = field(canvas, game);
      paint();
    })
    .catch(() => {
      el('views').hidden = true;
      canvas.replaceWith('3D表示を利用できません。運航便一覧から管制できます。');
    });
}
