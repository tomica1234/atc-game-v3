import { kix, fuk, designator } from '../content/airports/kansai';
import { surroundings, type Streets } from './geography';
import { mapControls } from './map-controls';
import {
  inspectionPose,
  pose,
  runways,
  strips,
  signs,
  routeGuide,
  spots,
  tower,
  type Airport,
  type XY,
} from './itami';
import { miles, returning, type Order, type Plane, type Tower } from './operations';

const jet = new Path2D(
  'M0 -12 Q1.45 -11 1.45 -8 L1.7 -3 10 2 10 4 1.6 2 1 8 4 10 4 11 -4 11 -4 10 -1 8 -1.6 2 -10 4 -10 2 -1.7 -3 -1.45 -8 Q-1.45 -11 0 -12',
);
const dark = '#0e1a29',
  gold = '#ffc457',
  ice = '#80dcff',
  red = '#ff9177';
type Hit = { x: number; y: number; w: number; h: number; p: Plane };

/** Rasterise the chart once per viewport. Only symbols, clearance paths and aircraft move. */
export function chart(
  canvas: HTMLCanvasElement,
  data: Airport,
  game: Tower,
  choose: (p: Plane) => void,
  changed: () => void,
): {
  paint: (selected: Plane | undefined, mini: boolean, preview?: Order) => void;
  changeZoom: (factor: number, anchorX?: number, anchorY?: number) => void;
} {
  const base = document.createElement('canvas');
  const ctx = canvas.getContext('2d')!,
    bg = base.getContext('2d')!;
  const cx = kix ? 2300 : fuk ? 1480 : 1660,
    cz = kix ? 1150 : fuk ? 110 : 365;
  let x = cx,
    z = cz,
    w = 0,
    h = 0,
    dpr = 1,
    scale = 1,
    zoom = 1,
    small = false,
    dirty = true;
  let terrain: Streets | undefined;
  if (!kix && !fuk)
    void surroundings()
      .then((result) => {
        terrain = result;
        dirty = true;
        changed();
      })
      .catch(() => {
        /* The operational chart still works without the street layer. */
      });
  const hits: Hit[] = [];
  const px = (a: number): number => w / 2 + (a - x) * scale,
    py = (b: number): number => h / 2 + (b - z) * scale;
  function line(
    c: CanvasRenderingContext2D,
    points: XY[],
    color: string,
    size: number,
    dash: number[] = [],
  ): void {
    c.beginPath();
    for (const [a, b] of points) c.lineTo(px(a), py(b));
    if (size === 0) {
      c.fillStyle = color;
      c.fill();
      return;
    }
    c.strokeStyle = color;
    c.lineWidth = size;
    c.setLineDash(dash);
    c.stroke();
    c.setLineDash([]);
  }
  function word(
    c: CanvasRenderingContext2D,
    t: string,
    a: number,
    b: number,
    s: number,
    color: string,
    stroke = true,
  ): void {
    c.font = '600 ' + s + 'px "Geist Variable",sans-serif';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    if (stroke) {
      c.lineJoin = 'round';
      c.strokeStyle = dark;
      c.lineWidth = 3;
      c.strokeText(t, a, b);
    }
    c.fillStyle = color;
    c.fillText(t, a, b);
  }
  function drawBase(): void {
    bg.clearRect(0, 0, w, h);
    if (!small) {
      const gradient = bg.createRadialGradient(w * 0.55, h * 0.44, 0, w * 0.55, h * 0.44, w * 0.69);
      gradient.addColorStop(0, '#1b3946');
      gradient.addColorStop(1, '#0a1928');
      bg.fillStyle = gradient;
      bg.fillRect(0, 0, w, h);
      const step = zoom > 2 ? 100 : 500;
      for (let n = -20000; n <= 20000; n += step) {
        if (px(n) >= 0 && px(n) < w)
          line(
            bg,
            [
              [n, -20000],
              [n, 20000],
            ],
            '#8fcbda17',
            1,
          );
        if (py(n) >= 0 && py(n) < h)
          line(
            bg,
            [
              [-20000, n],
              [20000, n],
            ],
            '#8fcbda17',
            1,
          );
      }
      for (const polygon of data.islands ?? []) line(bg, polygon, '#294353', 0);
      const kixRoads = (data as Airport & { roads?: [number, XY[]][] }).roads;
      if ((kix || fuk) && kixRoads) {
        bg.strokeStyle = '#7ea8b629';
        bg.beginPath();
        for (const [rw, path] of kixRoads) {
          if (rw < 7 && scale < 0.14) continue;
          bg.moveTo(px(path[0]![0]), py(path[0]![1]));
          for (const [a, b] of path) bg.lineTo(px(a), py(b));
        }
        bg.lineWidth = Math.max(0.8, scale * 5);
        bg.stroke();
      }
      if (terrain) {
        line(bg, terrain.park, '#48947526', 0);
        line(bg, terrain.river, '#5599bd82', Math.max(2, scale * 17));
        bg.strokeStyle = '#749ca326';
        for (const local of [true, false]) {
          if (local && scale < 0.125) continue;
          bg.beginPath();
          for (const [width, , path] of terrain.road) {
            if (width < 7 !== local) continue;
            bg.moveTo(px(path[0]![0]), py(path[0]![1]));
            for (const [a, b] of path) bg.lineTo(px(a), py(b));
          }
          bg.lineWidth = local ? 0.72 : Math.max(1.2, scale * 5);
          bg.stroke();
        }
        if (scale > 0.204) {
          word(bg, '千里川', px(52), py(362), 11, '#7eabbd');
          word(bg, '伊丹スカイパーク', px(1730), py(-266), 11, '#83aaac');
        }
      }
      for (const p of data.rail) line(bg, p, '#6fb1b450', 2);
      for (const p of data.parking) line(bg, p[1], '#7491a4', 1);
    }
    bg.lineJoin = 'round';
    bg.lineCap = 'round';
    for (const p of data.apron) line(bg, p, small ? '#7791a460' : '#344f64', 0);
    for (const [, p] of data.taxi)
      line(bg, p, small ? '#a4c3d187' : '#526e81', Math.max(1, scale * 25));
    if (!small && scale > 0.15) {
      for (const [, p] of data.taxi) line(bg, p, '#eed99888', Math.min(1, scale * 3));
      for (const [, p] of data.parking) line(bg, p, '#ebd291b5', 0.85);
    }
    for (const p of data.terminal) line(bg, p, '#92aebe', 0);
    for (const p of data.bridge) line(bg, p, '#b9ccda', Math.max(1, scale * 6));
    const southWest =
      (kix && game.day.wind[0] >= 150 && game.day.wind[0] <= 330) ||
      (fuk && game.day.wind[0] >= 80 && game.day.wind[0] <= 250);
    for (const strip of strips) {
      const { start, length, width, z: b, endName } = runways[strip];
      const X = px(start),
        Y = py(b),
        L = length * scale,
        W = Math.max(small ? 3 : 7, width * scale);
      if (!small)
        line(
          bg,
          southWest
            ? [
                [start + length, b],
                [start + length + 5000, b],
              ]
            : [
                [-5000, b],
                [start, b],
              ],
          '#a9d5e283',
          1.4,
          [9, 7],
        );
      bg.fillStyle = small ? '#bccfdf' : '#162333';
      bg.fillRect(X, Y - W / 2, L, W);
      if (!small) {
        bg.strokeStyle = '#bad4e3';
        bg.lineWidth = 1.4;
        bg.strokeRect(X, Y - W / 2, L, W);
        for (let i = 0; i < 8; i++) {
          bg.fillStyle = '#e8f5ff';
          for (const n of [X + 2, X + L - 2 - 28 * scale])
            bg.fillRect(n, Y - W * 0.43 + W * 0.11 * i, scale * 28, W * 0.065);
        }
        line(
          bg,
          [
            [start + 75, b],
            [start + length - 75, b],
          ],
          '#b6cfda',
          1,
          [7, 5],
        );
        const labelY = (kix || fuk) && strip === '32R' ? Y + W / 2 + 16 : Y - W / 2 - 17;
        word(bg, designator(strip), X + 4, labelY, 15, '#eff8ff');
        word(bg, endName, X + L - 8, labelY, 12, '#a0b9cc');
        if (scale > 0.15)
          word(bg, length.toLocaleString('en-US') + ' m', X + L * 0.5, Y, 10, '#cbdeea');
      }
    }
    if (!small) {
      for (const [name, a, b] of signs) {
        if (
          kix &&
          scale < 0.17 &&
          ![
            'A14',
            'A12',
            'A8',
            'A7',
            'A3',
            'A1',
            'P',
            'L',
            'R',
            'J4',
            'J3',
            'Y',
            'B14',
            'B8',
            'B6',
            'B1',
          ].includes(name)
        )
          continue;
        if (
          fuk &&
          scale < 0.19 &&
          !['E13', 'E10', 'E2', 'A5', 'A3', 'W10', 'W8', 'W1', 'B'].includes(name)
        )
          continue;
        if (
          !kix &&
          !fuk &&
          scale < 0.19 &&
          !['C1', 'W1', 'W2', 'W9', 'C4', 'C6', 'A3', 'B2'].includes(name)
        )
          continue;
        if (
          !kix &&
          !fuk &&
          scale < 0.37 &&
          ['C5', 'E1', 'E2', 'E3', 'E4', 'E5', 'E6', 'A1', 'A3', 'B4'].includes(name)
        )
          continue;
        if (
          kix &&
          scale < 0.28 &&
          [
            'A13',
            'A11',
            'A10',
            'A9',
            'A5',
            'E9',
            'E7',
            'E5',
            'E3',
            'E1',
            'S1',
            'B12',
            'B10',
            'B3',
          ].includes(name)
        )
          continue;
        word(bg, name, px(a), py(b), scale > 0.25 ? 11 : 9, '#f8da96');
      }
      for (const [id, [, stop]] of Object.entries(spots)) {
        if (scale > (kix || fuk ? 0.24 : 0.38))
          word(bg, id, px(stop[0]), py(stop[1] - 12), 10, '#c4e0ec');
      }
      if (scale > 0.12) {
        word(bg, 'TWR', px(tower[0]), py(tower[1] + 55), 11, '#72dfc6');
        word(
          bg,
          kix ? 'KANSAI' : fuk ? 'FUKUOKA' : 'ITAMI',
          px(kix ? 3176 : fuk ? 2450 : 2170),
          py(kix ? 1685 : fuk ? 682 : 782),
          12,
          '#f4faff',
        );
        if (fuk) {
          word(bg, '国際線ターミナル', px(1710), py(-348), 10, '#9ec4d4');
          if (scale > 0.16) word(bg, '国内線ターミナル', px(2450), py(625), 10, '#8fb8c8');
        }
        if (kix) {
          word(bg, '第2ターミナル', px(2510), py(695), 10, '#9ec4d4');
          if (scale > 0.16) {
            word(bg, '展望ホール', px(4555), py(1930), 10, '#8fb8c8');
            word(bg, '関西空港駅', px(3190), py(1485), 10, '#8fb8c8');
            word(bg, '連絡橋', px(4880), py(2920), 10, '#7ea8ba');
          }
        }
      }
      bg.fillStyle = '#76f1d7';
      bg.beginPath();
      bg.arc(px(tower[0]), py(tower[1]), 3.8, 0, Math.PI * 2);
      bg.fill();
      const meters = scale < 0.2 ? 500 : scale < 0.52 ? 250 : 100;
      const len = meters * scale;
      bg.fillStyle = '#96b0bf';
      bg.fillRect(24, h - 37, len, 1);
      for (const a of [24, 24 + len]) bg.fillRect(a, h - 41, 1, 6);
      word(bg, meters + ' m', 24 + len / 2, h - 50, 10, '#bfcede');
      bg.save();
      const footer = h - (w <= 670 ? 25 : 0);
      bg.translate(w - 35, footer - 53);
      bg.rotate(
        kix
          ? Math.atan2(0.6296, 0.7769)
          : fuk
            ? Math.atan2(0.868316, -0.496011)
            : Math.atan2(0.7041895, -0.710012),
      );
      bg.fillStyle = '#c1d5dc';
      bg.fill(new Path2D('M0 -15 6 8 0 5 -6 8Z'));
      bg.restore();
      word(bg, 'N', w - 21, footer - 35, 11, '#c1d5dc');
    }
    dirty = false;
  }
  function bound(): void {
    const clamp = (n: number, r: number): number => Math.min(r, Math.max(-r, n));
    x = cx + clamp(x - cx, (1 - 1 / zoom) * 2080);
    z = cz + clamp(z - cz, (1 - 1 / zoom) * (kix ? 1500 : fuk ? 1050 : 833));
    dirty = true;
    changed();
  }
  function changeZoom(factor: number, anchorX = w / 2, anchorY = h / 2): void {
    const old = zoom;
    zoom = Math.min(6, Math.max(1, zoom * factor));
    x += ((anchorX - w / 2) * (1 - old / zoom)) / scale;
    z += ((anchorY - h / 2) * (1 - old / zoom)) / scale;
    scale *= zoom / old;
    bound();
  }
  mapControls(canvas, {
    enabled: () => !small,
    zoom: changeZoom,
    pan: (a, b) => {
      x -= a / scale;
      z -= b / scale;
      bound();
    },
    tap: (u, v) => {
      const hit = hits.find((a) => Math.abs(u - a.x) <= a.w / 2 && Math.abs(v - a.y) <= a.h / 2);
      if (hit) choose(hit.p);
    },
  });
  function paint(selected: Plane | undefined, mini: boolean, preview?: Order): void {
    const width = canvas.clientWidth,
      height = canvas.clientHeight;
    if (!width || !height) return;
    const ratio = Math.min(devicePixelRatio, 2);
    if (width !== w || height !== h || small !== mini || ratio !== dpr) {
      w = width;
      h = height;
      dpr = ratio;
      small = mini;
      for (const c of [base, canvas]) {
        c.width = Math.round(w * dpr);
        c.height = Math.round(h * dpr);
        c.getContext('2d')!.scale(dpr, dpr);
      }
      if (mini) {
        x = cx;
        z = cz;
        zoom = 1;
      }
      dirty = true;
    }
    scale =
      Math.min(
        w / (kix ? 5700 : fuk ? 4100 : small ? 3720 : 4000),
        h / (kix ? 3200 : fuk ? 1650 : small ? 1210 : 1630),
      ) * zoom;
    if (dirty) drawBase();
    ctx.clearRect(0, 0, w, h);
    ctx.drawImage(base, 0, 0, w, h);
    hits.length = 0;
    const patrol = inspectionPose(game);
    if (patrol) {
      const nearRunway = runways[game.near];
      line(
        ctx,
        [
          [nearRunway.start, nearRunway.z],
          [nearRunway.start + nearRunway.length, nearRunway.z],
        ],
        red,
        small ? 2 : 5,
        [8, 6],
      );
    }
    if (selected && (preview || routeGuide(selected).length))
      line(
        ctx,
        routeGuide(selected, preview, game.alternateSpot(selected)),
        preview ? '#72e9df' : selected.arriving ? ice : gold,
        small ? 1.9 : preview ? 4.1 : 2.7,
        small ? [] : [7, 4],
      );
    const symbols = game.visible
      .map((p) => {
        const a = pose(p, game.time);
        return {
          p,
          a,
          X: Math.max(15, Math.min(w - 15, px(a.x))),
          Y: Math.max(15, Math.min(h - 15, py(a.z))),
        };
      })
      .sort((a, b) => Number(b.p === selected) - Number(a.p === selected));
    const tags: { x: number; y: number; w: number; h: number }[] = [];
    if (patrol) {
      const X = px(patrol.x),
        Y = py(patrol.z);
      ctx.save();
      ctx.translate(X, Y);
      ctx.rotate(-patrol.yaw);
      if (small) ctx.scale(0.62, 0.62);
      ctx.fillStyle = gold;
      ctx.strokeStyle = dark;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.roundRect(-5, -9, 10, 18, 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = dark;
      ctx.fillRect(-3, -6, 6, 4);
      ctx.restore();
      if (!small) {
        const tx = Math.max(44, Math.min(w - 44, X));
        word(ctx, designator(game.near) + ' 点検中', tx, Y + 23, 12, gold);
        tags.push({ x: tx, y: Y + 23, w: 83, h: 24 });
      }
    }
    if (!small) {
      for (const strip of strips) {
        const r = runways[strip];
        for (const a of [r.start, r.start + r.length])
          tags.push({
            x: px(a),
            y:
              py(r.z) + (kix && strip === '32R' ? 1 : -1) * (Math.max(7, r.width * scale) / 2 + 17),
            w: 40,
            h: 17,
          });
      }
      tags.push({ x: w / 2, y: 25, w, h: 60 });
    }
    for (const { p, a, X, Y } of symbols) {
      const active = p === selected,
        color = p.arriving ? ice : gold;
      if (!small) {
        const flying = ['inbound', 'final'].includes(p.phase);
        const label =
          p.id +
          (flying
            ? returning(p, game.time)
              ? '  GA'
              : '   ' + miles(p, game.time).toFixed(1) + ' NM'
            : '');
        const U = Math.min(13, Math.max(10, w / 79)),
          W = U * (flying ? 9.25 : 5.5),
          H = U + 12;
        let bx = 0,
          by = 0;
        for (let i = 0; i < 20; i++) {
          const dir = (a.z > 410 ? 1 : -1) * (i % 4 < 2 ? 1 : -1);
          bx = Math.min(w - W / 2 - 9, Math.max(W / 2 + 9, X + (i % 2 ? -1 : 1) * (W / 2 + 21)));
          by = Math.min(
            h - H / 2 - 8,
            Math.max(H / 2 + 12, Y + dir * (49 + Math.floor(i / 4) * 31)),
          );
          if (
            !tags.some(
              (t) =>
                Math.abs(t.x - bx) < (W + t.w) / 2 + 5 && Math.abs(t.y - by) < (H + t.h) / 2 + 3,
            ) &&
            !symbols.some((s) => Math.abs(s.X - bx) < W / 2 + 12 && Math.abs(s.Y - by) < H / 2 + 12)
          )
            break;
        }
        ctx.strokeStyle = color;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(X, Y);
        ctx.lineTo(bx, by);
        ctx.stroke();
        ctx.beginPath();
        ctx.roundRect(bx - W / 2, by - H / 2, W, H, 4);
        ctx.fillStyle = active ? color : dark;
        ctx.fill();
        ctx.stroke();
        word(ctx, label, bx, by + 1, U, active ? dark : color, false);
        const tag = { x: bx, y: by, w: W, h: H, p };
        tags.push(tag);
        hits.push(tag, { x: X, y: Y, w: 32, h: 32, p });
      }
      ctx.save();
      ctx.translate(X, Y);
      ctx.rotate(-a.yaw);
      if (small) ctx.scale(0.45, 0.45);
      ctx.strokeStyle = dark;
      ctx.lineWidth = 3;
      ctx.stroke(jet);
      ctx.fillStyle = color;
      ctx.fill(jet);
      if (active) {
        ctx.lineWidth = 1.4;
        ctx.strokeStyle = color;
        ctx.beginPath();
        ctx.arc(0, 0, 15, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.restore();
    }
  }
  return { paint, changeZoom };
}
