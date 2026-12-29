import { kix, fuk, designator } from '../content/airports/kansai';
import { activeAirport, airportAsset } from '../content/airports';
import { conflictedCallsigns, detectConflicts } from './alerts';
import { mapControls } from './map-controls';
import { pose, runways, strips, type XY } from './itami';
import { miles, onFinal, reciprocal, returning, type Plane, type Tower } from './operations';

const sea = '#0a202c',
  ink = '#a2e4e6',
  bright = '#68e5b4',
  amber = '#ffcc6b';
const nm = 1852;
interface Coast {
  axis: XY;
  places: Record<string, XY>;
  coast: XY[][];
  river: XY[][];
}
type Hit = { x: number; y: number; w: number; h: number; plane: Plane };

export function radar(
  canvas: HTMLCanvasElement,
  game: Tower,
  choose: (p: Plane) => void,
  changed: () => void,
): {
  paint: (selected: Plane | undefined) => void;
  changeZoom: (factor: number) => void;
} {
  const ctx = canvas.getContext('2d')!;
  const base = document.createElement('canvas'),
    bg = base.getContext('2d')!;
  let coast: Coast | undefined;
  let width = 0,
    height = 0,
    ratio = 1,
    scale = 1,
    zoom = 1,
    dirty = true;
  let dx = 0,
    dy = 0;
  const targets: Hit[] = [];
  // The UTM direction of 32L. Both map and aircraft use the same metric origin.
  const southWest =
    (kix && game.day.wind[0] >= 150 && game.day.wind[0] <= 330) ||
    (fuk && game.day.wind[0] >= 80 && game.day.wind[0] <= 250);
  let axis: XY = kix ? [0.7769, 0.6296] : fuk ? [-0.496011, 0.868316] : [-0.710012, 0.7041895];
  const origin = southWest ? 11500 : -9300;
  function pos(x: number, z: number): XY {
    const [c, s] = axis;
    return [
      width / 2 + ((x - origin) * c + z * s + dx) * scale,
      height / 2 + 12 + (-(x - origin) * s + z * c + dy) * scale,
    ];
  }
  if (fuk)
    void fetch('./fuk/radar.json')
      .then(async (r) => {
        if (!r.ok) throw new Error('fuk radar ' + r.status);
        coast = (await r.json()) as Coast;
        axis = coast.axis;
        dirty = true;
        changed();
      })
      .catch(() => {});
  else if (kix)
    void fetch('./kix/radar.json')
      .then(async (r) => {
        if (!r.ok) throw new Error('kix radar ' + r.status);
        coast = (await r.json()) as Coast;
        axis = coast.axis;
        dirty = true;
        changed();
      })
      .catch(() =>
        fetch('./kix/airport.json')
          .then(async (r) => {
            const data = (await r.json()) as { islands: XY[][] };
            coast = { axis, places: {}, coast: data.islands.map((p) => [...p, p[0]!]), river: [] };
            dirty = true;
            changed();
          })
          .catch(() => {}),
      );
  else
    void fetch(airportAsset(activeAirport, 'radar.json'))
      .then(async (r) => {
        if (!r.ok) return;
        coast = (await r.json()) as Coast;
        axis = coast.axis;
        dirty = true;
        changed();
      })
      .catch(() => {}); // Range circles and tracks remain usable offline.

  function segment(path: XY[], color: string, size: number, dash: number[] = []): void {
    bg.beginPath();
    for (const v of path) bg.lineTo(...pos(...v));
    bg.strokeStyle = color;
    bg.lineWidth = size;
    bg.setLineDash(dash);
    bg.stroke();
    bg.setLineDash([]);
  }
  function text(
    g: CanvasRenderingContext2D,
    msg: string,
    x: number,
    y: number,
    color: string,
    size: number,
    align: CanvasTextAlign = 'left',
  ): void {
    g.font = '550 ' + size + 'px "Geist Variable",sans-serif';
    g.textAlign = align;
    g.textBaseline = 'middle';
    g.fillStyle = color;
    g.fillText(msg, x, y);
  }
  function background(): void {
    bg.fillStyle = sea;
    bg.fillRect(0, 0, width, height);
    const [x, y] = pos(0, 0);
    const pitch = scale * 2 * nm;
    bg.strokeStyle = '#24445155';
    bg.lineWidth = 1;
    bg.beginPath();
    for (let i = x % pitch; i < width; i += pitch) {
      bg.moveTo(i, 0);
      bg.lineTo(i, height);
    }
    for (let j = y % pitch; j < height; j += pitch) {
      bg.moveTo(0, j);
      bg.lineTo(width, j);
    }
    bg.stroke();
    if (coast) {
      for (const path of coast.river) segment(path, '#1a4557', 1.12);
      for (const path of coast.coast) segment(path, '#336776', 1.33);
      for (const [name, location] of Object.entries(coast.places)) {
        if (kix && name === '尾崎') continue;
        if (kix && zoom < 1.85 && ['泉佐野', '羽衣', '貝塚', '和泉府中'].includes(name)) continue;
        if (
          width < 650 &&
          zoom < 1.6 &&
          !(
            kix
              ? ['りんくうタウン', '岸和田', '堺', '和歌山', '洲本', '神戸空港', '明石']
              : fuk
                ? ['博多', '天神', '香椎', '姪浜', '二日市', '太宰府', '海ノ中道']
                : ['西宮', '大阪', '天王寺', '八尾', '茨木', '新大阪', '枚方市']
          ).includes(name)
        )
          continue;
        const [a, b] = pos(...location);
        if (a < 6 || a > width - 28 || b < 60 || b > height - 19 || (a < 195 && b < 156)) continue;
        bg.fillStyle = '#678da1';
        bg.fillRect(a - 1.4, b - 1.4, 2.8, 2.8);
        text(bg, name, a + 6, b + 1, '#6e95a4', width < 580 ? 10 : 12);
      }
    }
    for (let n = 2; n <= 16; n += 2) {
      const r = n * nm * scale;
      bg.beginPath();
      bg.arc(x, y, r, 0, 2 * Math.PI);
      bg.strokeStyle = n === 8 ? '#78d6d790' : '#4f929659';
      bg.lineWidth = n === 8 ? 1.4 : 1;
      bg.setLineDash(n === 8 ? [8, 5] : []);
      bg.stroke();
      bg.setLineDash([]);
      const a = x + r * 0.941,
        b = y + r * 0.338;
      if (a < width - 18 && b < height - 40 && b > 62) {
        bg.fillStyle = sea;
        bg.fillRect(a - 15, b - 8, 31, 16);
        text(bg, n + ' NM', a, b, n === 8 ? ink : '#769da5', 10, 'center');
      }
    }
    for (const strip of strips) {
      const activeStrip = southWest ? reciprocal(strip) : strip;
      const r = runways[activeStrip];
      segment(
        [
          [r.start, r.z],
          [r.start + r.length, r.z],
        ],
        '#d5e9eb',
        Math.max(2, scale * r.width),
      );
      segment(
        [
          [r.direction === 1 ? r.start : r.start + r.length, r.z],
          [r.touchdown - r.direction * 12 * nm, r.z],
        ],
        strip === '32L' ? '#93c4d899' : '#74bbb28a',
        1.1,
        [8, 6],
      );
      const fix = pos(r.touchdown - r.direction * 8 * nm, r.z);
      bg.strokeStyle = ink;
      bg.beginPath();
      bg.arc(...fix, 3, 0, 2 * Math.PI);
      bg.stroke();
    }
    const primary = runways[southWest ? '14R' : '32L'];
    const [fx, fy] = pos(primary.touchdown - primary.direction * 8 * nm, primary.z);
    if (width > 540 || zoom > 1.34) text(bg, '8 NM', fx - 9, fy + 11, ink, 11, 'right');
    text(bg, kix ? 'RJBB' : fuk ? 'RJFF' : 'RJOO', x - 14, y + 9, '#f2f8fa', 12, 'right');
    text(
      bg,
      kix
        ? southWest
          ? '24R / 24L'
          : '06L / 06R'
        : fuk
          ? southWest
            ? '16R / 16L'
            : '34L / 34R'
          : '32L / 32R',
      x - 14,
      y + 24,
      '#99b8c8',
      10,
      'right',
    );
    if (width > 540) {
      text(
        bg,
        kix ? 'OSAKA  /  KANSAI' : fuk ? 'FUKUOKA  /  HAKATA' : 'OSAKA  /  ITAMI',
        23,
        92,
        '#7ab9c0',
        11,
      );
      text(bg, '進入レーダー', 22, 115, '#e2edea', 17);
      text(bg, '距離環 2 NM　予測線 60 秒', 23, 138, '#8aaeb8', 11);
    }
    const footer = height - (width <= 670 ? 23 : 0);
    text(bg, 'N', width - 29, footer - 70, ink, 11, 'center');
    bg.beginPath();
    bg.moveTo(width - 29, footer - 60);
    bg.lineTo(width - 23, footer - 38);
    bg.lineTo(width - 29, footer - 43);
    bg.lineTo(width - 35, footer - 38);
    bg.fillStyle = ink;
    bg.fill();
    dirty = false;
  }
  function paint(selected: Plane | undefined): void {
    const w = canvas.clientWidth,
      h = canvas.clientHeight;
    if (!w || !h) return;
    const dpr = Math.min(2, devicePixelRatio);
    if (w !== width || h !== height || ratio !== dpr) {
      width = w;
      height = h;
      ratio = dpr;
      for (const c of [canvas, base]) {
        c.width = Math.round(width * ratio);
        c.height = Math.round(height * ratio);
        c.getContext('2d')!.scale(ratio, ratio);
      }
      dirty = true;
    }
    scale = Math.max(0.002, Math.min((width - 54) / 20600, (height - 85) / 21300)) * zoom;
    if (dirty) background();
    ctx.drawImage(base, 0, 0, width, height);
    targets.length = 0;
    const conflictSet = conflictedCallsigns(detectConflicts(game));
    const airborne = game.planes.filter(
      (p) =>
        game.time >= p.release &&
        (p.phase === 'inbound' ||
          p.phase === 'final' ||
          p.phase === 'climb' ||
          (p.phase === 'depart' && pose(p, game.time).alt > 1) ||
          (!p.arriving && p.phase === 'done' && game.time - p.end < 30)),
    );
    for (const p of airborne.sort((a, b) => Number(a === selected) - Number(b === selected))) {
      const a = pose(p, game.time);
      const [X, Y] = pos(a.x, a.z),
        active = selected === p,
        inConflict = conflictSet.has(p.id);
      const color = inConflict
        ? '#ff7d6b'
        : p.arriving
          ? p.phase === 'final'
            ? bright
            : ink
          : amber;
      for (let k = 1; k <= 7; k++) {
        const past = game.time - k * 5;
        if (
          past < p.release ||
          past < p.missed ||
          past < p.shiftedAt ||
          (!p.arriving && past < p.start)
        )
          break;
        const prev = pose(p, past);
        if (prev.alt < 1) break;
        const [u, v] = pos(prev.x, prev.z);
        ctx.globalAlpha = 1 - k / 8;
        ctx.fillStyle = color;
        ctx.fillRect(u - 1.5, v - 1.5, 3, 3);
      }
      ctx.globalAlpha = 1;
      if (p.arriving || p.phase === 'climb') {
        ctx.setLineDash([4, 3]);
        ctx.strokeStyle = color;
        ctx.lineWidth = 1.3;
        ctx.beginPath();
        ctx.moveTo(X, Y);
        for (let k = 1; k <= 12; k++) {
          const future = pose(
            p,
            p.arriving ? Math.min(p.eta, game.time + 5 * k) : game.time + 5 * k,
          );
          ctx.lineTo(...pos(future.x, future.z));
        }
        ctx.stroke();
        ctx.setLineDash([]);
      }
      ctx.strokeStyle = color;
      ctx.lineWidth = active ? 2 : 1;
      ctx.fillStyle = active ? color : sea;
      ctx.beginPath();
      ctx.rect(X - 4, Y - 4, 8, 8);
      ctx.fill();
      ctx.stroke();
      if (inConflict) {
        ctx.save();
        ctx.strokeStyle = '#ff7d6b';
        ctx.lineWidth = 1.8;
        ctx.setLineDash([4, 3]);
        ctx.beginPath();
        ctx.arc(X, Y, 15, 0, 2 * Math.PI);
        ctx.stroke();
        ctx.restore();
      }
      if (active) {
        ctx.beginPath();
        ctx.arc(X, Y, 11, 0, 2 * Math.PI);
        ctx.stroke();
      }
      if (X < 0 || X > w || Y < 0 || Y > h) continue;
      const W = width < 620 ? 127 : 154,
        H = width < 620 ? 51 : 60;
      const left = X > width * 0.55;
      let x = 0,
        y = 0;
      for (let i = 0; i < 12; i++) {
        const side = i % 2 === 0 ? left : !left;
        x = Math.max(6, Math.min(width - W - 6, X + (side ? -W - 28 : 28)));
        y = Math.max(
          58,
          Math.min(
            height - H - 18,
            Y + (i % 4 < 2 ? -H - 14 : 14) + Math.floor(i / 4) * 60 * (i % 4 < 2 ? -1 : 1),
          ),
        );
        if (
          !targets.some(
            (b) => x < b.x + b.w + 4 && x + W + 4 > b.x && y < b.y + b.h + 4 && y + H + 4 > b.y,
          )
        )
          break;
      }
      ctx.beginPath();
      ctx.moveTo(X, Y);
      ctx.lineTo(x + W * 0.5, y + H * 0.5);
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.beginPath();
      ctx.roundRect(x, y, W, H, 5);
      ctx.fillStyle = active ? '#173847' : '#0b1f2d';
      ctx.fill();
      ctx.strokeStyle = active ? color : '#457083';
      ctx.stroke();
      const small = width < 620;
      text(ctx, inConflict ? p.id + ' ⚠' : p.id, x + 9, y + H * 0.23, color, small ? 12 : 14);
      text(ctx, designator(p.strip), x + W - 8, y + H * 0.23, color, small ? 11 : 13, 'right');
      const heightText = Math.round(a.alt * 3.28084).toLocaleString('en-US') + ' ft';
      text(ctx, heightText, x + 9, y + H * 0.52, '#eff9fa', small ? 11 : 12);
      text(
        ctx,
        Math.round(a.speed * 1.94384) + ' kt',
        x + W - 8,
        y + H * 0.52,
        '#eff9fa',
        small ? 11 : 12,
        'right',
      );
      const state = !p.arriving
        ? p.phase === 'climb'
          ? 'DEP移管待ち'
          : '上昇中'
        : returning(p, game.time)
          ? '復行中'
          : p.phase === 'final'
            ? '許可済み'
            : onFinal(p, game.time)
              ? '許可待ち'
              : '進入中';
      text(ctx, state, x + 9, y + H * 0.79, state === '許可待ち' ? amber : color, small ? 10 : 11);
      if (p.arriving && !returning(p, game.time))
        text(
          ctx,
          miles(p, game.time).toFixed(1) + ' NM',
          x + W - 8,
          y + H * 0.79,
          color,
          small ? 10 : 11,
          'right',
        );
      targets.push(
        { x, y, w: W, h: H, plane: p },
        { x: X - 15, y: Y - 15, w: 30, h: 30, plane: p },
      );
    }
    if (!airborne.length)
      text(ctx, '空域内に飛行中の便はありません', width * 0.5, height - 41, ink, 12, 'center');
  }
  function bound(): void {
    const span = 22000 * (1 - 1 / zoom);
    dx = Math.min(span, Math.max(-span, dx));
    dy = Math.min(span, Math.max(-span, dy));
    dirty = true;
    changed();
  }
  function changeZoom(factor: number, x = width / 2, y = height / 2 + 12): void {
    const old = zoom;
    zoom = Math.min(6, Math.max(1, zoom * factor));
    dx += ((x - width / 2) * (old / zoom - 1)) / scale;
    dy += ((y - height / 2 - 12) * (old / zoom - 1)) / scale;
    scale *= zoom / old;
    bound();
  }
  mapControls(canvas, {
    enabled: () => !canvas.hidden,
    zoom: changeZoom,
    pan: (a, b) => {
      dx += a / scale;
      dy += b / scale;
      bound();
    },
    tap: (a, b) => {
      const hit = [...targets]
        .reverse()
        .find((t) => a >= t.x && a <= t.x + t.w && b >= t.y && b <= t.y + t.h);
      if (hit) choose(hit.plane);
    },
  });
  return { paint, changeZoom };
}
