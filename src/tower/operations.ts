import { onAirportChange, kix, kixDays, kixRoutes, designator } from '../content/airports/kansai';
/** Osaka Itami, northwesterly operations. This is a game, not a procedure database. */
import { approach, runways } from './flightpath';
import { pose, spots } from './itami';
import { spans } from '../content/aircraft/catalog';
import { airConflict, groundConflict } from './collision';
import {
  TowerEngine,
  runwayWords,
  digits,
  normalSpeed,
  timing,
  type EngineRules,
  type Order,
  type Phase,
  type PlaneState,
} from './engine';
export { miles } from './flightpath';
import { runwayEnd, activeAirport } from '../content/airports';
import {
  routes as itmRoutes,
  days as itmDays,
  type Day,
  type Entry,
  type Strip,
} from '../content/airports/rjoo';
export let routes = kix ? kixRoutes : itmRoutes;
export let days = kix ? kixDays : itmDays;
onAirportChange(() => {
  days = kix ? kixDays : itmDays;
  routes = kix ? kixRoutes : itmRoutes;
});
export { type Entry, type Strip } from '../content/airports/rjoo';
export { aircraft, type Aircraft } from '../content/aircraft/catalog';

export const reciprocal = (s: Strip): Strip => runwayEnd(activeAirport, s).reciprocal as Strip;
export const parallel = (s: Strip): Strip => runwayEnd(activeAirport, s).parallel as Strip;
export const physicalStrip = (s: Strip): '32L' | '32R' =>
  runwayEnd(activeAirport, s).physicalId as '32L' | '32R';
export type Plane = PlaneState<Strip, Entry>;
export type { Order, Phase } from './engine';
export {
  circuitDuration,
  duration,
  groundStop,
  groundTime,
  stopping,
  taxiDuration,
  taxiMotion,
  onFinal,
  returning,
  timing,
} from './engine';

export const labels: Record<Phase, string> = {
  crossWait: 'C1 手前で待機',
  crossOut: 'C1 通過中',
  bravo: 'B 誘導路を走行中',
  returnWait: '32R 横断待ち',
  crossIn: '32R 横断中',
  lineup: '滑走路へ進入中',
  lined: '滑走路上で待機',
  gate: '出発準備完了',
  push: 'プッシュバック中',
  ready: '地上走行待ち',
  taxi: '地上走行中',
  taxiQueue: 'C1 手前で待機',
  taxiC1: 'C1 へ進行中',
  hold: '滑走路手前',
  depart: '離陸滑走中',
  inbound: '進入中',
  final: '着陸許可済み',
  land: '着陸滑走中',
  exit: '誘導待ち',
  park: '駐機場へ走行中',
  groundHold: 'その場で待機',
  done: '完了',
};
export const orders: Record<Order, string> = {
  far: 'W1 経由で誘導',
  taxiW1: 'W1 経由で地上走行',
  taxiW2: 'W2 経由で地上走行',
  taxiC1: 'C1 経由で地上走行',
  cross: '32R 横断許可',
  change: '滑走路変更',
  reverse: '滑走路の向き変更',
  lineup: '進入待機',
  holdShort: '滑走路手前で待機',
  push: 'プッシュバック許可',
  taxi: '地上走行許可',
  depart: '離陸許可',
  continue: '進入継続',
  slow: '減速 130 kt',
  resumeSpeed: '通常進入速度に戻す',
  clear: '着陸許可',
  park: '駐機場へ誘導',
  groundHold: 'その場で待機',
  resumeGround: '走行を再開',
  around: '復行指示',
};
export function runway(s: Strip): string {
  if (kix) return runwayWords(designator(s));
  const words: Record<string, string> = { '1': 'one', '2': 'two', '3': 'three', '4': 'four' };
  return words[s[0]!] + ' ' + words[s[1]!] + ' ' + (s.endsWith('L') ? 'left' : 'right');
}
const names = { W1: 'Whiskey one', W2: 'Whiskey two', C1: 'Charlie one' };
export function entryLane(p: Plane): string {
  if (p.arriving) return p.spot <= 10 ? 'E3' : p.spot >= 16 ? 'E5' : 'E4';
  return p.spot === 14 ? 'E3' : p.spot === 15 ? 'E4' : 'E5';
}
export function kixEntryCode(p: Plane, entry: Entry = p.entry): string {
  if (p.strip === '32R') return entry === 'W2' ? 'A12' : 'A14';
  if (p.strip === '14L') return entry === 'W2' ? 'A3' : 'A1';
  if (p.strip === '32L') return entry === 'W2' ? 'B12' : 'B14';
  return entry === 'W2' ? 'B3' : 'B1';
}
export function taxiRoute(p: Plane): string {
  if (kix) {
    if (p.arriving)
      return (
        (physicalStrip(p.strip) === '32L' ? 'Y · J4 · L · R' : 'P · L · R') + ' · SPOT ' + p.spot
      );
    const code = kixEntryCode(p);
    if (physicalStrip(p.strip) === '32L') return 'R · U · J3 · Y · ' + code;
    return runways[p.strip].direction === 1
      ? 'R · L · P · ' + code
      : 'L · ' + (code === 'A3' ? 'A3' : 'J1 · A1');
  }
  if (p.arriving)
    return (physicalStrip(p.strip) === '32L' ? 'W9 · C4' : 'C6') + ' · A · ' + entryLane(p);
  return entryLane(p) + ' · A · C1' + (p.entry === 'C1' ? '' : ' · B · ' + p.entry);
}

