import {
  onAirportChange,
  kix,
  fuk,
  kixDays,
  kixRoutes,
  designator,
} from '../content/airports/kansai';
import { fukDays, fukRoutes, isFukInternationalCallsign } from '../content/airports/fukuoka';
/** Osaka Itami, northwesterly operations. This is a game, not a procedure database. */
import { approach, runways } from './flightpath';
import { apronAircraft, pose, spots } from './itami';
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
export let routes = kix ? kixRoutes : fuk ? fukRoutes : itmRoutes;
export let days = kix ? kixDays : fuk ? fukDays : itmDays;
onAirportChange(() => {
  days = kix ? kixDays : fuk ? fukDays : itmDays;
  routes = kix ? kixRoutes : fuk ? fukRoutes : itmRoutes;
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
  orbiting,
  orbitSeconds,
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
  climb: '初期上昇・移管待ち',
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
  clearance: 'デリバリー承認',
  push: 'プッシュバック許可',
  taxi: '地上走行許可',
  depart: '離陸許可',
  handoff: 'デパーチャーへ移管',
  turnLeft: '左旋回クライム',
  turnRight: '右旋回クライム',
  continue: '進入継続',
  slow: '減速 130 kt',
  resumeSpeed: '通常進入速度に戻す',
  clear: '着陸許可',
  park: '駐機場へ誘導',
  spotChange: '空きスポットへ変更',
  expedite: '早期離脱・横断を督促',
  groundHold: 'その場で待機',
  resumeGround: '走行を再開',
  orbit: '右360°旋回待機',
  around: '復行指示',
};
export function runway(s: Strip): string {
  if (kix || fuk) return runwayWords(designator(s));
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
export function fukEntryCode(p: Plane, entry: Entry = p.entry): string {
  if (p.strip === '32R') return entry === 'W2' ? 'E10' : 'E13';
  if (p.strip === '14L') return entry === 'W2' ? 'E4' : 'E2';
  if (p.strip === '32L') return entry === 'W2' ? 'W8' : 'W10';
  return entry === 'W2' ? 'W3' : 'W1';
}
export function taxiRoute(p: Plane): string {
  if (fuk) {
    const intl = p.spot >= 50;
    if (p.arriving) {
      if (!intl && physicalStrip(p.strip) === '32L') {
        const crossCode = p.strip === '32L' ? 'C2' : 'C8';
        return (p.perimeterBypass ? 'PERIM · A' : crossCode + ' · A') + ' · SPOT ' + p.spot;
      }
      return (physicalStrip(p.strip) === '32L' ? 'W3 · B' : 'E3 · A') + ' · SPOT ' + p.spot;
    }
    const code = fukEntryCode(p);
    if (physicalStrip(p.strip) === '32L') {
      return intl ? 'B · ' + code : 'A · C9 · B · ' + code;
    }
    return intl ? 'B · C9 · A · ' + code : 'A · ' + code;
  }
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
  const fukSouth = fuk && day.wind[0] >= 80 && day.wind[0] <= 250;
  const itmArrSpots = [7, 8, 13, 11, 9, 10, 12, 16, 20];
  const itmDepSpots = [15, 17, 14, 18, 19];
  const fukDomArr = [2, 4, 6, 8, 9, 11, 12, 24, 26, 28, 30];
  const fukDomDep = [14, 16, 18, 20, 22];
  const fukIntlArr = [50, 52, 54, 56];
  const fukIntlDep = [53, 57, 58];
  let fukDomA = 0,
    fukDomD = 0,
    fukIntA = 0,
    fukIntD = 0;
  const make =
    (arriving: boolean) =>
    (t: number, index: number): Plane => {
      const type = (arriving ? day.arrivals : day.departures)[index]!;
      const scheduled = arriving
        ? day.scheduledArrivals?.[index]
        : day.scheduledDepartures?.[index];
      const heavy = type === 'B788' || type === 'B77W';
      const entry =
        kix || fuk ? 'C1' : heavy ? 'W1' : type === 'B738' || type === 'A320' ? 'W2' : 'C1';
      const emergency = arriving
        ? day.emergencyArrivals?.find((item) => item.index === index)
        : undefined;
      const release = arriving ? Math.max(0, t - 300) : t;
      const pool = arriving ? routes.incoming : routes.out;
      const id =
        scheduled?.id ?? (arriving ? 'ANA' + (202 + index * 14) : 'JAL' + (103 + index * 18));
      const fukIntl = fuk && isFukInternationalCallsign(id);
      const spot = kix
        ? arriving
          ? 32 - (index % 14)
          : index <= 8
            ? 18 - index
            : 10 + ((index - 9) % 13)
        : fuk
          ? arriving
            ? fukIntl
              ? fukIntlArr[fukIntA++ % fukIntlArr.length]!
              : fukDomArr[fukDomA++ % fukDomArr.length]!
            : fukIntl
              ? fukIntlDep[fukIntD++ % fukIntlDep.length]!
              : fukDomDep[fukDomD++ % fukDomDep.length]!
          : arriving
            ? itmArrSpots[index % itmArrSpots.length]!
            : itmDepSpots[index % itmDepSpots.length]!;
      return {
        type,
        entry,
        spot,
        route: scheduled?.route ?? pool[index % pool.length]!,
        strip: kix
          ? arriving
            ? southWest
              ? '14R'
              : '32L'
            : southWest
              ? '14L'
              : '32R'
          : fuk
            ? arriving
              ? fukSouth
                ? '14R'
                : '32L'
              : fukSouth
                ? '14L'
                : '32R'
            : heavy || (!arriving && (type === 'B738' || type === 'A320'))
              ? '32L'
              : '32R',
        ...(!arriving
          ? {
              squawk: [
                ((index * 3 + 2) % 6) + 1,
                (index * 5 + 1) % 8,
                (index * 7 + 4) % 8,
                (index * 3 + 5) % 8,
              ].join(''),
              sid: kix
                ? ['KANSAI THREE', 'MAIKO FOUR', 'SHINODA TWO', 'TOMO THREE'][index % 4]!
                : fuk
                  ? ['FUKUOKA FOUR', 'IKI THREE', 'TSUSHIMA TWO', 'SAGA THREE'][index % 4]!
                  : ['IKOMA THREE', 'KOYA FOUR', 'MIHO TWO'][index % 3]!,
            }
          : {}),
        groundWait: 0,
        ...(emergency
          ? {
              emergency: {
                type: emergency.kind ?? ('fuel' as const),
                ...(emergency.kind === 'medical'
                  ? {}
                  : { fuelDeadline: release + (emergency.fuelMinutes ?? 8) * 60 }),
                personsOnBoard: emergency.personsOnBoard,
              },
            }
          : {}),
        heavy,
        changed: false,
        shiftedAt: -1000,
        id,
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

const ROUTE_ENGLISH: Readonly<Record<string, string>> = {
  東京羽田: 'Tokyo Haneda',
  成田: 'Tokyo Narita',
  新千歳: 'Sapporo Chitose',
  那覇: 'Okinawa Naha',
  福岡: 'Fukuoka',
  仙台: 'Sendai',
  大阪伊丹: 'Osaka Itami',
  名古屋中部: 'Nagoya Centrair',
  仁川: 'Seoul Incheon',
  釜山: 'Busan',
  台北: 'Taipei',
  香港: 'Hong Kong',
  上海: 'Shanghai',
  シンガポール: 'Singapore',
  バンコク: 'Bangkok',
  ハノイ: 'Hanoi',
  マニラ: 'Manila',
  セブ: 'Cebu',
  宮古島: 'Miyako',
  石垣: 'Ishigaki',
  宮崎: 'Miyazaki',
  鹿児島: 'Kagoshima',
  松山: 'Matsuyama',
  高知: 'Kochi',
  花巻: 'Hanamaki',
  熊本: 'Kumamoto',
  出雲: 'Izumo',
  五島福江: 'Goto Fukue',
  対馬: 'Tsushima',
  天草: 'Amakusa',
  ホノルル: 'Honolulu',
  パリ: 'Paris',
  ロンドン: 'London',
  ドバイ: 'Dubai',
  ドーハ: 'Doha',
  イスタンブール: 'Istanbul',
  チューリッヒ: 'Zurich',
};

function squawkWords(code: string): string {
  return code
    .split('')
    .map((d) => digits(Number(d)))
    .join(' ');
}

function headingWords(deg: number): string {
  const norm = ((Math.round(deg) % 360) + 360) % 360 || 360;
  return String(norm)
    .padStart(3, '0')
    .split('')
    .map((d) => digits(Number(d)))
    .join(' ');
}

function runwayMagneticHeading(s: Strip): number {
  return kix
    ? s === '32L' || s === '32R'
      ? 56
      : 236
    : fuk
      ? s === '32L' || s === '32R'
        ? 340
        : 160
      : s === '32L' || s === '32R'
        ? 320
        : 140;
}

function departureContactPhrase(): string {
  const station = kix ? 'Kansai' : fuk ? 'Fukuoka' : 'Osaka';
  const freq = kix
    ? 'one one niner decimal two'
    : fuk
      ? 'one one niner decimal six five'
      : 'one one niner decimal five';
  return station + ' Departure on ' + freq;
}

function phrase(p: Plane, o: Order): string {
  const name = runway(p.strip);
  const lane = 'Echo ' + digits(Number(entryLane(p)[1]));
  switch (o) {
    case 'clearance':
      return (
        'cleared to ' +
        (ROUTE_ENGLISH[p.route] ?? 'destination') +
        ' via ' +
        (p.sid ?? 'radar vectors').toLowerCase() +
        ' departure, climb five thousand feet, squawk ' +
        squawkWords(p.squawk ?? '2201')
      );
    case 'push':
      return kix
        ? 'pushback approved, facing southwest'
        : fuk
          ? p.spot >= 50
            ? 'pushback approved, facing east'
            : 'pushback approved, facing south'
          : 'pushback approved, facing southeast';
    case 'taxi':
    case 'far':
    case 'taxiW1':
    case 'taxiW2':
    case 'taxiC1':
      if (fuk && o === 'far' && p.arriving) {
        return (
          'taxi to spot ' +
          digits(p.spot) +
          ' via perimeter taxiway, hold clear of runway ' +
          runway(parallel(p.strip))
        );
      }
      if (fuk) {
        const code = fukEntryCode(p, o === 'taxiW2' ? 'W2' : p.entry);
        const word = (code.startsWith('E') ? 'Echo ' : 'Whiskey ') + digits(Number(code.slice(1)));
        const intl = p.spot >= 50;
        if (physicalStrip(p.strip) === '32L') {
          return (
            'taxi to holding point runway ' +
            name +
            (intl ? ' via Bravo, ' : ' via Alpha, Charlie niner, Bravo, ') +
            word
          );
        }
        return (
          'taxi to holding point runway ' +
          name +
          (intl ? ' via Bravo, Charlie niner, Alpha, ' : ' via Alpha, ') +
          word
        );
      }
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
      if (p.arriving) {
        const crossWay = fuk
          ? p.strip === '32L'
            ? 'Charlie two'
            : 'Charlie eight'
          : 'Charlie four';
        return 'cross runway ' + runway(parallel(p.strip)) + ' at ' + crossWay;
      }
      return 'taxi to holding point runway ' + name + ' via Charlie one, Bravo, ' + names[p.entry];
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
    case 'handoff':
      return 'contact ' + departureContactPhrase() + ', good day';
    case 'turnLeft':
    case 'turnRight': {
      const hdg = runwayMagneticHeading(p.strip) + (o === 'turnLeft' ? -30 : 30);
      return (
        (o === 'turnLeft' ? 'turn left' : 'turn right') +
        ' heading ' +
        headingWords(hdg) +
        ', continue climb five thousand feet'
      );
    }
    case 'continue':
      return 'continue approach';
    case 'slow':
      return 'reduce speed to one three zero knots';
    case 'resumeSpeed':
      return 'resume normal speed';
    case 'clear':
      return 'runway ' + name + ', cleared to land';
    case 'park':
      if (fuk)
        return (
          'taxi to spot ' +
          digits(p.spot) +
          ' via ' +
          (physicalStrip(p.strip) === '32L'
            ? p.spot < 40
              ? 'Alpha'
              : 'Whiskey three, Bravo'
            : 'Echo three, Alpha')
        );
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
    case 'spotChange':
      return 'stand change, expect spot ' + digits(p.spot);
    case 'expedite':
      return p.phase === 'land'
        ? 'expedite vacating runway ' + name
        : p.phase === 'lineup'
          ? 'expedite line up runway ' + name
          : 'expedite crossing runway ' + runway(p.arriving ? parallel(p.strip) : '32R');
    case 'groundHold':
      return 'stop immediately, hold position';
    case 'resumeGround':
      return 'continue taxiing';
    case 'orbit':
      return 'make right three sixty for spacing';
    case 'around':
      return 'go around, I say again, go around';
  }
}

export function readbackPhrase(p: Plane, o: Order): string {
  switch (o) {
    case 'clearance':
      return (
        'cleared to ' +
        (ROUTE_ENGLISH[p.route] ?? 'destination') +
        ' via ' +
        (p.sid ?? 'radar vectors').toLowerCase() +
        ' departure, five thousand feet, squawk ' +
        squawkWords(p.squawk ?? '2201')
      );
    case 'handoff':
      return 'contact ' + departureContactPhrase() + ', good day';
    case 'turnLeft':
    case 'turnRight':
      return (
        (o === 'turnLeft' ? 'left' : 'right') +
        ' heading ' +
        headingWords(runwayMagneticHeading(p.strip) + (o === 'turnLeft' ? -30 : 30))
      );
    case 'spotChange':
      return 'expect spot ' + digits(p.spot);
    case 'expedite':
      return p.phase === 'land'
        ? 'expediting vacating'
        : p.phase === 'lineup'
          ? 'expediting line up'
          : 'expediting crossing';
    case 'holdShort':
      return 'holding short of runway ' + runway(p.strip);
    case 'continue':
      return 'continuing approach';
    case 'orbit':
      return 'making right three sixty';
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
  const perimeterArrival = fuk && p.arriving && p.phase === 'returnWait' && o === 'far';
  const taxi = !perimeterArrival && ['taxi', 'far', 'taxiW1', 'taxiW2', 'taxiC1'].includes(o);
  if (!taxi && o !== 'park' && !perimeterArrival) return;
  const phase = taxi ? 'taxi' : 'park';
  const moving: Plane = {
    ...p,
    phase,
    start: time,
    end: time + timing[phase],
    ...(perimeterArrival ? { perimeterBypass: true } : {}),
    ...(taxi ? { entry: taxiEntry(p, o), taxiQueued: queueOccupied(planes, p) } : {}),
  };
  for (const q of planes) {
    if (q === p || q.release > time) continue;
    if (
      kix || fuk
        ? !['taxi', 'park', 'groundHold'].includes(q.phase)
        : q.phase !== (taxi ? 'park' : 'taxi')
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

function alternateSpot(planes: readonly Plane[], time: number, p: Plane): number | undefined {
  if (!p.arriving) return undefined;
  const candidates = fuk
    ? p.spot >= 50
      ? [50, 52, 53, 54, 56, 57, 58]
      : p.heavy
        ? [6, 8, 9, 11, 12]
        : [2, 4, 6, 8, 9, 11, 12, 14, 16, 18, 20, 22, 24, 26, 28, 30]
    : kix
      ? [10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32]
      : p.heavy
        ? [7, 8, 11, 13]
        : [7, 8, 10, 11, 12, 13, 16];
  const busy = new Set<number>(apronAircraft.map(([spot]) => spot));
  for (const q of planes) {
    if (q === p) continue;
    if (q.arriving || q.release > time || ['gate', 'push', 'ready'].includes(q.phase)) {
      busy.add(q.spot);
    }
  }
  const available = candidates.filter((s) => s !== p.spot && spots[s] && !busy.has(s));
  if (!available.length) return undefined;
  const higher = available.find((s) => s > p.spot);
  return higher ?? available[0];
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
          : p.heavy
            ? 'W1'
            : p.type === 'B738' || p.type === 'A320'
              ? 'W2'
              : 'C1';
}

/** Existing Itami policy, kept out of the shared state machine. */
export const itamiRules: EngineRules<Strip, Entry, Day> = {
  near: '32R',
  designator,
  runwayHeading: runwayMagneticHeading,
  physical: physicalStrip,
  parallel,
  reciprocal,
  makePlanes,
  approach: (p, t) => approach(p, t),
  phrase,
  labels,
  climbSeconds: timing.climb,
  alternateSpot,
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
    const fukNear: Strip = day.wind[0] >= 80 && day.wind[0] <= 250 ? '14L' : '32R';
    super(
      day,
      kix || fuk
        ? {
            ...itamiRules,
            near: kix ? kixNear : fukNear,
            readyOptions: (p) => {
              const canShort =
                !p.heavy && !(kix && p.strip === '14L' && spots[p.spot]![0][0] > 3800);
              return canShort
                ? ['taxi', 'taxiW2', 'change', 'reverse']
                : ['taxi', 'change', 'reverse'];
            },
            taxiEntry: (_p, o) => (o === 'taxiW2' ? 'W2' : 'C1'),
            queueOccupied: () => false,
            afterTaxi: () => 'hold',
            afterLand: (p) =>
              fuk && p.spot < 40 && physicalStrip(p.strip) === '32L' ? 'returnWait' : 'exit',
            returnWaitOptions: () => (fuk ? ['cross', 'far'] : ['cross']),
            crossingReason: (planes, p, time) =>
              fuk &&
              p.arriving &&
              planes.some(
                (a) =>
                  a !== p &&
                  a.spot < 40 &&
                  (a.phase === 'exit' ||
                    (a.phase === 'park' && !a.perimeterBypass && time - a.start < 32)),
              )
                ? '出口に先行機'
                : '',
            apronReason: (planes, time, p, o) => {
              if (o === 'push') {
                const px = spots[p.spot]![0][0];
                const sameSide = (q: Plane): boolean => !fuk || q.spot >= 50 === p.spot >= 50;
                const nearby = planes.find(
                  (q) =>
                    q !== p &&
                    sameSide(q) &&
                    (((q.phase === 'push' || q.phase === 'ready') &&
                      Math.abs(q.spot - p.spot) <= 2) ||
                      (['taxi', 'park', 'groundHold'].includes(q.phase) &&
                        q.release <= time &&
                        (kix ? pose(q, time).z < 1945 : true) &&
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
                  return (
                    sameHold.id +
                    ' が ' +
                    (fuk ? fukEntryCode(p, targetEntry) : kixEntryCode(p, targetEntry)) +
                    ' 待機位置を使用中'
                  );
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
