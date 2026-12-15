/** Osaka Itami, northwesterly operations. This is a game, not a procedure database. */
import {
  approach,
  circuitSeconds,
  finalSeconds,
  miles,
  normalSpeed,
  returnSeconds,
  runways,
  type Pose,
} from './flightpath';
export { miles } from './flightpath';
export type Strip = '32L' | '32R' | '14L' | '14R';
export const reciprocal = (s: Strip): Strip =>
  s === '32L' ? '14R' : s === '14R' ? '32L' : s === '32R' ? '14L' : '32R';
export const parallel = (s: Strip): Strip =>
  s.endsWith('L') ? (s.startsWith('32') ? '32R' : '14R') : s.startsWith('32') ? '32L' : '14L';
export const physicalStrip = (s: Strip): '32L' | '32R' =>
  s === '14R' ? '32L' : s === '14L' ? '32R' : s;
export type Aircraft = 'B738' | 'B788' | 'E170' | 'DH8D';
export type Entry = 'W1' | 'W2' | 'C1';
export const aircraft: Record<Aircraft, string> = {
  B738: 'B737-800',
  B788: 'B787-8',
  E170: 'E170',
  DH8D: 'DHC-8-Q400',
};
interface Day {
  title: string;
  hour: number;
  limit: number;
  out: number[];
  incoming: number[];
  brief: string;
  closure?: [number, number];
  wind: [number, number];
  departures: Aircraft[];
  arrivals: Aircraft[];
  reassign?: boolean;
  rain?: boolean;
  /** Fictional flights filed with the operator's own ICAO identifier. */
  jAirFlights?: number[];
}
export const days: Day[] = [
  {
    title: '伊丹の朝',
    hour: 7,
    limit: 1800,
    wind: [310, 5],
    out: [0, 460, 1050],
    incoming: [300, 920, 1500],
    departures: ['B738', 'E170', 'B738'],
    jAirFlights: [1],
    arrivals: ['DH8D', 'B738', 'B788'],
    brief:
      '北ターミナルから朝一番の便を送り出そう。到着便が8海里まで近づいたら着陸許可を忘れずに。',
  },
  {
    title: '交差する便',
    hour: 10,
    limit: 1800,
    wind: [330, 8],
    out: [0, 230, 680, 1100],
    incoming: [255, 585, 990, 1510],
    departures: ['E170', 'B738', 'B738', 'E170'],
    arrivals: ['B738', 'B788', 'B738', 'DH8D'],
    reassign: true,
    brief: '到着便と出発便が誘導路で交差します。滑走路の空き時間を見て、横断の順番を決めましょう。',
  },
  {
    title: '滑走路の点検',
    hour: 14,
    rain: true,
    limit: 1800,
    wind: [300, 11],
    out: [0, 180, 615, 980, 1230],
    incoming: [290, 630, 1050, 1530],
    departures: ['B738', 'E170', 'E170', 'B738', 'E170'],
    arrivals: ['DH8D', 'B738', 'B788', 'B738'],
    closure: [740, 855],
    reassign: true,
    brief:
      '雨の伊丹。14:12:20から32Rを1分55秒間点検します。レーダーで進入機を確認し、離陸の順番を決めよう。',
  },
  {
    title: '夕暮れのラッシュ',
    hour: 17,
    limit: 1800,
    wind: [340, 9],
    out: [0, 125, 460, 870, 1180],
    incoming: [240, 540, 950, 1540],
    departures: ['E170', 'B738', 'E170', 'B738', 'B738'],
    arrivals: ['B738', 'B788', 'DH8D', 'B788'],
    closure: [730, 830],
    reassign: true,
    brief: '夕方に9便が集中。17:12:10からの32R点検を見越し、進入機とC1の待機列をさばこう。',
  },
  {
    title: '大型機の出発',
    hour: 15,
    limit: 1800,
    wind: [320, 13],
    out: [0, 255, 660, 1060],
    incoming: [350, 615, 1020, 1470],
    departures: ['B788', 'B738', 'E170', 'B788'],
    arrivals: ['B738', 'B788', 'DH8D', 'B738'],
    reassign: true,
    brief: '787は32Lの端まで走行します。C1の通過と到着便の横断を組み合わせて地上待ちを短くしよう。',
  },
  {
    title: '薄暮の並行運用',
    hour: 18,
    limit: 1800,
    wind: [300, 12],
    out: [0, 145, 450, 865, 1210],
    incoming: [325, 535, 1090, 1490],
    departures: ['B788', 'E170', 'B788', 'B738', 'E170'],
    arrivals: ['B738', 'B788', 'B738', 'B788'],
    reassign: true,
    closure: [750, 885],
    brief:
      '18:12:30から32Rを2分15秒間閉鎖します。着陸先の変更は接地3分前まで。全便定刻を目指そう。',
  },
];
export type Phase =
  | 'crossWait'
  | 'crossOut'
  | 'bravo'
  | 'returnWait'
  | 'crossIn'
  | 'lineup'
  | 'lined'
  | 'gate'
  | 'push'
  | 'ready'
  | 'taxi'
  | 'taxiQueue'
  | 'taxiC1'
  | 'hold'
  | 'depart'
  | 'inbound'
  | 'final'
  | 'land'
  | 'exit'
  | 'park'
  | 'groundHold'
  | 'done';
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
export interface Plane {
  id: string;
  /** Radio identity as filed, independent of the displayed flight number. */
  radioCallsign?: string;
  operator?: 'JAL' | 'JLJ' | 'ANA' | 'AKX';
  type: Aircraft;
  spot: number;
  route: string;
  index: number;
  arriving: boolean;
  heavy: boolean;
  strip: Strip;
  entry: Entry;
  changed: boolean;
  shiftedAt: number;
  phase: Phase;
  release: number;
  eta: number;
  start: number;
  end: number;
  delay: boolean;
  slowed: boolean;
  continued: boolean;
  speed: number;
  missed: number;
  circuitStart?: Pose;
  circuitDuration?: number;
  pushEndedAt?: number;
  award?: number;
  delayReason?: string;
  groundWait: number;
  taxiQueued?: boolean;
  heldPhase?: Phase;
  heldProgress?: number;
}
export type Order =
  | 'far'
  | 'taxiW1'
  | 'taxiW2'
  | 'taxiC1'
  | 'cross'
  | 'change'
  | 'reverse'
  | 'lineup'
  | 'holdShort'
  | 'push'
  | 'taxi'
  | 'depart'
  | 'continue'
  | 'slow'
  | 'clear'
  | 'park'
  | 'groundHold'
  | 'resumeGround'
  | 'around';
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
  clear: '着陸許可',
  park: '駐機場へ誘導',
  groundHold: 'その場で待機',
  resumeGround: '走行を再開',
  around: '復行指示',
};
const actions: Partial<Record<Phase, Order[]>> = {
  gate: ['push'],
  ready: ['taxi'],
  hold: ['holdShort', 'depart', 'lineup'],
  taxiQueue: [],
  taxiC1: ['groundHold'],
  lined: ['depart'],
  crossWait: ['cross'],
  returnWait: ['cross'],
  inbound: ['clear', 'continue', 'slow'],
  final: ['around'],
  exit: ['park'],
  taxi: ['groundHold'],
  park: ['groundHold'],
  groundHold: ['resumeGround'],
};
export const timing = {
  push: 90,
  retract: 10,
  detach: 8,
  taxi: 150,
  taxiC1: 18,
  park: 130,
  cross: 35,
  lineup: 20,
  roll: 45,
  depart: 65,
  land: 55,
  deadline: 540,
  decision: 15,
  return: returnSeconds,
  circuit: circuitSeconds,
  spacing: 8,
} as const;
export const routes = {
  out: ['東京羽田', '福岡', '新千歳', '那覇', '仙台'],
  incoming: ['松山', '東京羽田', '新千歳', '福岡'],
};
export function duration(s: number): string {
  const t = Math.max(0, Math.ceil(s));
  return Math.floor(t / 60) + ':' + String(t % 60).padStart(2, '0');
}
export function returning(p: Plane, t: number): boolean {
  return p.phase === 'inbound' && t < p.missed + circuitDuration(p);
}
export function circuitDuration(p: Plane): number {
  return p.circuitDuration ?? timing.circuit;
}
export function onFinal(p: Plane, t: number): boolean {
  return !returning(p, t) && miles(p, t) <= 8 + 1e-8;
}
export function runway(s: Strip): string {
  const words: Record<string, string> = { '1': 'one', '2': 'two', '3': 'three', '4': 'four' };
  return words[s[0]!] + ' ' + words[s[1]!] + ' ' + (s.endsWith('L') ? 'left' : 'right');
}
export const groundStop: Phase[] = [
  'gate',
  'ready',
  'exit',
  'crossWait',
  'returnWait',
  'hold',
  'taxiQueue',
  'lined',
];
export function groundTime(p: Plane, time: number): number {
  return (
    p.groundWait +
    (groundStop.includes(p.phase) ? Math.max(0, time - Math.max(p.release, p.start)) : 0)
  );
}
const names = { W1: 'Whiskey one', W2: 'Whiskey two', C1: 'Charlie one' };
function digits(n: number): string {
  return String(n)
    .split('')
    .map(
      (d) =>
        ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'niner'][
          Number(d)
        ],
    )
    .join(' ');
}
export function entryLane(p: Plane): string {
  if (p.arriving) return p.spot < 9 ? 'E3' : 'E4';
  return p.spot === 14 ? 'E3' : p.spot === 15 ? 'E4' : 'E5';
}
export function taxiRoute(p: Plane): string {
  if (p.arriving)
    return (physicalStrip(p.strip) === '32L' ? 'W9 · C4' : 'C6') + ' · A · ' + entryLane(p);
  return entryLane(p) + ' · A · C1' + (p.entry === 'C1' ? '' : ' · B · ' + p.entry);
}
function runwayDuration(p: Plane, o: Order): number {
  return o === 'cross' ? timing.cross : p.phase === 'lined' ? timing.roll : timing.depart;
}
export class Tower {
  time = 0;
  points = 0;
  misses = 0;
  delays = 0;
  chain = 0;
  planes: Plane[];
  events: string[] = [];
  accident?: string;
  collisionCheck?: (plane: Plane, order: Order) => Plane | undefined;
  groundCollisionAt?: (time: number) => [Plane, Plane] | undefined;
  readonly near: Strip = '32R';
  constructor(readonly day: Day) {
    const make =
      (arriving: boolean) =>
      (t: number, index: number): Plane => {
        const type = (arriving ? day.arrivals : day.departures)[index]!;
        const heavy = type === 'B788';
        const entry = heavy ? 'W1' : type === 'B738' ? 'W2' : 'C1';
        const id = arriving ? 'ANA' + (202 + index * 14) : 'JAL' + (103 + index * 18);
        const operator = arriving
          ? type === 'DH8D'
            ? 'AKX'
            : 'ANA'
          : type === 'E170'
            ? 'JLJ'
            : 'JAL';
        const radioCallsign =
          operator === 'JLJ' && day.jAirFlights?.includes(index) ? id.replace('JAL', 'JLJ') : id;
        return {
          type,
          entry,
          spot: (arriving ? [7, 8, 13, 11] : [15, 17, 14, 18, 19])[index]!,
          route: (arriving ? routes.incoming : routes.out)[index]!,
          strip: heavy || (!arriving && type === 'B738') ? '32L' : '32R',
          groundWait: 0,
          heavy,
          changed: false,
          shiftedAt: -1000,
          id,
          operator,
          radioCallsign,
          index,
          arriving,
          phase: arriving ? 'inbound' : 'gate',
          release: arriving ? Math.max(0, t - 300) : t,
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
    this.planes = [...day.out.map(make(false)), ...day.incoming.map(make(true))].sort(
      (a, b) => a.release - b.release,
    );
  }
  // Keep the plane references held by the 3D fleet, chart, strips and controls.
  reset(): void {
    const initial = new Tower(this.day);
    this.time = this.chain = this.points = this.misses = this.delays = 0;
    delete this.accident;
    this.events.length = 0;
    this.planes.forEach((plane, i) => {
      delete plane.circuitStart;
      delete plane.circuitDuration;
      delete plane.taxiQueued;
      delete plane.heldPhase;
      delete plane.heldProgress;
      delete plane.pushEndedAt;
      delete plane.award;
      delete plane.delayReason;
      Object.assign(plane, initial.planes[i]);
    });
  }
  get visible(): Plane[] {
    return this.planes.filter((p) => this.time >= p.release && p.phase !== 'done');
  }
  get completed(): number {
    return this.planes.filter((p) => p.phase === 'done').length;
  }
  get finished(): boolean {
    return !!this.accident || this.time >= this.day.limit || this.completed === this.planes.length;
  }
  get stars(): number {
    return this.completed < this.planes.length ? 0 : this.misses ? 1 : this.delays ? 2 : 3;
  }
  occupied(strip: Strip): Plane | undefined {
    return this.planes.find((p) =>
      p.phase === 'crossIn' || p.phase === 'crossOut'
        ? strip === this.near
        : physicalStrip(p.strip) === physicalStrip(strip) &&
          ['land', 'depart', 'lined', 'lineup'].includes(p.phase),
    );
  }
  next(strip: Strip): Plane | undefined {
    return this.visible
      .filter(
        (p) =>
          p.arriving &&
          physicalStrip(p.strip) === physicalStrip(strip) &&
          ['inbound', 'final'].includes(p.phase),
      )
      .sort((a, b) => a.eta - b.eta)[0];
  }
  /** Surface wind belongs to the tower transmission. The pilot reads back
   * the runway and clearance, omitting the advisory wind. */
  instruction(p: Plane, o: Order): string {
    const line = this.phrase(p, o);
    const [heading, speed] = this.day.wind;
    const wind = 'wind ' + digits(heading) + ' at ' + digits(speed) + ' knots';
    if (o === 'depart') return wind + ', ' + line;
    if (o === 'clear') return line + ', ' + wind;
    if (o === 'continue') return 'runway ' + runway(p.strip) + ', ' + line + ', ' + wind;
    return line;
  }
  phrase(p: Plane, o: Order): string {
    const name = runway(p.strip);
    const lane = 'Echo ' + digits(Number(entryLane(p)[1]));
    switch (o) {
      case 'push':
        return 'pushback approved, facing southeast';
      case 'taxi':
      case 'far':
      case 'taxiW1':
      case 'taxiW2':
      case 'taxiC1':
        return physicalStrip(p.strip) === '32L' || p.taxiQueued
          ? 'taxi via ' + lane + ', Alpha, hold short of Charlie one'
          : 'taxi to holding point runway ' + name + ' via ' + lane + ', Alpha, Charlie one';
      case 'cross':
        return p.arriving
          ? 'cross runway ' + runway(parallel(p.strip)) + ' at Charlie four'
          : 'cross runway ' +
              runway(parallel(p.strip)) +
              ', taxi to holding point runway ' +
              name +
              ' via Bravo, ' +
              names[p.entry];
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
      case 'clear':
        return 'runway ' + name + ', cleared to land';
      case 'park':
        return 'taxi to spot ' + digits(p.spot) + ' via Alpha, ' + lane;
      case 'groundHold':
        return 'hold position';
      case 'resumeGround':
        return 'continue taxi';
      case 'around':
        return 'go around';
    }
  }
  risk(p: Plane, o: Order): string {
    if (!['cross', 'depart', 'lineup'].includes(o)) return '';
    const a = this.next(o === 'cross' ? this.near : p.strip);
    return a && a.eta < this.time + runwayDuration(p, o) + 15
      ? '注意　' + a.id + ' 接地まで' + Math.ceil(a.eta - this.time) + '秒。間隔が短くなります'
      : '';
  }
  private c1Occupied(except: Plane): boolean {
    return this.planes.some(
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
  inspection(start: number, duration: number): boolean {
    const c = this.day.closure;
    return !!c && start < c[1] && start + duration > c[0];
  }
  options(p: Plane): Order[] {
    if (p.phase === 'ready')
      return physicalStrip(p.strip) === '32R'
        ? ['taxi', 'taxiC1', 'change', 'reverse']
        : ['taxi', 'far', 'taxiW1', 'taxiW2', 'taxiC1', 'change', 'reverse'];
    if (p.phase === 'inbound' && !p.changed && p.eta - this.time >= 180)
      return ['clear', 'continue', 'slow', 'change', 'reverse'];
    return actions[p.phase] ?? [];
  }
  reason(p: Plane, o: Order): string {
    if (this.finished || this.time < p.release || !this.options(p).includes(o)) return '指示不可';
    const left = p.eta - this.time;
    if (returning(p, this.time)) return '復行経路を飛行中';
    if (o === 'continue' && p.continued) return '継続指示済み';
    if (o === 'slow' && (p.slowed || left < 100)) return p.slowed ? '減速済み' : '進入終盤';
    if (o === 'change' && p.arriving && left < 180) return '変更期限を超過';
    // Only one aircraft may be pushed into the common apron taxilane at a time.
    // Spot 14's lead-out intersects the inbound path to the central stands.
    if (o === 'push') {
      const ahead = this.planes.find(
        (q) =>
          q.phase === 'push' ||
          q.phase === 'ready' ||
          (q.phase === 'taxi' && this.time - q.start < 45 && q.spot >= p.spot) ||
          (p.spot === 14 && q.phase === 'park' && q.spot >= 11),
      );
      if (ahead) return ahead.id + ' が出発経路を使用中';
    }
    if (o === 'park' && p.spot >= 11) {
      const q = this.planes.find(
        (q) => q.spot === 14 && (q.phase === 'push' || q.phase === 'ready'),
      );
      if (q) return q.id + ' が駐機場付近で待機';
    }
    const strip = o === 'cross' ? this.near : p.strip;
    if (o === 'clear') {
      if (!onFinal(p, this.time)) return '8 NMで進入報告予定';
      if (physicalStrip(strip) === this.near && this.inspection(p.eta, timing.land))
        return '点検と重複';
    }
    if (o === 'cross' || o === 'depart' || o === 'lineup') {
      const d = runwayDuration(p, o);
      if (o === 'cross') {
        if (p.arriving && this.planes.some((a) => a.phase === 'exit' || a.phase === 'park'))
          return '出口に先行機';
        if (
          !p.arriving &&
          this.planes.some(
            (a) => a.phase === 'bravo' || (a.phase === 'hold' && physicalStrip(a.strip) === '32L'),
          )
        )
          return 'B誘導路に先行機';
      }
      if (physicalStrip(strip) === this.near && this.inspection(this.time, d)) return '点検と重複';
    }
    return '';
  }
  command(p: Plane, o: Order): boolean {
    if (this.reason(p, o)) return false;
    const crash = ['groundHold', 'resumeGround'].includes(o)
      ? undefined
      : this.collisionCheck?.(p, o);
    if (crash) {
      this.accident = p.id + ' と ' + crash.id + ' が滑走路上で交錯';
      this.events.push('事故　' + this.accident + '。勤務終了');
      return true;
    }
    switch (o) {
      case 'far':
      case 'taxi':
      case 'taxiW1':
      case 'taxiW2':
      case 'taxiC1':
        p.entry =
          physicalStrip(p.strip) === '32R'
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
        p.taxiQueued = this.c1Occupied(p);
        this.set(p, 'taxi', timing.taxi);
        break;
      case 'change': {
        const strip = parallel(p.strip);
        p.eta += (runways[strip].touchdown - runways[p.strip].touchdown) / (normalSpeed * p.speed);
        p.strip = strip;
        p.changed = true;
        p.shiftedAt = this.time;
        break;
      }
      case 'reverse':
        if (p.arriving) {
          p.circuitStart = approach(p, this.time);
          p.missed = this.time;
          p.circuitDuration = 800;
          p.eta = this.time + p.circuitDuration + finalSeconds;
          p.speed = 1;
          p.continued = false;
          p.slowed = false;
          p.delay = true;
          p.delayReason = '進入方向変更のため場周経路へ';
          p.shiftedAt = -1000;
          this.events.push(
            p.id +
              ' 進入方向変更。場周経路に入り、約 ' +
              duration(p.circuitDuration + finalSeconds) +
              ' 後に再進入予定',
          );
        }
        p.strip = reciprocal(p.strip);
        p.changed = true;
        p.shiftedAt = this.time;
        break;
      case 'holdShort':
        break;
      case 'cross':
        this.set(p, p.arriving ? 'crossIn' : 'crossOut', timing.cross);
        break;
      case 'lineup':
        this.set(p, 'lineup', timing.lineup);
        break;
      case 'continue':
        p.continued = true;
        break;
      case 'slow':
        p.slowed = true;
        p.speed = 130 / 144;
        p.eta = this.time + (p.eta - this.time) / p.speed;
        break;
      case 'clear':
        this.set(p, 'final', p.eta - this.time);
        break;
      case 'park':
        this.set(p, 'park', timing.park);
        break;
      case 'groundHold':
        p.heldPhase = p.phase;
        p.heldProgress = Math.max(0, Math.min(1, (this.time - p.start) / (p.end - p.start)));
        p.phase = 'groundHold';
        p.start = this.time;
        p.end = Number.POSITIVE_INFINITY;
        break;
      case 'resumeGround': {
        const phase = p.heldPhase ?? 'taxi';
        const progress = p.heldProgress ?? 0;
        const total =
          phase === 'park' ? timing.park : phase === 'taxiC1' ? timing.taxiC1 : timing.taxi;
        p.phase = phase;
        p.start = this.time - total * progress;
        p.end = this.time + total * (1 - progress);
        delete p.heldPhase;
        delete p.heldProgress;
        break;
      }
      case 'push':
        this.set(p, 'push', timing.push);
        p.pushEndedAt = p.end;
        break;
      case 'depart':
        this.set(p, 'depart', p.phase === 'lined' ? timing.roll : timing.depart);
        break;
      case 'around':
        this.goAround(p, '管制指示で復行');
        break;
    }
    return true;
  }
  private set(p: Plane, phase: Phase, d = 0): void {
    p.groundWait = groundTime(p, this.time);
    p.phase = phase;
    p.start = this.time;
    p.end = this.time + d;
  }
  private complete(p: Plane): void {
    this.set(p, 'done');
    const gain = p.delay ? 60 : 100 + 20 * Math.min(5, this.chain++);
    const bonus = p.delay ? 0 : Math.max(0, 30 - Math.round(p.groundWait / 10));
    p.award = gain + bonus;
    this.points += p.award;
    this.events.push(
      p.id + ' 完了　+' + p.award + ' pt　地上待ち ' + Math.round(p.groundWait) + '秒',
    );
  }
  private goAround(p: Plane, why: string): void {
    p.delayReason = why;
    p.circuitStart = approach(p, this.time);
    p.shiftedAt = -1000;
    p.missed = this.time;
    p.circuitDuration = timing.circuit;
    this.set(p, 'inbound');
    p.eta = this.time + timing.return;
    p.speed = 1;
    p.continued = false;
    p.slowed = false;
    p.delay = true;
    this.chain = 0;
    this.misses++;
    this.events.push(p.id + ' 復行　8分後に再着陸予定');
  }
  /** Bound an event jump by decisions, new radio reports, inspections and phase edges. */
  nextEvent(): number {
    const candidates = [this.day.limit, ...(this.day.closure ?? [])];
    for (const p of this.planes) {
      if (p.phase === 'done') continue;
      candidates.push(p.release, p.end);
      if (p.phase === 'taxi' && this.visible.some((a) => a.phase === 'gate' && p.spot >= a.spot))
        candidates.push(p.start + 45);
      if (p.phase === 'inbound') {
        candidates.push(
          p.missed + circuitDuration(p),
          p.eta - finalSeconds / p.speed,
          p.eta - 60,
          p.eta - timing.decision - 5,
          p.eta - timing.decision,
        );
      } else if (!p.arriving && !p.delay && p.phase !== 'depart')
        candidates.push(p.eta - 60, p.eta - 10);
    }
    const next = Math.min(...candidates.filter((t) => t > this.time + 0.001));
    return Math.min(next, this.day.limit);
  }
  advance(seconds: number): void {
    this.advanceTo(this.time + seconds);
  }
  advanceTo(at: number): void {
    const target = Math.min(at, this.day.limit);
    while (this.time < target && !this.finished) {
      const monitoringGround = this.planes.some(
        (p) => p.phase === 'taxi' || p.phase === 'taxiC1' || p.phase === 'park',
      );
      this.time = Math.min(
        target,
        ...(monitoringGround ? [this.time + 0.5] : []),
        ...this.planes.flatMap((p) =>
          [p.end, p.eta, p.phase === 'inbound' ? p.eta - timing.decision : 0].filter(
            (t) => t > this.time,
          ),
        ),
      );
      const collision = this.groundCollisionAt?.(this.time);
      if (collision) {
        this.accident = collision[0].id + ' と ' + collision[1].id + ' が誘導路上で接触';
        this.events.push('事故　' + this.accident + '。勤務終了');
        break;
      }
      for (const p of this.visible) {
        if (p.end <= this.time) {
          switch (p.phase) {
            case 'push':
              this.set(p, 'ready');
              break;
            case 'lineup':
              this.set(p, 'lined');
              break;
            case 'crossOut':
              this.set(p, 'bravo', p.entry === 'W1' ? 159 : 115);
              break;
            case 'bravo':
              this.set(p, 'hold');
              break;
            case 'crossIn':
              this.set(p, 'exit');
              break;
            case 'taxi':
              if (p.taxiQueued) {
                if (this.c1Occupied(p)) {
                  this.set(p, 'taxiQueue');
                  p.end = this.time + 5;
                } else {
                  p.taxiQueued = false;
                  this.set(p, 'taxiC1', timing.taxiC1);
                }
              } else this.set(p, physicalStrip(p.strip) === '32L' ? 'crossWait' : 'hold');
              break;
            case 'taxiQueue':
              if (!this.c1Occupied(p)) {
                p.taxiQueued = false;
                this.set(p, 'taxiC1', timing.taxiC1);
              } else p.end = this.time + 5;
              break;
            case 'taxiC1':
              this.set(p, physicalStrip(p.strip) === '32L' ? 'crossWait' : 'hold');
              break;
            case 'depart':
            case 'park':
              this.complete(p);
              break;
            case 'final':
              this.set(p, 'land', timing.land);
              break;
            case 'land':
              this.set(p, physicalStrip(p.strip) === '32L' ? 'returnWait' : 'exit');
              break;
          }
        }
        if (p.phase === 'inbound' && this.time >= p.eta - timing.decision) {
          this.goAround(
            p,
            this.inspection(this.time, timing.land) && physicalStrip(p.strip) === this.near
              ? '点検中に復行'
              : this.occupied(p.strip)
                ? '滑走路使用中に復行'
                : '許可なしで復行',
          );
        } else if (
          !p.arriving &&
          !['done', 'depart'].includes(p.phase) &&
          !p.delay &&
          this.time >= p.eta
        ) {
          p.delay = true;
          p.delayReason = labels[p.phase] + 'で遅延';
          this.delays++;
          this.chain = 0;
          this.events.push(p.id + ' 出発遅延');
        }
      }
    }
  }
}
