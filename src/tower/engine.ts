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
  | 'climb'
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
  emergency?: {
    type: 'fuel' | 'medical';
    fuelDeadline?: number;
    personsOnBoard: number;
  };
  orbitStart?: number;
  orbitPose?: Pose;
  taxiQueued?: boolean;
  heldPhase?: Phase;
  heldProgress?: number;
  heldRate?: number;
  groundResume?: { at: number; elapsed: number; ramp: number };
  speedUpAt?: number;
  squawk?: string;
  sid?: string;
  clearedDelivery?: boolean;
  expedited?: boolean;
  expediteAt?: number;
  expediteEnd?: number;
  climbStart?: number;
  climbTurn?: -1 | 0 | 1;
  climbTurnAt?: number;
  perimeterBypass?: boolean;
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
  | 'clearance'
  | 'push'
  | 'taxi'
  | 'depart'
  | 'handoff'
  | 'turnLeft'
  | 'turnRight'
  | 'continue'
  | 'slow'
  | 'resumeSpeed'
  | 'clear'
  | 'park'
  | 'spotChange'
  | 'expedite'
  | 'groundHold'
  | 'resumeGround'
  | 'orbit'
  | 'around';

export interface EngineDay {
  limit: number;
  endless?: boolean;
  wind: [number, number];
  closure?: [number, number];
  birdStrike?: [number, number];
  windShift?: {
    at: number;
    wind: [number, number];
  };
}