function makePlanes(day: Day): Plane[] {
  const southWest = kix && day.wind[0] >= 150 && day.wind[0] <= 330;
  const make =
    (arriving: boolean) =>
    (t: number, index: number): Plane => {
      const type = (arriving ? day.arrivals : day.departures)[index]!;
      const scheduled = arriving
        ? day.scheduledArrivals?.[index]
        : day.scheduledDepartures?.[index];
      const heavy = type === 'B788';
      const entry = kix ? 'C1' : heavy ? 'W1' : type === 'B738' ? 'W2' : 'C1';
      const emergency = arriving
        ? day.emergencyArrivals?.find((item) => item.index === index)
        : undefined;
      const release = arriving ? Math.max(0, t - 300) : t;
      const pool = arriving ? routes.incoming : routes.out;
      return {
        type,
        entry,
        spot: kix
          ? arriving
            ? 32 - (index % 14)
            : index <= 8
              ? 18 - index
              : 19 + ((index - 9) % 4)
          : (arriving ? [7, 8, 13, 11, 9, 10, 12, 16, 20] : [15, 17, 14, 18, 19])[index]!,
        route: scheduled?.route ?? pool[index % pool.length]!,
        strip: kix
          ? arriving
            ? southWest
              ? '14R'
              : '32L'
            : southWest
              ? '14L'
              : '32R'
          : heavy || (!arriving && type === 'B738')
            ? '32L'
            : '32R',
        groundWait: 0,
        ...(emergency
          ? {
              emergency: {
                type: 'fuel' as const,
                fuelDeadline: release + emergency.fuelMinutes * 60,
                personsOnBoard: emergency.personsOnBoard,
              },
            }
          : {}),
        heavy,
        changed: false,
        shiftedAt: -1000,
        id: scheduled?.id ?? (arriving ? 'ANA' + (202 + index * 14) : 'JAL' + (103 + index * 18)),
        index,
        arriving,
        phase: arriving ? 'inbound' : 'gate',
        release,
        eta: arriving ? t : t + timing.deadline,
        start: 0,
        end: 0,
        delay: false,
        slowed: false,
        continued: false,
        speed: 1,
        missed: -1000,
      };
    };
  return [...day.out.map(make(false)), ...day.incoming.map(make(true))].sort(
    (a, b) => a.release - b.release,
  );
}

function phrase(p: Plane, o: Order): string {
  const name = runway(p.strip);
  const lane = 'Echo ' + digits(Number(entryLane(p)[1]));
  switch (o) {
    case 'push':
      return kix ? 'pushback approved, facing southwest' : 'pushback approved, facing southeast';
    case 'taxi':
    case 'far':
    case 'taxiW1':
    case 'taxiW2':
    case 'taxiC1':
      if (kix) {
        const code = kixEntryCode(p);
        const num = digits(Number(code.slice(1)));
        if (physicalStrip(p.strip) === '32L')
          return (
            'taxi to holding point runway ' +
            name +
            ' via Romeo, Uniform, Juliet three, Yankee, Bravo ' +
            num
          );
        return (
          'taxi to holding point runway ' +
          name +
          (runways[p.strip].direction === 1
            ? ' via Romeo, Lima, Papa, Alpha ' + num
            : code === 'A3'
              ? ' via Lima, Alpha three'
              : ' via Lima, Juliet one, Alpha one')
        );
      }
      return physicalStrip(p.strip) === '32L' || p.taxiQueued
        ? 'taxi via ' + lane + ', Alpha, hold short of Charlie one'
        : 'taxi to holding point runway ' + name + ' via ' + lane + ', Alpha, Charlie one';
    case 'cross':
      return p.arriving
        ? 'cross runway ' + runway(parallel(p.strip)) + ' at Charlie four'
        : 'taxi to holding point runway ' + name + ' via Charlie one, Bravo, ' + names[p.entry];
    case 'change':
      return 'expect runway ' + name;
    case 'reverse':
      return (p.arriving ? 'go around, ' : '') + 'expect runway ' + name;
    case 'holdShort':
      return 'hold short of runway ' + name;
    case 'lineup':
      return 'runway ' + name + ', line up and wait';
    case 'depart':
      return 'runway ' + name + ', cleared for takeoff';
    case 'continue':
      return 'continue approach';
    case 'slow':
      return 'reduce speed to one three zero knots';
    case 'resumeSpeed':
      return 'resume normal speed';
    case 'clear':
      return 'runway ' + name + ', cleared to land';
    case 'park':
      if (kix)
        return (
          'taxi to spot ' +
          digits(p.spot) +
          ' via ' +
          (physicalStrip(p.strip) === '32L'
            ? 'Yankee, Juliet four, Lima, Romeo'
            : 'Papa, Lima, Romeo')
        );
      return 'taxi to spot ' + digits(p.spot) + ' via Alpha, ' + lane;
    case 'groundHold':
      return 'stop immediately, hold position';
    case 'resumeGround':
      return 'continue taxiing';
    case 'around':
      return 'go around, I say again, go around';
  }
}

