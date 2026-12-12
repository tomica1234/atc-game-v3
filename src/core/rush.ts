export interface Shift {
  name: string;
  limit: number;
  arrivals: number[];
  // Ready time, target takeoff time, occupancy in game seconds.
  departures: [number, number, number][];
  closure?: [number, number];
}
export const shifts: Shift[] = [
  {
    name: '朝の始発便',
    limit: 48,
    arrivals: [13, 32],
    departures: [
      [0, 18, 10],
      [0, 6, 5],
      [14, 30, 5],
    ],
  },
  {
    name: '点検前の混雑',
    limit: 65,
    arrivals: [10, 30, 51],
    departures: [
      [0, 5, 5],
      [0, 19, 10],
      [18, 39, 5],
      [28, 49, 5],
      [40, 60, 5],
    ],
    closure: [26, 29],
  },
  {
    name: '最終便の攻防',
    limit: 82,
    arrivals: [9, 25, 46, 65],
    departures: [
      [0, 8, 5],
      [0, 17, 10],
      [10, 34, 5],
      [20, 47, 5],
      [35, 56, 5],
      [40, 61, 5],
      [58, 72, 10],
    ],
    closure: [36, 39],
  },
];
export interface Flight {
  id: string;
  arrival: boolean;
  ready: number;
  due: number;
  duration: number;
  status: 'waiting' | 'cleared' | 'rolling' | 'done';
  start: number;
  late: boolean;
  speedFactor?: number;
  missedAt?: number;
}
export class Rush {
  time = 0;
  points = 0;
  streak = 0;
  misses = 0;
  delays = 0;
  stretch = true;
  flights: Flight[];
  events: string[] = [];
  constructor(readonly shift: Shift) {
    const make = (
      id: string,
      arrival: boolean,
      ready: number,
      due: number,
      duration: number,
    ): Flight => ({ id, arrival, ready, due, duration, status: 'waiting', start: 0, late: false });
    this.flights = [
      ...shift.arrivals.map((t, i) => make('ANA' + (212 + i * 22), true, 0, t, 5)),
      ...shift.departures.map(([r, t, d], i) => make('JAL' + (103 + i * 14), false, r, t, d)),
    ];
  }
  get done(): number {
    return this.flights.filter((f) => f.status === 'done').length;
  }
  get over(): boolean {
    return this.time >= this.shift.limit || this.done === this.flights.length;
  }
  get stars(): number {
    return this.done !== this.flights.length ? 0 : this.misses ? 1 : this.delays ? 2 : 3;
  }
  get busy(): Flight | undefined {
    return this.flights.find((f) => f.status === 'rolling');
  }
  blocked(start: number, duration: number): string {
    const end = start + duration;
    const c = this.shift.closure;
    if (c && start < c[1] && end > c[0]) return '滑走路点検';
    const conflict = this.flights.find(
      (f) =>
        (f.status === 'rolling' || f.status === 'cleared') &&
        start < f.start + f.duration &&
        end > f.start,
    );
    return conflict ? conflict.id + ' 使用予定' : '';
  }
  reason(f: Flight): string {
    if (this.over || f.status !== 'waiting') return '指示済み';
    if (this.time < f.ready) return '準備中';
    if (f.arrival && f.due - this.time > 9) return '進入中';
    return this.blocked(f.arrival ? f.due : this.time, f.duration);
  }
  issue(f: Flight): boolean {
    if (this.reason(f)) return false;
    f.start = f.arrival ? f.due : this.time;
    f.status = f.arrival ? 'cleared' : 'rolling';
    return true;
  }
  extend(f: Flight): boolean {
    if (this.over || !this.stretch || !f.arrival || f.status !== 'waiting' || f.due - this.time < 3)
      return false;
    f.speedFactor = (f.due - this.time) / (f.due - this.time + 6);
    f.due += 6;
    this.stretch = false;
    return true;
  }
  advance(delta: number): void {
    if (this.over) return;
    this.time = Math.min(this.time + Math.max(delta, 0), this.shift.limit);
    for (const f of this.flights) {
      if (f.status === 'cleared' && this.time >= f.start) f.status = 'rolling';
      if (f.status === 'rolling' && this.time >= f.start + f.duration) {
        f.status = 'done';
        const gain = f.late ? 60 : 100 + Math.min(5, ++this.streak - 1) * 20;
        this.points += gain;
        this.events.push(f.id + '  ' + (f.arrival ? '着陸' : '離陸') + '完了  +' + gain);
      }
    }
    for (const f of this.flights) {
      if (f.status !== 'waiting' || this.time < f.due) continue;
      if (f.arrival) {
        f.missedAt = f.due;
        f.speedFactor = 1;
        f.due += 21;
        this.misses++;
        this.streak = 0;
        f.late = true;
        this.events.push(f.id + ' 復行 · 21秒後に再進入');
      } else if (!f.late) {
        f.late = true;
        this.delays++;
        this.streak = 0;
        this.events.push(f.id + ' 出発遅延 · 連続ボーナス終了');
      }
    }
  }
}
