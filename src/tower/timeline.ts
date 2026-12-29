import { kix, designator } from '../content/airports/kansai';
import { timing, duration, reciprocal } from './operations';
import { physicalStrip, type Tower, type Plane, type Strip } from './operations';

/** Relative times keep the two runway tracks aligned at every simulation speed. */
export function timeline(
  root: HTMLElement,
  game: Tower,
  select: (plane: Plane) => void,
): () => void {
  const strips: Strip[] = ['32L', '32R'];
  root.innerHTML = '<div class="ticks"><b>現在</b><b>＋2分</b><b>＋4分</b><b>＋6分</b></div>';
  const tracks = new Map<Strip, HTMLElement>();
  const southWest = kix && game.day.wind[0] >= 150 && game.day.wind[0] <= 330;
  for (const strip of strips) {
    const row = document.createElement('div');
    row.className = 'track';
    const name = document.createElement('b');
    name.textContent = designator(southWest ? reciprocal(strip) : strip);
    const lane = document.createElement('div');
    row.append(name, lane);
    root.append(row);
    tracks.set(strip, lane);
  }
  function place(bar: HTMLElement, strip: Strip, start: number, end: number): void {
    const track = tracks.get(physicalStrip(strip))!;
    if (bar.parentElement !== track) track.append(bar);
    const lo = Math.max(0, start - game.time),
      hi = Math.min(360, end - game.time);
    bar.hidden = hi <= lo;
    if (bar.hidden) return;
    bar.dataset.edge = lo > 180 ? 'right' : 'left';
    bar.style.left = lo / 3.6 + '%';
    bar.style.width = (hi - lo) / 3.6 + '%';
  }
  const closed = document.createElement('span');
  closed.innerHTML = '<strong>点検</strong>';
  const bars = game.planes.map((p) => {
    const bar = document.createElement('button');
    bar.onclick = () => select(p);
    bar.innerHTML = `<strong><i></i><em>${p.id.replace(/\d+$/, '')}</em>${p.id.replace(/^\D+/, '')}</strong>`;
    return { p, bar, detail: bar.querySelector('i')! };
  });
  return () => {
    const c = game.activeClosure;
    if (c) place(closed, game.near, c[0], c[1]);
    for (const { p, bar, detail } of bars) {
      const crossing = p.phase === 'crossIn' || p.phase === 'crossOut';
      const arrival = p.phase === 'inbound' || p.phase === 'final';
      const waiting = p.phase === 'lineup' || p.phase === 'lined';
      if (!crossing && !arrival && !waiting && p.phase !== 'depart' && p.phase !== 'land') {
        bar.hidden = true;
        continue;
      }
      const start = arrival ? p.eta : p.start;
      const end = arrival ? p.eta + timing.land : waiting ? game.time + 360 : p.end;
      const strip = crossing ? game.near : p.strip;
      place(bar, strip, start, end);
      bar.disabled = game.time < p.release;
      const conflict =
        arrival &&
        ((strip === game.near && game.inspection(start, timing.land)) ||
          game.planes.some(
            (q) =>
              q !== p &&
              q.strip === strip &&
              ['inbound', 'final'].includes(q.phase) &&
              Math.abs(q.eta - start) < timing.land,
          ) ||
          (game.occupied(strip)?.end ?? 0) > start ||
          game.occupied(strip)?.phase === 'lined');
      bar.className = conflict
        ? 'conflict'
        : waiting
          ? 'waiting'
          : crossing
            ? 'cross'
            : p.phase === 'inbound'
              ? 'pending'
              : p.arriving
                ? 'arrival'
                : 'departure';
      const prefix = conflict ? '⚠ ' : crossing ? '横断 ' : waiting ? '待機 ' : '';
      const label = prefix + p.id;
      if (detail.textContent !== prefix) detail.textContent = prefix;
      bar.title =
        label +
        ' · ' +
        (arrival
          ? '接地まで ' + duration(start - game.time)
          : waiting
            ? '離陸許可待ち'
            : '残り ' + duration(end - game.time));
      bar.setAttribute('aria-label', designator(strip) + ' ' + bar.title);
    }
  };
}
