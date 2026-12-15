/** Shared tower simulation. Airport-specific decisions are supplied through EngineRules. */
import type { Aircraft } from '../content/aircraft/catalog';
import type { Pose } from './flightpath';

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
export interface PlaneState<S extends string, E extends string> {
  id: string;
  type: Aircraft;
  spot: number;
  route: string;
  index: number;
  arriving: boolean;
  heavy: boolean;
  strip: S;
  entry: E;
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

export interface EngineDay {
  limit: number;
  wind: [number, number];
  closure?: [number, number];
}

export interface EngineRules<S extends string, E extends string, D extends EngineDay> {
  near: S;
  crossingRunway?: (plane: PlaneState<S, E>) => S;
  physical: (strip: S) => string;
  parallel: (strip: S) => S | undefined;
  reciprocal: (strip: S) => S;
  makePlanes: (day: D) => PlaneState<S, E>[];
  approach: (plane: PlaneState<S, E>, time: number) => Pose;
  phrase: (plane: PlaneState<S, E>, order: Order) => string;
  labels: Readonly<Record<Phase, string>>;
  readyOptions: (plane: PlaneState<S, E>) => Order[];
  apronReason: (
    planes: readonly PlaneState<S, E>[],
    time: number,
    plane: PlaneState<S, E>,
    order: Order,
  ) => string;
  crossingReason: (planes: readonly PlaneState<S, E>[], plane: PlaneState<S, E>) => string;
  queueOccupied: (planes: readonly PlaneState<S, E>[], plane: PlaneState<S, E>) => boolean;
  taxiEntry: (plane: PlaneState<S, E>, order: Order) => E;
  afterTaxi: (plane: PlaneState<S, E>) => 'crossWait' | 'hold';
  afterLand: (plane: PlaneState<S, E>) => 'returnWait' | 'exit';
  crossOutDuration: (plane: PlaneState<S, E>) => number;
  changeSeconds: (plane: PlaneState<S, E>, strip: S) => number;
  nextGroundEvent: (
    plane: PlaneState<S, E>,
    visible: readonly PlaneState<S, E>[],
  ) => number | undefined;
}

type FlightState = PlaneState<string, string>;

export const normalSpeed = 1852 / 25;
export const finalSeconds = 8 * 25;
export const returnSeconds = 480;
export const circuitSeconds = returnSeconds - finalSeconds;

export function miles(p: FlightState, t: number): number {
  return Math.max(0, ((p.eta - t) * p.speed) / 25);
}

export function digits(n: number): string {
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

export function runwayWords(strip: string): string {
  const sides: Record<string, string> = { L: 'left', R: 'right', C: 'center' };
  const side = sides[strip.slice(2)];
  const number = strip
    .slice(0, 2)
    .split('')
    .map((digit) => digits(Number(digit)))
    .join(' ');
  return number + (side ? ' ' + side : '');
}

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
export function duration(s: number): string {
  const t = Math.max(0, Math.ceil(s));
  return Math.floor(t / 60) + ':' + String(t % 60).padStart(2, '0');
}
export function returning(p: FlightState, t: number): boolean {
  return p.phase === 'inbound' && t < p.missed + circuitDuration(p);
}
export function circuitDuration(p: FlightState): number {
  return p.circuitDuration ?? timing.circuit;
}
export function onFinal(p: FlightState, t: number): boolean {
  return !returning(p, t) && miles(p, t) <= 8 + 1e-8;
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
export function groundTime(p: FlightState, time: number): number {
  return (
    p.groundWait +
    (groundStop.includes(p.phase) ? Math.max(0, time - Math.max(p.release, p.start)) : 0)
  );
}
function runwayDuration(p: FlightState, o: Order): number {
  return o === 'cross' ? timing.cross : p.phase === 'lined' ? timing.roll : timing.depart;
}
export class TowerEngine<S extends string, E extends string, D extends EngineDay> {
  time = 0;
  points = 0;
  misses = 0;
  delays = 0;
  chain = 0;
  planes: PlaneState<S, E>[];
  events: string[] = [];
  accident?: string;
  collisionCheck?: (plane: PlaneState<S, E>, order: Order) => PlaneState<S, E> | undefined;
  groundCollisionAt?: (time: number) => [PlaneState<S, E>, PlaneState<S, E>] | undefined;
  get near(): S {
    return this.rules.near;
  }

  constructor(
    readonly day: D,
    readonly rules: EngineRules<S, E, D>,
  ) {
    this.planes = rules.makePlanes(day).sort((a, b) => a.release - b.release);
  }
  // Keep the plane references held by the 3D fleet, chart, strips and controls.
  reset(): void {
    const initial = this.rules.makePlanes(this.day).sort((a, b) => a.release - b.release);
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
      Object.assign(plane, initial[i]);
    });
  }
  get visible(): PlaneState<S, E>[] {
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
  occupied(strip: S): PlaneState<S, E> | undefined {
    return this.planes.find((p) =>
      p.phase === 'crossIn' || p.phase === 'crossOut'
        ? this.rules.physical(strip) === this.rules.physical(this.crossingRunway(p))
        : this.rules.physical(p.strip) === this.rules.physical(strip) &&
          ['land', 'depart', 'lined', 'lineup'].includes(p.phase),
    );
  }
  next(strip: S): PlaneState<S, E> | undefined {
    return this.visible
      .filter(
        (p) =>
          p.arriving &&
          this.rules.physical(p.strip) === this.rules.physical(strip) &&
          ['inbound', 'final'].includes(p.phase),
      )
      .sort((a, b) => a.eta - b.eta)[0];
  }
  /** Surface wind belongs to the tower transmission. The pilot reads back
   * the runway and clearance, omitting the advisory wind. */
  instruction(p: PlaneState<S, E>, o: Order): string {
    const line = this.phrase(p, o);
    const [heading, speed] = this.day.wind;
    const wind = 'wind ' + digits(heading) + ' at ' + digits(speed) + ' knots';
    if (o === 'depart') return wind + ', ' + line;
    if (o === 'clear') return line + ', ' + wind;
    if (o === 'continue') return 'runway ' + runwayWords(p.strip) + ', ' + line + ', ' + wind;
    return line;
  }
  phrase(p: PlaneState<S, E>, o: Order): string {
    return this.rules.phrase(p, o);
  }
  private crossingRunway(p: PlaneState<S, E>): S {
    return this.rules.crossingRunway?.(p) ?? this.near;
  }
  risk(p: PlaneState<S, E>, o: Order): string {
    if (!['cross', 'depart', 'lineup'].includes(o)) return '';
    const a = this.next(o === 'cross' ? this.crossingRunway(p) : p.strip);
    return a && a.eta < this.time + runwayDuration(p, o) + 15
      ? '注意　' + a.id + ' 接地まで' + Math.ceil(a.eta - this.time) + '秒。間隔が短くなります'
      : '';
  }
  private queueOccupied(except: PlaneState<S, E>): boolean {
    return this.rules.queueOccupied(this.planes, except);
  }
  inspection(start: number, duration: number): boolean {
    const c = this.day.closure;
    return !!c && start < c[1] && start + duration > c[0];
  }
  options(p: PlaneState<S, E>): Order[] {
    if (p.phase === 'ready') {
      const choices = this.rules.readyOptions(p);
      return choices.filter((o) => o !== 'change' || (!p.changed && this.rules.parallel(p.strip)));
    }
    if (p.phase === 'inbound' && !p.changed && p.eta - this.time >= 180) {
      const options: Order[] = ['clear', 'continue', 'slow'];
      if (this.rules.parallel(p.strip)) options.push('change');
      options.push('reverse');
      return options;
    }
    return actions[p.phase] ?? [];
  }
  reason(p: PlaneState<S, E>, o: Order): string {
    if (this.finished || this.time < p.release || !this.options(p).includes(o)) return '指示不可';
    const left = p.eta - this.time;
    if (returning(p, this.time)) return '復行経路を飛行中';
    if (o === 'continue' && p.continued) return '継続指示済み';
    if (o === 'slow' && (p.slowed || left < 100)) return p.slowed ? '減速済み' : '進入終盤';
    if (o === 'change' && p.arriving && left < 180) return '変更期限を超過';
    const apronReason = this.rules.apronReason(this.planes, this.time, p, o);
    if (apronReason) return apronReason;
    const strip = o === 'cross' ? this.crossingRunway(p) : p.strip;
    if (o === 'clear') {
      if (!onFinal(p, this.time)) return '8 NMで進入報告予定';
      if (
        this.rules.physical(strip) === this.rules.physical(this.near) &&
        this.inspection(p.eta, timing.land)
      )
        return '点検と重複';
    }
    if (o === 'cross' || o === 'depart' || o === 'lineup') {
      const d = runwayDuration(p, o);
      if (o === 'cross') {
        const crossingReason = this.rules.crossingReason(this.planes, p);
        if (crossingReason) return crossingReason;
      }
      if (
        this.rules.physical(strip) === this.rules.physical(this.near) &&
        this.inspection(this.time, d)
      )
        return '点検と重複';
    }
    return '';
  }
  command(p: PlaneState<S, E>, o: Order): boolean {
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
        p.entry = this.rules.taxiEntry(p, o);
        p.taxiQueued = this.queueOccupied(p);
        this.set(p, 'taxi', timing.taxi);
        break;
      case 'change': {
        const strip = this.rules.parallel(p.strip);
        if (!strip) return false;
        p.eta += this.rules.changeSeconds(p, strip);
        p.strip = strip;
        p.changed = true;
        p.shiftedAt = this.time;
        break;
      }
      case 'reverse':
        if (p.arriving) {
          p.circuitStart = this.rules.approach(p, this.time);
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
        p.strip = this.rules.reciprocal(p.strip);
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
  private set(p: PlaneState<S, E>, phase: Phase, d = 0): void {
    p.groundWait = groundTime(p, this.time);
    p.phase = phase;
    p.start = this.time;
    p.end = this.time + d;
  }
  private complete(p: PlaneState<S, E>): void {
    this.set(p, 'done');
    const gain = p.delay ? 60 : 100 + 20 * Math.min(5, this.chain++);
    const bonus = p.delay ? 0 : Math.max(0, 30 - Math.round(p.groundWait / 10));
    p.award = gain + bonus;
    this.points += p.award;
    this.events.push(
      p.id + ' 完了　+' + p.award + ' pt　地上待ち ' + Math.round(p.groundWait) + '秒',
    );
  }
  private goAround(p: PlaneState<S, E>, why: string): void {
    p.delayReason = why;
    p.circuitStart = this.rules.approach(p, this.time);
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
      const groundEvent = this.rules.nextGroundEvent(p, this.visible);
      if (groundEvent !== undefined) candidates.push(groundEvent);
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
              this.set(p, 'bravo', this.rules.crossOutDuration(p));
              break;
            case 'bravo':
              this.set(p, 'hold');
              break;
            case 'crossIn':
              this.set(p, 'exit');
              break;
            case 'taxi':
              if (p.taxiQueued) {
                if (this.queueOccupied(p)) {
                  this.set(p, 'taxiQueue');
                  p.end = this.time + 5;
                } else {
                  p.taxiQueued = false;
                  this.set(p, 'taxiC1', timing.taxiC1);
                }
              } else this.set(p, this.rules.afterTaxi(p));
              break;
            case 'taxiQueue':
              if (!this.queueOccupied(p)) {
                p.taxiQueued = false;
                this.set(p, 'taxiC1', timing.taxiC1);
              } else p.end = this.time + 5;
              break;
            case 'taxiC1':
              this.set(p, this.rules.afterTaxi(p));
              break;
            case 'depart':
            case 'park':
              this.complete(p);
              break;
            case 'final':
              this.set(p, 'land', timing.land);
              break;
            case 'land':
              this.set(p, this.rules.afterLand(p));
              break;
          }
        }
        if (p.phase === 'inbound' && this.time >= p.eta - timing.decision) {
          this.goAround(
            p,
            this.inspection(this.time, timing.land) &&
              this.rules.physical(p.strip) === this.rules.physical(this.near)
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
          p.delayReason = this.rules.labels[p.phase] + 'で遅延';
          this.delays++;
          this.chain = 0;
          this.events.push(p.id + ' 出発遅延');
        }
      }
    }
  }
}