export function readbackPhrase(p: Plane, o: Order): string {
  switch (o) {
    case 'holdShort':
      return 'holding short of runway ' + runway(p.strip);
    case 'continue':
      return 'continuing approach';
    case 'around':
      return 'going around';
    case 'slow':
      return 'reducing to one three zero knots';
    case 'resumeSpeed':
      return 'resuming normal speed';
    default:
      return phrase(p, o);
  }
}

function queueOccupied(planes: readonly Plane[], except: Plane): boolean {
  return planes.some(
    (p) =>
      p !== except &&
      (p.phase === 'crossWait' ||
        p.phase === 'crossOut' ||
        p.phase === 'taxiQueue' ||
        p.phase === 'taxiC1' ||
        (p.phase === 'taxi' && p.taxiQueued) ||
        (p.phase === 'hold' && p.entry === 'C1')),
  );
}

// The apron connectors are shared by arrivals and departures. Predict the
// actual animated routes before authorizing a conflicting movement, rather
// than relying on a stand-number heuristic or waiting for contact.
function apronRouteConflict(
  planes: readonly Plane[],
  time: number,
  p: Plane,
  o: Order,
): Plane | undefined {
  const taxi = ['taxi', 'far', 'taxiW1', 'taxiW2', 'taxiC1'].includes(o);
  if (!taxi && o !== 'park') return;
  const phase = taxi ? 'taxi' : 'park';
  const moving: Plane = {
    ...p,
    phase,
    start: time,
    end: time + timing[phase],
    ...(taxi ? { entry: taxiEntry(p, o), taxiQueued: queueOccupied(planes, p) } : {}),
  };
  for (const q of planes) {
    if (q === p || q.release > time) continue;
    if (
      kix ? !['taxi', 'park', 'groundHold'].includes(q.phase) : q.phase !== (taxi ? 'park' : 'taxi')
    )
      continue;
    const clearance = (spans[p.type] + spans[q.type]) / 2 + 8;
    const end = Math.max(moving.end, q.end);
    for (let t = time; t <= end; t += 0.5) {
      const a = pose(moving, t);
      const b = pose(q, t);
      if (Math.hypot(a.x - b.x, a.z - b.z) < clearance) return q;
    }
  }
  return undefined;
}

function apronReason(planes: readonly Plane[], time: number, p: Plane, o: Order): string {
  // Only one aircraft may be pushed into the common apron taxilane at a time.
  // Spot 14's lead-out intersects the inbound path to the central stands.
  if (o === 'push') {
    const ahead = planes.find(
      (q) =>
        q.phase === 'push' ||
        q.phase === 'ready' ||
        (q.phase === 'taxi' && time - q.start < 45 && q.spot >= p.spot) ||
        (p.spot === 14 && q.phase === 'park' && q.spot >= 11),
    );
    if (ahead) return ahead.id + ' が出発経路を使用中';
  }
  if (o === 'park' && p.spot >= 11) {
    const q = planes.find((q) => q.spot === 14 && (q.phase === 'push' || q.phase === 'ready'));
    if (q) return q.id + ' が駐機場付近で待機';
  }
  const conflict = apronRouteConflict(planes, time, p, o);
  if (conflict) return conflict.id + ' と地上走行経路が交錯';
  return '';
}