export interface EngineRules<S extends string, E extends string, D extends EngineDay> {
  near: S;
  designator?: (s: S) => string;
  runwayHeading?: (s: S) => number;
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
  crossingReason: (
    planes: readonly PlaneState<S, E>[],
    plane: PlaneState<S, E>,
    time: number,
  ) => string;
  queueOccupied: (planes: readonly PlaneState<S, E>[], plane: PlaneState<S, E>) => boolean;
  taxiEntry: (plane: PlaneState<S, E>, order: Order) => E;
  afterTaxi: (plane: PlaneState<S, E>) => 'crossWait' | 'hold';
  afterLand: (plane: PlaneState<S, E>) => 'returnWait' | 'exit';
  climbSeconds?: number;
  returnWaitOptions?: (plane: PlaneState<S, E>) => Order[];
  alternateSpot?: (
    planes: readonly PlaneState<S, E>[],
    time: number,
    plane: PlaneState<S, E>,
  ) => number | undefined;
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
export const orbitSeconds = 120;
export const wakeSeparationSeconds = 72;

const reducedApproachSpeed = 130 / 144;
const approachSpeedRamp = 8;

function speedRampLeft(p: FlightState, time: number): number {
  return p.speedUpAt === undefined
    ? 0
    : Math.min(approachSpeedRamp, Math.max(0, p.speedUpAt + approachSpeedRamp - time));
}
export function approachSpeed(p: FlightState, time: number): number {
  return p.speed - ((1 - reducedApproachSpeed) * speedRampLeft(p, time)) / approachSpeedRamp;
}
export function miles(p: FlightState, t: number): number {
  const rampLeft = speedRampLeft(p, t);
  const shortfall = ((1 - reducedApproachSpeed) * rampLeft ** 2) / (2 * approachSpeedRamp);
  return Math.max(0, ((p.eta - t) * p.speed - shortfall) / 25);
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
  climb: 55,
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
export function orbiting(p: FlightState, t: number): boolean {
  return p.phase === 'inbound' && p.orbitStart !== undefined && t < p.orbitStart + orbitSeconds;
}
export function circuitDuration(p: FlightState): number {
  return p.circuitDuration ?? timing.circuit;
}
export function onFinal(p: FlightState, t: number): boolean {
  return !returning(p, t) && !orbiting(p, t) && miles(p, t) <= 8 + 1e-8;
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
const brakeReaction = 0.8;
const brakeRamp = 2.6;
const taxiRestartRamp = 2;

export function taxiDuration(phase: Phase): number {
  return phase === 'park' ? timing.park : phase === 'taxiC1' ? timing.taxiC1 : timing.taxi;
}

/** Advance the existing taxi trajectory at the commanded rate. */
export function taxiMotion(p: FlightState, time: number): { elapsed: number; rate: number } {
  if (p.phase === 'groundHold' && p.heldPhase) {
    const total = taxiDuration(p.heldPhase);
    const initial = (p.heldProgress ?? 0) * total;
    const initialRate = p.heldRate ?? 0;
    const dt = Math.max(0, time - p.start);
    const braking = Math.min(brakeRamp, Math.max(0, dt - brakeReaction));
    const elapsed = Math.min(
      total,
      initial +
        initialRate * (Math.min(dt, brakeReaction) + braking - braking ** 2 / (2 * brakeRamp)),
    );
    return {
      elapsed,
      rate: elapsed >= total ? 0 : initialRate * (1 - braking / brakeRamp),
    };
  }
  const resume = p.groundResume;
  if (!resume) return { elapsed: time - p.start, rate: 1 };
  const dt = Math.max(0, time - resume.at);
  const ramp = Math.min(dt, resume.ramp);
  return {
    elapsed: resume.elapsed + (resume.ramp ? ramp ** 2 / (2 * resume.ramp) : 0) + dt - ramp,
    rate: resume.ramp ? ramp / resume.ramp : 1,
  };
}

export function stopping(p: FlightState, time: number): boolean {
  return p.phase === 'groundHold' && taxiMotion(p, time).rate > 0;
}

export function groundTime(p: FlightState, time: number): number {
  let since = groundStop.includes(p.phase) ? Math.max(p.release, p.start) : time;
  if (p.phase === 'groundHold')
    since = Math.min(time, p.start + (p.heldRate ? brakeReaction + brakeRamp : 0));
  return p.groundWait + Math.max(0, time - since);
}

export interface AircraftImpact {
  kind: 'air' | 'ground';
  first: string;
  second: string;
  x: number;
  y: number;
  z: number;
  types: readonly [Aircraft, Aircraft];
  poses: readonly [Pose, Pose];
}
const collisionTick = 0.25;
const airPhases: ReadonlySet<Phase> = new Set(['inbound', 'final', 'depart', 'climb']);
export function airTrafficAt(p: FlightState, time: number): boolean {
  return (
    p.release <= time &&
    (airPhases.has(p.phase) || (p.phase === 'done' && !p.arriving && time <= p.end + 60))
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
  maxChain = 0;
  wakePenalties = 0;
  medicalBonus = 0;
  deliveryBonus = 0;
  handoffBonus = 0;
  endlessEnded = false;
  private windShiftNotified = false;
  private birdStrikeNotified = false;
  private readonly lastHeavy = new Map<string, { id: string; at: number }>();
  planes: PlaneState<S, E>[];
  events: string[] = [];
  accident?: string;
  impact?: AircraftImpact;
  airCollisionDuring?: (from: number, to: number) => AircraftImpact | undefined;
  collisionCheck?: (plane: PlaneState<S, E>, order: Order) => PlaneState<S, E> | undefined;
  groundCollisionAt?: (time: number) => AircraftImpact | undefined;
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
    this.time =
      this.chain =
      this.maxChain =
      this.points =
      this.misses =
      this.delays =
      this.wakePenalties =
      this.medicalBonus =
      this.deliveryBonus =
      this.handoffBonus =
        0;
    this.windShiftNotified = false;
    this.birdStrikeNotified = false;
    this.endlessEnded = false;
    this.lastHeavy.clear();
    delete this.accident;
    delete this.impact;
    this.events.length = 0;
    this.planes.forEach((plane, i) => {
      delete plane.circuitStart;
      delete plane.circuitDuration;
      delete plane.orbitStart;
      delete plane.orbitPose;
      delete plane.taxiQueued;
      delete plane.heldPhase;
      delete plane.heldProgress;
      delete plane.heldRate;
      delete plane.groundResume;
      delete plane.speedUpAt;
      delete plane.pushEndedAt;
      delete plane.award;
      delete plane.delayReason;
      delete plane.clearedDelivery;
      delete plane.expedited;
      delete plane.expediteAt;
      delete plane.expediteEnd;
      delete plane.climbStart;
      delete plane.climbTurn;
      delete plane.climbTurnAt;
      delete plane.perimeterBypass;
      delete plane.squawk;
      delete plane.sid;
      Object.assign(plane, initial[i]);
    });
  }
  get currentWind(): [number, number] {
    return this.day.windShift && this.time >= this.day.windShift.at
      ? this.day.windShift.wind
      : this.day.wind;
  }
  get activeClosure(): [number, number] | undefined {
    const b = this.day.birdStrike;
    if (b && this.time >= b[0] && this.time < b[1]) return b;
    return this.day.closure;
  }
  tailwindKnots(strip: S): number {
    const hdg = this.rules.runwayHeading?.(strip);
    if (hdg === undefined) return 0;
    const [windDir, windSpd] = this.currentWind;
    return Math.round(-windSpd * Math.cos(((windDir - hdg) * Math.PI) / 180));
  }
  get visible(): PlaneState<S, E>[] {
    return this.planes.filter((p) => this.time >= p.release && p.phase !== 'done');
  }
  get completed(): number {
    return this.planes.filter((p) => p.phase === 'done').length;
  }
  endEndless(): void {
    if (this.day.endless) this.endlessEnded = true;
  }
  get finished(): boolean {
    return (
      !!this.accident ||
      this.endlessEnded ||
      this.time >= this.day.limit ||
      this.completed === this.planes.length ||
      Boolean(this.day.endless && this.misses >= 3)
    );
  }
  get stars(): number {
    if (this.accident) return 0;
    if (this.day.endless) {
      return this.completed >= 20 ? 3 : this.completed >= 10 ? 2 : this.completed >= 4 ? 1 : 0;
    }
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
    const [heading, speed] = this.currentWind;
    const wind = 'wind ' + digits(heading) + ' at ' + digits(speed) + ' knots';
    if (o === 'depart') return wind + ', ' + line;
    if (o === 'clear') return line + ', ' + wind;
    if (o === 'continue')
      return (
        'runway ' +
        runwayWords(this.rules.designator?.(p.strip) ?? p.strip) +
        ', ' +
        line +
        ', ' +
        wind
      );
    return line;
  }
  phrase(p: PlaneState<S, E>, o: Order): string {
    return this.rules.phrase(p, o);
  }
  private crossingRunway(p: PlaneState<S, E>): S {
    return this.rules.crossingRunway?.(p) ?? this.near;
  }
  private wakeRemaining(p: PlaneState<S, E>): { id: string; left: number } | undefined {
    if (p.heavy) return undefined;
    const prev = this.lastHeavy.get(this.rules.physical(p.strip));
    if (!prev || prev.id === p.id) return undefined;
    const left = wakeSeparationSeconds - (this.time - prev.at);
    return left > 0 ? { id: prev.id, left: Math.ceil(left) } : undefined;
  }
  risk(p: PlaneState<S, E>, o: Order): string {
    if (o === 'depart' || o === 'clear') {
      const tw = this.tailwindKnots(p.strip);
      if (tw >= 10) return '注意　追い風 ' + tw + ' kt。反対向き滑走路への変更を推奨';
    }
    if (o === 'depart') {
      const wake = this.wakeRemaining(p);
      if (wake)
        return (
          '注意　' + wake.id + ' の後方乱気流（あと' + wake.left + '秒）。揺れによる減点の恐れ'
        );
    }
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
    if (c && start < c[1] && start + duration > c[0]) return true;
    const b = this.day.birdStrike;
    return !!b && this.time >= b[0] && start < b[1] && start + duration > b[0];
  }
  alternateSpot(p: PlaneState<S, E>): number | undefined {
    return this.rules.alternateSpot?.(this.planes, this.time, p);
  }
  options(p: PlaneState<S, E>): Order[] {
    if (p.phase === 'ready') {
      const choices = this.rules.readyOptions(p);
      return choices.filter((o) => o !== 'change' || (!p.changed && this.rules.parallel(p.strip)));
    }
    if (p.phase === 'gate') {
      const choices: Order[] = ['push'];
      if (!p.clearedDelivery && p.sid) choices.push('clearance');
      return choices;
    }
    if (p.phase === 'climb') {
      const choices: Order[] = ['handoff'];
      if (!p.climbTurn) choices.push('turnLeft', 'turnRight');
      return choices;
    }
    if (p.phase === 'returnWait') {
      const choices: Order[] = [...(this.rules.returnWaitOptions?.(p) ?? ['cross'])];
      if (p.arriving && this.alternateSpot(p) !== undefined) choices.push('spotChange');
      return choices;
    }
    const choices: Order[] = [...(actions[p.phase] ?? [])];
    if (p.phase === 'inbound') {
      const dist = miles(p, this.time);
      if (!orbiting(p, this.time) && !returning(p, this.time) && dist <= 9.8 && dist >= 4.0) {
        choices.push('orbit');
      }
      if (!p.changed && p.eta - this.time >= 180) {
        if (this.rules.parallel(p.strip)) choices.push('change');
        choices.push('reverse');
      }
    }
    if (p.slowed && (p.phase === 'inbound' || p.phase === 'final')) choices.push('resumeSpeed');
    if (p.phase === 'exit' && p.arriving && this.alternateSpot(p) !== undefined) {
      choices.push('spotChange');
    }
    if (
      !p.expedited &&
      ['land', 'crossIn', 'crossOut', 'lineup'].includes(p.phase) &&
      p.end - this.time > 8
    ) {
      choices.push('expedite');
    }
    return choices;
  }
  reason(p: PlaneState<S, E>, o: Order): string {
    if (this.finished || this.time < p.release || !this.options(p).includes(o)) return '指示不可';
    const left = p.eta - this.time;
    if (returning(p, this.time)) return '復行経路を飛行中';
    if (orbiting(p, this.time) && o !== 'around') return '360°旋回待機中';
    if (o === 'orbit' && p.emergency) return '緊急機は旋回待機不可';
    if (o === 'resumeSpeed' && left < 15) return '接地直前';
    if (o === 'resumeGround' && stopping(p, this.time)) return 'ブレーキ中';
    if (o === 'slow' && (p.slowed || left < 100)) return p.slowed ? '減速済み' : '進入終盤';
    if (o === 'change' && p.arriving && left < 180) return '変更期限を超過';
    if ((o === 'turnLeft' || o === 'turnRight') && this.time - p.start < 2) return '初期上昇中';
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
        const crossingReason = this.rules.crossingReason(this.planes, p, this.time);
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
    const crash = [
      'groundHold',
      'resumeGround',
      'clearance',
      'handoff',
      'turnLeft',
      'turnRight',
      'spotChange',
      'expedite',
    ].includes(o)
      ? undefined
      : this.collisionCheck?.(p, o);
    if (crash) {
      this.accident = p.id + ' と ' + crash.id + ' が滑走路上で交錯';
      this.events.push('事故　' + this.accident + '。勤務終了');
      return true;
    }
    switch (o) {
      case 'far':
        if (p.arriving && p.phase === 'returnWait') {
          p.perimeterBypass = true;
          this.set(p, 'park', timing.park);
          break;
        }
        p.entry = this.rules.taxiEntry(p, o);
        p.taxiQueued = this.queueOccupied(p);
        this.set(p, 'taxi', timing.taxi);
        break;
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
          delete p.speedUpAt;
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
      case 'slow': {
        const distance = miles(p, this.time);
        delete p.speedUpAt;
        p.slowed = true;
        p.speed = reducedApproachSpeed;
        p.eta = this.time + (distance * 25) / p.speed;
        break;
      }
      case 'resumeSpeed': {
        const distance = miles(p, this.time);
        p.slowed = false;
        p.speed = 1;
        p.speedUpAt = this.time;
        p.eta = this.time + distance * 25 + ((1 - reducedApproachSpeed) * approachSpeedRamp) / 2;
        if (p.phase === 'final') p.end = p.eta;
        break;
      }
      case 'clear':
        this.set(p, 'final', p.eta - this.time);
        break;
      case 'park':
        this.set(p, 'park', timing.park);
        break;
      case 'groundHold': {
        const moving = taxiMotion(p, this.time);
        p.heldPhase = p.phase;
        p.heldProgress = Math.min(1, Math.max(0, moving.elapsed / taxiDuration(p.phase)));
        p.heldRate = p.heldProgress === 1 ? 0 : moving.rate;
        this.set(p, 'groundHold', Number.POSITIVE_INFINITY);
        break;
      }
      case 'resumeGround': {
        const phase = p.heldPhase ?? 'taxi';
        const elapsed = taxiMotion(p, this.time).elapsed;
        const remaining = Math.max(0, taxiDuration(phase) - elapsed);
        const ramp = Math.min(taxiRestartRamp, 2 * remaining);
        this.set(p, phase, remaining + ramp / 2);
        p.groundResume = { at: this.time, elapsed, ramp };
        delete p.heldPhase;
        delete p.heldProgress;
        delete p.heldRate;
        break;
      }
      case 'clearance':
        p.clearedDelivery = true;
        this.deliveryBonus += 15;
        this.points += 15;
        this.events.push(
          p.id +
            ' デリバリー承認（' +
            (p.sid ?? 'SID') +
            ' / SQ ' +
            (p.squawk ?? '2200') +
            '） +15 pt',
        );
        break;
      case 'push':
        this.set(p, 'push', timing.push);
        p.pushEndedAt = p.end;
        break;
      case 'handoff':
        this.handoffBonus += 25;
        this.points += 25;
        this.complete(p, 25);
        break;
      case 'turnLeft':
      case 'turnRight':
        p.climbTurn = o === 'turnLeft' ? -1 : 1;
        p.climbTurnAt = this.time;
        break;
      case 'spotChange': {
        const nextSpot = this.alternateSpot(p);
        if (nextSpot === undefined) return false;
        p.spot = nextSpot;
        this.events.push(p.id + ' 到着スポットを SPOT ' + nextSpot + ' に変更');
        break;
      }
      case 'expedite':
        p.expedited = true;
        p.expediteAt = this.time;
        p.expediteEnd = p.end;
        p.end = this.time + (p.end - this.time) / 1.45;
        break;
      case 'orbit':
        p.orbitPose = this.rules.approach(p, this.time);
        p.orbitStart = this.time;
        p.eta += orbitSeconds;
        this.events.push(p.id + ' 右360°旋回待機を開始（進入予定 ＋2分）');
        break;
      case 'depart': {
        const wake = this.wakeRemaining(p);
        if (wake) {
          this.wakePenalties++;
          this.points = Math.max(0, this.points - 25);
          this.events.push('後方乱気流　' + p.id + ' が ' + wake.id + ' の直後に離陸（-25 pt）');
        }
        const rollTime = p.phase === 'lined' ? timing.roll : timing.depart;
        p.climbStart = this.time + (rollTime - timing.roll);
        this.set(p, 'depart', rollTime);
        if (p.heavy) {
          this.lastHeavy.set(this.rules.physical(p.strip), {
            id: p.id,
            at: this.time + Math.max(18, rollTime - 22),
          });
        }
        break;
      }
      case 'around':
        this.goAround(p, '管制指示で復行');
        break;
    }
    return true;
  }
  private set(p: PlaneState<S, E>, phase: Phase, d = 0): void {
    p.groundWait = groundTime(p, this.time);
    delete p.groundResume;
    delete p.expedited;
    delete p.expediteAt;
    delete p.expediteEnd;
    p.phase = phase;
    p.start = this.time;
    p.end = this.time + d;
  }
  private complete(p: PlaneState<S, E>, handoffExtra = 0): void {
    this.set(p, 'done');
    if (!p.delay) {
      this.chain++;
      if (this.chain > this.maxChain) this.maxChain = this.chain;
    }
    const gain = p.delay ? 60 : 100 + 20 * Math.min(5, Math.max(0, this.chain - 1));
    const bonus = p.delay ? 0 : Math.max(0, 30 - Math.round(p.groundWait / 10));
    const med = p.emergency?.type === 'medical' && p.missed < 0 && p.groundWait <= 60 ? 50 : 0;
    this.medicalBonus += med;
    p.award = gain + bonus + med;
    this.points += p.award;
    this.events.push(
      p.id +
        ' 完了　+' +
        (p.award + handoffExtra) +
        ' pt' +
        (handoffExtra ? '（DEP移管＋' + handoffExtra + '）' : '') +
        (med ? '（救急優先＋50）' : '') +
        '　地上待ち ' +
        Math.round(p.groundWait) +
        '秒',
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
    delete p.speedUpAt;
    p.continued = false;
    p.slowed = false;
    p.delay = true;
    this.chain = 0;
    this.misses++;
    this.events.push(p.id + ' 復行　8分後に再着陸予定');
  }
  /** Bound an event jump by decisions, new radio reports, inspections and phase edges. */
  nextEvent(): number {
    const candidates = [
      this.day.limit,
      ...(this.day.closure ?? []),
      ...(this.day.birdStrike ?? []),
      ...(this.day.windShift ? [this.day.windShift.at] : []),
    ];
    for (const p of this.planes) {
      if (p.phase === 'done') continue;
      candidates.push(p.release, p.end);
      if (p.orbitStart !== undefined) candidates.push(p.orbitStart + orbitSeconds);
      if (stopping(p, this.time)) candidates.push(p.start + brakeReaction + brakeRamp);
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
      } else if (!p.arriving && !p.delay && !['depart', 'climb'].includes(p.phase))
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
      const monitoringGround =
        this.groundCollisionAt &&
        this.planes.some(
          (p) =>
            p.phase === 'taxi' ||
            p.phase === 'taxiC1' ||
            p.phase === 'park' ||
            (p.phase === 'groundHold' &&
              this.time < p.start + brakeReaction + brakeRamp + collisionTick),
        );
      const monitoringAir =
        this.airCollisionDuring && this.planes.filter((p) => airTrafficAt(p, this.time)).length > 1;
      const scanAt = Math.floor(this.time / collisionTick) * collisionTick + collisionTick;
      this.time = Math.min(
        target,
        monitoringGround || monitoringAir ? scanAt : Infinity,
        ...this.planes.flatMap((p) =>
          [
            p.release,
            p.end,
            p.eta,
            p.phase === 'inbound' ? p.eta - timing.decision : 0,
            p.phase !== 'done' ? (p.emergency?.fuelDeadline ?? 0) : 0,
            ...(this.day.windShift ? [this.day.windShift.at] : []),
            ...(this.day.birdStrike ?? []),
          ].filter((t) => t > this.time),
        ),
      );
      if (this.day.windShift && !this.windShiftNotified && this.time >= this.day.windShift.at) {
        this.windShiftNotified = true;
        const [wd, ws] = this.day.windShift.wind;
        this.events.push(
          '気象通報: 風向変化 ' +
            wd +
            '° ' +
            ws +
            ' kt。追い風となる場合は反対向き滑走路への変更を検討',
        );
      }
      if (this.day.birdStrike && !this.birdStrikeNotified && this.time >= this.day.birdStrike[0]) {
        this.birdStrikeNotified = true;
        const secs = this.day.birdStrike[1] - this.day.birdStrike[0];
        const nearName = this.rules.designator?.(this.near) ?? this.near;
        this.events.push(
          '緊急点検: バードストライク報告により ' +
            nearName +
            ' を ' +
            secs +
            ' 秒間緊急点検します',
        );
      }
      if (monitoringAir && this.time === scanAt) {
        const impact = this.airCollisionDuring?.(scanAt - collisionTick, scanAt);
        if (impact) {
          this.impact = impact;
          this.accident = impact.first + ' と ' + impact.second + ' が空中で衝突';
          this.events.push('事故　' + this.accident + '。勤務終了');
          break;
        }
      }
      const collision =
        monitoringGround && this.time === scanAt && this.groundCollisionAt?.(this.time);
      if (collision) {
        this.impact = collision;
        this.accident = collision.first + ' と ' + collision.second + ' が誘導路上で接触';
        this.events.push('事故　' + this.accident + '。勤務終了');
        break;
      }
      for (const p of this.visible) {
        if (
          p.emergency?.type === 'fuel' &&
          p.emergency.fuelDeadline !== undefined &&
          (p.phase === 'inbound' || p.phase === 'final') &&
          this.time >= p.emergency.fuelDeadline
        ) {
          this.accident = p.id + ' の燃料が尽き、着陸できませんでした';
          this.events.push('緊急事態　' + this.accident + '。勤務終了');
          break;
        }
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
              if (this.rules.climbSeconds) {
                this.set(p, 'climb', this.rules.climbSeconds);
              } else {
                this.complete(p);
              }
              break;
            case 'climb':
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
          !['done', 'depart', 'climb'].includes(p.phase) &&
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
