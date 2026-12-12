export type Strip = '09' | '09L' | '09R';
interface Day {
  title: string;
  hour: number;
  limit: number;
  out: number[];
  incoming: number[];
  brief: string;
  closure?: number[];
  dual?: boolean;
  heavy?: string[];
}
export const days: Day[] = [
  {
    title: '海風の朝',
    hour: 7,
    limit: 1800,
    out: [0, 460, 1050],
    incoming: [300, 920, 1500],
    brief: '最初の出発機を送り出し、到着機を駐機場まで案内しよう。',
  },
  {
    title: '交差する便',
    hour: 10,
    limit: 1800,
    out: [0, 230, 680, 1100],
    incoming: [255, 585, 990, 1510],
    brief: '誘導路は共用。到着機を出口に待たせると次の便が降りられない。',
  },
  {
    title: '午後の点検',
    hour: 14,
    limit: 1800,
    out: [0, 180, 615, 980, 1230],
    incoming: [290, 630, 1050, 1530],
    closure: [740, 855],
    brief: '14:12:20から1分55秒間、滑走路を点検。到着前に出発機を通すか決めよう。',
  },
  {
    title: '夕焼けの最終便',
    hour: 17,
    limit: 1800,
    out: [0, 125, 460, 870, 1180],
    incoming: [240, 540, 950, 1540],
    closure: [730, 830],
    brief: '9便のピーク。出発機と到着機のどちらを先に誘導路に通すかが鍵。',
  },
  {
    title: '沖側滑走路、開放',
    hour: 15,
    limit: 1800,
    out: [0, 255, 660, 1060],
    incoming: [350, 615, 1020, 1470],
    dual: true,
    heavy: ['JAL103', 'ANA216'],
    brief:
      '大型機は沖側09L専用。手前の09Rを横断する35秒間を確保しよう。09Lに着陸した機体にも横断指示が必要です。',
  },
  {
    title: '薄暮の並行運用',
    hour: 18,
    limit: 1800,
    out: [0, 145, 520, 865, 1210],
    incoming: [325, 535, 1090, 1490],
    dual: true,
    heavy: ['JAL103', 'ANA216', 'JAL139', 'ANA244'],
    closure: [750, 885],
    brief:
      '09Rは18:12:30から2分15秒間点検。到着機は接地3分前まで滑走路を変更できます。点検中も09Lは使用可能です。',
  },
];
export type Phase =
  | 'crossWait'
  | 'crossOut'
  | 'returnWait'
  | 'crossIn'
  | 'lineup'
  | 'lined'
  | 'gate'
  | 'push'
  | 'ready'
  | 'taxi'
  | 'hold'
  | 'depart'
  | 'inbound'
  | 'final'
  | 'land'
  | 'exit'
  | 'park'
  | 'done';
export const labels: Record<Phase, string> = {
  crossWait: '09R 横断待ち',
  crossOut: '沖側へ横断中',
  returnWait: '09R 横断待ち',
  crossIn: '駐機場側へ横断中',
  lineup: '滑走路へ進入中',
  lined: '滑走路上で待機',
  gate: '出発準備完了',
  push: 'プッシュバック中',
  ready: '地上走行待ち',
  taxi: '滑走路へ走行中',
  hold: '滑走路手前',
  depart: '離陸滑走中',
  inbound: '進入中',
  final: '着陸許可済み',
  land: '着陸滑走中',
  exit: '誘導待ち',
  park: '駐機場へ走行中',
  done: '完了',
};
export interface Plane {
  award?: number;
  delayReason?: string;
  groundWait: number;
  strip: Strip;
  heavy: boolean;
  changed: boolean;
  id: string;
  index: number;
  arriving: boolean;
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
}
export type Order =
  | 'far'
  | 'cross'
  | 'change'
  | 'lineup'
  | 'push'
  | 'taxi'
  | 'depart'
  | 'continue'
  | 'slow'
  | 'clear'
  | 'park';