function crossingReason(planes: readonly Plane[], p: Plane): string {
  if (p.arriving && planes.some((a) => a.phase === 'exit' || a.phase === 'park'))
    return '出口に先行機';
  if (
    !p.arriving &&
    planes.some(
      (a) => a.phase === 'bravo' || (a.phase === 'hold' && physicalStrip(a.strip) === '32L'),
    )
  )
    return 'B誘導路に先行機';
  return '';
}

function taxiEntry(p: Plane, o: Order): Entry {
  return physicalStrip(p.strip) === '32R'
    ? 'C1'
    : o === 'far' || o === 'taxiW1'
      ? 'W1'
      : o === 'taxiW2'
        ? 'W2'
        : o === 'taxiC1'
          ? 'C1'
          : p.type === 'B738'
            ? 'W2'
            : 'C1';
}

/** Existing Itami policy, kept out of the shared state machine. */
export const itamiRules: EngineRules<Strip, Entry, Day> = {
  near: '32R',
  designator,
  physical: physicalStrip,
  parallel,
  reciprocal,
  makePlanes,
  approach: (p, t) => approach(p, t),
  phrase,
  labels,
  readyOptions: (p) =>
    physicalStrip(p.strip) === '32R'
      ? ['taxi', 'taxiC1', 'change', 'reverse']
      : ['taxi', 'far', 'taxiW1', 'taxiW2', 'taxiC1', 'change', 'reverse'],
  apronReason,
  crossingReason,
  queueOccupied,
  taxiEntry,
  afterTaxi: (p) => (physicalStrip(p.strip) === '32L' ? 'crossWait' : 'hold'),
  afterLand: (p) => (physicalStrip(p.strip) === '32L' ? 'returnWait' : 'exit'),
  crossOutDuration: (p) => (p.entry === 'W1' ? 159 : 115),
  changeSeconds: (p, strip) =>
    (runways[strip].touchdown - runways[p.strip].touchdown) / (normalSpeed * p.speed),
  nextGroundEvent: (p, visible) =>
    p.phase === 'taxi' && visible.some((a) => a.phase === 'gate' && p.spot >= a.spot)
      ? p.start + 45
      : undefined,
};

/** Backward-compatible constructor for the existing 3D tower. */
export class Tower extends TowerEngine<Strip, Entry, Day> {
  constructor(day: Day) {
    const kixNear: Strip = day.wind[0] >= 150 && day.wind[0] <= 330 ? '14L' : '32R';
    super(
      day,
      kix
        ? {
            ...itamiRules,
            near: kixNear,
            readyOptions: (p) => {
              const canShort = !p.heavy && !(p.strip === '14L' && spots[p.spot]![0][0] > 3800);
              return canShort
                ? ['taxi', 'taxiW2', 'change', 'reverse']
                : ['taxi', 'change', 'reverse'];
            },
            taxiEntry: (_p, o) => (o === 'taxiW2' ? 'W2' : 'C1'),
            queueOccupied: () => false,
            afterTaxi: () => 'hold',
            afterLand: () => 'exit',
            apronReason: (planes, time, p, o) => {
              if (o === 'push') {
                const px = spots[p.spot]![0][0];
                const nearby = planes.find(
                  (q) =>
                    q !== p &&
                    (((q.phase === 'push' || q.phase === 'ready') &&
                      Math.abs(q.spot - p.spot) <= 2) ||
                      (['taxi', 'park', 'groundHold'].includes(q.phase) &&
                        q.release <= time &&
                        pose(q, time).z < 1945 &&
                        Math.abs(pose(q, time).x - px) < 92)),
                );
                if (nearby) return nearby.id + ' がエプロン誘導路を使用中';
              }
              if (o === 'taxi' || o === 'taxiW2') {
                const targetEntry: Entry = o === 'taxiW2' ? 'W2' : 'C1';
                const sameHold = planes.find(
                  (q) =>
                    q !== p &&
                    !q.arriving &&
                    q.strip === p.strip &&
                    q.entry === targetEntry &&
                    ['taxi', 'groundHold', 'hold', 'lineup'].includes(q.phase),
                );
                if (sameHold)
                  return sameHold.id + ' が ' + kixEntryCode(p, targetEntry) + ' 待機位置を使用中';
              }
              if (
                o === 'park' &&
                planes.some(
                  (q) =>
                    q !== p &&
                    q.arriving &&
                    q.strip === p.strip &&
                    (q.phase === 'groundHold' || (q.phase === 'park' && time - q.start < 32)),
                )
              )
                return '先行機が離脱中';
              const conflict = apronRouteConflict(planes, time, p, o);
              return conflict ? conflict.id + ' と地上走行経路が交錯' : '';
            },
          }
        : itamiRules,
    );
    this.airCollisionDuring = (from, to) => airConflict(this, from, to);
    this.groundCollisionAt = (time) => groundConflict(this, time);
  }
}