export const orders: Record<Order, [string, string]> = {
  far: [
    '沖側 09L へ',
    'taxi to holding point runway zero niner right via Alpha, hold short of runway zero niner right',
  ],
  cross: ['09R 横断許可', 'cross runway zero niner right'],
  change: ['滑走路変更', 'expect runway zero niner'],
  lineup: ['進入待機', 'runway zero niner, line up and wait'],
  push: ['プッシュバック許可', 'pushback approved'],
  taxi: ['滑走路へ誘導', 'taxi to holding point runway zero niner via Alpha'],
  depart: ['離陸許可', 'runway zero niner, cleared for takeoff'],
  continue: ['進入継続', 'continue approach'],
  slow: ['減速 130kt', 'reduce speed to one three zero knots'],
  clear: ['着陸許可', 'runway zero niner, cleared to land'],
  park: ['駐機場へ誘導', 'taxi to apron via Alpha'],
};
const actions: Partial<Record<Phase, Order[]>> = {
  gate: ['push'],
  ready: ['taxi'],
  hold: ['depart', 'lineup'],
  lined: ['depart'],
  crossWait: ['cross'],
  returnWait: ['cross'],
  inbound: ['continue', 'slow', 'clear'],
  exit: ['park'],
};
// Simulation seconds. Sector entry is 12 NM at 144 kt, final report 8 NM.
export const timing = {
  push: 90,
  taxi: 150,
  park: 130,
  cross: 35,
  lineup: 20,
  roll: 45,
  depart: 65,
  land: 55,
  deadline: 540,
  decision: 15,
  return: 480,
} as const;
export function duration(s: number): string {
  const t = Math.max(0, Math.ceil(s));
  return Math.floor(t / 60) + ':' + String(t % 60).padStart(2, '0');
}
export function miles(p: Plane, t: number): number {
  return Math.max(0, ((p.eta - t) * p.speed) / 25);
}
export function onFinal(p: Plane, t: number): boolean {
  return t >= p.missed + timing.return - 300 && miles(p, t) <= 8 + 1e-8;
}
export class Tower {
  time = 0;
  points = 0;
  misses = 0;
  delays = 0;
  chain = 0;
  planes: Plane[];
  events: string[] = [];
  constructor(readonly day: (typeof days)[number]) {
    const make =
      (arriving: boolean) =>
      (t: number, index: number): Plane => {
        const id = arriving ? 'ANA' + (202 + index * 14) : 'JAL' + (103 + index * 18);
        const heavy = !!day.heavy?.includes(id);
        return {
          strip: day.dual ? (heavy ? '09L' : '09R') : '09',
          groundWait: 0,
          heavy,
          changed: false,
          id: arriving ? 'ANA' + (202 + index * 14) : 'JAL' + (103 + index * 18),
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
  get visible(): Plane[] {
    return this.planes.filter((p) => this.time >= p.release && p.phase !== 'done');
  }
  get completed(): number {
    return this.planes.filter((p) => p.phase === 'done').length;
  }
  get finished(): boolean {
    return this.time >= this.day.limit || this.completed === this.planes.length;
  }
  get stars(): number {
    return this.completed < this.planes.length ? 0 : this.misses ? 1 : this.delays ? 2 : 3;
  }
  get near(): Strip {
    return this.day.dual ? '09R' : '09';
  }
  occupied(strip: Strip): Plane | undefined {
    return this.planes.find((p) =>
      p.phase === 'crossIn' || p.phase === 'crossOut'
        ? strip === this.near
        : p.strip === strip && ['land', 'depart', 'lined', 'lineup'].includes(p.phase),
    );
  }
  next(strip: Strip): Plane | undefined {
    return this.visible
      .filter((a) => a.arriving && a.strip === strip && ['inbound', 'final'].includes(a.phase))
      .sort((a, b) => a.eta - b.eta)[0];
  }
  phrase(p: Plane, o: Order): string {
    const suffix = p.strip === '09L' ? ' left' : p.strip === '09R' ? ' right' : '';
    if (o === 'cross')
      return (
        orders.cross[1] +
        (p.phase === 'crossOut' ? ', taxi to holding point runway zero niner left via Bravo' : '')
      );
    if (o === 'far') return orders.far[1];
    return orders[o][1].replace('zero niner', 'zero niner' + suffix);
  }
  risk(p: Plane, o: Order): string {
    if (!['cross', 'depart', 'lineup'].includes(o)) return '';
    const a = this.next(o === 'cross' ? this.near : p.strip);
    const duration =
      o === 'cross' ? timing.cross : p.phase === 'lined' ? timing.roll : timing.depart;
    return a && a.eta < this.time + duration
      ? '注意 ' + a.id + ' 接地まで' + Math.ceil(a.eta - this.time) + '秒 · 復行の恐れ'
      : '';
  }
  get taxiway(): Plane | undefined {
    return this.planes.find((p) => p.phase === 'taxi' || p.phase === 'park');
  }
  inspection(start: number, duration: number): boolean {
    const c = this.day.closure;
    return !!c && start < c[1]! && start + duration > c[0]!;
  }
  options(p: Plane): Order[] {
    if (this.day.dual && p.phase === 'ready') return p.heavy ? ['far'] : ['taxi', 'far'];
    if (this.day.dual && p.phase === 'inbound' && !p.heavy && !p.changed)
      return ['continue', 'slow', 'clear', 'change'];
    return actions[p.phase] ?? [];
  }
  reason(p: Plane, o: Order): string {
    if (this.finished || this.time < p.release || !this.options(p).includes(o)) return '指示不可';
    const left = p.eta - this.time;
    if (p.phase === 'inbound' && this.time < p.missed + timing.return - 300)
      return '復行経路を飛行中';
    if (o === 'continue' && p.continued) return '継続指示済み';
    if (o === 'slow' && (p.slowed || left < 100)) return p.slowed ? '減速済み' : '進入終盤';
    if (o === 'change' && left < 180) return '変更期限を超過';
    if (o === 'taxi' || o === 'far' || o === 'park') {
      if (this.taxiway) return this.taxiway.id + ' が誘導路を使用中';
      if (
        o !== 'park' &&
        this.planes.some(
          (a) =>
            a.phase === 'crossWait' ||
            a.phase === 'crossOut' ||
            (a.phase === 'hold' && a.strip === this.near),
        )
      )
        return '手前の待機位置に先行機';
    }
    const strip = o === 'cross' ? this.near : p.strip;
    const occupied = this.occupied(strip);
    if (o === 'lineup' && this.planes.some((a) => a.strip === strip && a.phase === 'final'))
      return '着陸許可済み';
    if (o === 'clear') {
      if (
        strip === this.near &&
        this.planes.some((a) => a.phase === 'exit' || a.phase === 'crossIn')
      )
        return '出口の機体を誘導';
      if (!onFinal(p, this.time)) return '8 NMで進入報告予定';
      if (
        this.planes.some(
          (a) =>
            a.strip === strip &&
            ['exit', 'final', 'land', 'returnWait', 'crossIn'].includes(a.phase) &&
            a !== p,
        )
      )
        return '先行到着機を誘導';
      if (
        occupied &&
        (occupied.end > p.eta || occupied.phase === 'lined' || occupied.phase === 'lineup')
      )
        return '滑走路使用中';
      if (strip === this.near && this.inspection(p.eta, timing.land)) return '点検と重複';
    }
    if (o === 'cross' || o === 'depart' || o === 'lineup') {
      const duration =
        o === 'cross' ? timing.cross : p.phase === 'lined' ? timing.roll : timing.depart;
      if (occupied && occupied !== p) return occupied.id + ' 滑走路使用中';
      if (o === 'cross') {
        if (p.arriving && this.planes.some((a) => a.strip === this.near && a.phase === 'final'))
          return '手前に着陸許可済み';
        if (p.arriving && this.planes.some((a) => a.phase === 'exit' || a.phase === 'park'))
          return '出口に先行機';
        if (!p.arriving && this.planes.some((a) => a.phase === 'hold' && a.strip === '09L'))
          return '沖側に先行機';
      }
      if (strip === this.near && this.inspection(this.time, duration)) return '点検と重複';
      if (
        this.planes.some(
          (a) => a.strip === strip && a.phase === 'final' && a.eta < this.time + duration,
        )
      )
        return '着陸機が接近';
    }
    return '';
  }
  command(p: Plane, o: Order): boolean {
    if (this.reason(p, o)) return false;
    switch (o) {
      case 'far':
        p.strip = '09L';
        this.set(p, 'taxi', timing.taxi);
        break;
      case 'change':
        p.strip = p.strip === '09L' ? '09R' : '09L';
        p.changed = true;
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
      case 'taxi':
        this.set(p, 'taxi', timing.taxi);
        break;
      case 'park':
        this.set(p, 'park', timing.park);
        break;
      case 'push':
        this.set(p, 'push', timing.push);
        break;
      case 'depart':
        this.set(p, 'depart', p.phase === 'lined' ? timing.roll : timing.depart);
        break;
    }
    return true;
  }
  private set(p: Plane, phase: Phase, duration = 0): void {
    if (['gate', 'ready', 'exit', 'crossWait', 'returnWait', 'hold', 'lined'].includes(p.phase)) {
      p.groundWait += this.time - Math.max(p.release, p.start);
    }
    p.phase = phase;
    p.start = this.time;
    p.end = this.time + duration;
  }
  private complete(p: Plane): void {
    this.set(p, 'done');
    const gain = p.delay ? 60 : 100 + 20 * Math.min(5, this.chain++);
    const bonus = p.delay ? 0 : Math.max(0, 30 - Math.round(p.groundWait / 10));
    p.award = gain + bonus;
    this.points += p.award;
    this.events.push(
      p.id + ' 完了  +' + p.award + ' pt（地上待ち ' + Math.round(p.groundWait) + '秒）',
    );
  }
  advance(seconds: number): void {
    const target = Math.min(this.time + seconds, this.day.limit);
    while (this.time < target && !this.finished) {
      this.time = Math.min(
        target,

        ...this.planes.flatMap((p) =>
          [p.end, p.eta, p.phase === 'inbound' ? p.eta - timing.decision : 0].filter(
            (t) => t > this.time,
          ),
        ),
      );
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
              this.set(p, 'hold');
              break;
            case 'crossIn':
              this.set(p, 'exit');
              break;
            case 'taxi':
              this.set(p, p.strip === '09L' ? 'crossWait' : 'hold');
              break;
            case 'depart':
            case 'park':
              this.complete(p);
              break;
            case 'final':
              this.set(p, 'land', timing.land);
              break;
            case 'land':
              this.set(p, p.strip === '09L' ? 'returnWait' : 'exit');
              break;
          }
        }
        if (p.phase === 'inbound' && this.time >= p.eta - timing.decision) {
          p.delayReason =
            this.inspection(this.time, timing.land) && p.strip === this.near
              ? '点検中に復行'
              : this.occupied(p.strip)
                ? '滑走路使用中に復行'
                : '許可なしで復行';
          p.missed = this.time;
          p.eta = this.time + timing.return;
          p.speed = 1;
          p.continued = false;
          p.slowed = false;
          p.delay = true;
          this.chain = 0;
          this.misses++;
          this.events.push(p.id + ' 復行 · 8分後に再着陸予定');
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
