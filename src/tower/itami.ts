import { clamp, smooth, mix, runways, level, flying, type Pose } from './flightpath';
export { clamp, smooth, mix, runways, type Pose } from './flightpath';
import {
  entryLane,
  timing,
  type Aircraft,
  type Entry,
  type Phase,
  type Order,
  type Plane,
  type Strip,
  type Tower,
  physicalStrip,
  parallel,
  reciprocal,
} from './operations';

// Metres along and to the right of the 32L centreline (northwest, northeast).
// Airport, map, symbology and vehicle motion all share this frame.
export type XY = [number, number];
export interface Airport {
  taxi: [string, XY[]][];
  edges: XY[][];
  parking: [string, XY[]][];
  terminal: XY[][];
  apron: XY[][];
  bridge: XY[][];
  rail: XY[][];
  hold: XY[][];
}
export const strips: Strip[] = ['32L', '32R'];
export const tower: XY = [1788.4, 773.5];
export const lengths: Record<Aircraft, number> = {
  B738: 39.47,
  B788: 56.72,
  E170: 29.9,
  DH8D: 32.83,
};
export const spans: Record<Aircraft, number> = { B738: 35.79, B788: 60.12, E170: 26, DH8D: 28.42 };
export const apronAircraft = [
  [6, 'B738', 'ANA'],
  [9, 'B788', 'ANA'],
  [22, 'B738', 'JAL'],
  [20, 'B738', 'JAL'],
  [25, 'B738', 'JAL'],
  [27, 'B738', 'JAL'],
] as const;
// Lead-in and nose-stop reference on the terminal apron. Rounded OSM coordinates.
export const spots: Record<number, [XY, XY]> = {
  6: [
    [1605, 588],
    [1713, 668],
  ],
  7: [
    [1691, 507],
    [1722, 624],
  ],
  8: [
    [1809, 507],
    [1788, 614],
  ],
  9: [
    [1889, 547],
    [1834, 676],
  ],
  10: [
    [1888, 568],
    [1928, 684],
  ],
  11: [
    [1975, 507],
    [1966, 613],
  ],
  12: [
    [2115, 576],
    [2058, 588],
  ],
  13: [
    [2115, 576],
    [2070, 684],
  ],
  14: [
    [2127, 563],
    [2169, 684],
  ],
  15: [
    [2220, 507],
    [2201, 616],
  ],
  16: [
    [2369, 545],
    [2313, 590],
  ],
  17: [
    [2369, 545],
    [2310, 685],
  ],
  18: [
    [2369, 545],
    [2407, 680],
  ],
  19: [
    [2458, 507],
    [2458, 622],
  ],
  20: [
    [2538, 462],
    [2550, 567],
  ],
  21: [
    [2635, 675],
    [2546, 644],
  ],
  22: [
    [2625, 730],
    [2523, 698],
  ],
  25: [
    [2617, 784],
    [2613, 870],
  ],
  26: [
    [2661, 807],
    [2661, 870],
  ],
  27: [
    [2717, 806],
    [2717, 858],
  ],
};
export const distance = (a: XY, b: XY): number => Math.hypot(a[0] - b[0], a[1] - b[1]);
export const lerp = (a: XY, b: XY, t: number): XY => [mix(a[0], b[0], t), mix(a[1], b[1], t)];
export function stand(spot: number, type: Aircraft): XY {
  const [start, end] = spots[spot]!;
  return lerp(end, start, (lengths[type] * 0.39) / distance(start, end));
}
function heading(a: XY, b: XY): number {
  return Math.atan2(a[0] - b[0], a[1] - b[1]);
}
export function standYaw(spot: number): number {
  return heading(...spots[spot]!);
}
export const hold: Record<Entry, XY> = { C1: [1500, 394], W1: [-9, 76], W2: [306, 83] };
export const line: Record<Entry, XY> = { C1: [1510, 308], W1: [104, 0], W2: [361, 0] };
const exit: Record<Strip, XY> = {
  '32L': [2504, 395],
  '32R': [3014, 384],
  '14R': [2504, 395],
  '14L': [3014, 384],
};
const crossEnd: XY = [1282, 199],
  returnStop: XY = [2501, 224];
export const signs: [string, number, number][] = [
  ['A1', 1630, 425],
  ['A2', 1990, 425],
  ['A3', 2320, 425],
  ['A4', 2840, 425],
  ['A5', 3170, 425],
  ['B1', 260, 199],
  ['B2', 660, 199],
  ['B3', 1025, 199],
  ['B4', 1350, 244],
  ['C1', 1490, 384],
  ['C2', 1740, 365],
  ['C3', 2140, 367],
  ['C4', 2520, 372],
  ['C5', 2624, 375],
  ['C6', 3014, 366],
  ['W1', -12, 98],
  ['W2', 312, 95],
  ['W3', 726, 100],
  ['W4', 1140, 89],
  ['W5', 1378, 97],
  ['W6', 1620, 81],
  ['W7', 1850, 96],
  ['W8', 2016, 99],
  ['W9', 2310, 92],
  ['W10', 3014, 109],
  ['E1', 1564, 459],
  ['E2', 1741, 465],
  ['E3', 1901, 463],
  ['E4', 2140, 462],
  ['E5', 2356, 462],
];

// Piecewise quadratic fillets leave the endpoints (hold lines) exactly fixed.
function roundCorners(points: XY[], radius = 31): XY[] {
  const samples: XY[] = [points[0]!];
  for (let i = 1; i < points.length - 1; i++) {
    const a = points[i - 1]!,
      b = points[i]!,
      c = points[i + 1]!;
    const before = distance(a, b),
      after = distance(b, c);
    if (before < 0.01 || after < 0.01) continue;
    const r = Math.min(radius, before * 0.49, after * 0.49),
      p = lerp(b, a, r / before),
      q = lerp(b, c, r / after);
    for (let j = 0; j <= 6; j++) {
      const t = j / 6;
      samples.push(lerp(lerp(p, b, t), lerp(b, q, t), t));
    }
  }
  samples.push(points[points.length - 1]!);
  return samples;
}
interface Curve {
  p: XY[];
  s: number[];
  length: number;
  effort: number[];
}
const curves = new Map<string, Curve>();
function fromPoints(points: XY[]): Curve {
  const p = roundCorners(points),
    s = [0];
  for (let i = 1; i < p.length; i++) s.push(s[i - 1]! + distance(p[i - 1]!, p[i]!));
  const length = s.at(-1)!,
    effort = [0];
  const curve = { p, s, length, effort };
  const steps = Math.ceil(length / 2);
  // Spend a larger share of taxi time in bends. Accumulate turn angle over a
  // finite wheelbase, then invert the monotone table when sampling a frame.
  let prev = heading(point(curve, 0), point(curve, 12 / length));
  for (let i = 1; i <= steps; i++) {
    const f = i / steps;
    const yaw = heading(point(curve, f - 12 / length), point(curve, f + 12 / length));
    const turn = Math.abs(Math.atan2(Math.sin(yaw - prev), Math.cos(yaw - prev)));
    effort.push(effort[i - 1]! + length / steps + Math.min(64, length * 0.16) * turn);
    prev = yaw;
  }
  return curve;
}
function taxiProgress(c: Curve, u: number): number {
  const costs = c.effort,
    n = costs.length - 1,
    target = u * costs[n]!;
  let a = 0,
    b = n;
  while (a + 1 < b) {
    const k = (a + b) >> 1;
    if (costs[k]! < target) a = k;
    else b = k;
  }
  return (a + (target - costs[a]!) / (costs[b]! - costs[a]!)) / n;
}
function point(curve: Curve, r: number): XY {
  const { p, s, length } = curve,
    d = clamp(r) * length;
  let lo = 0,
    hi = s.length - 1;
  while (lo + 1 < hi) {
    const m = (lo + hi) >> 1;
    if (s[m]! < d) lo = m;
    else hi = m;
  }
  return lerp(p[lo]!, p[hi]!, clamp((d - s[lo]!) / Math.max(0.00001, s[hi]! - s[lo]!)));
}

// The inspection starts at C7. Use C2 instead of C1 if an aircraft was
// left lined up at the near threshold. The occupancy is fixed during closure.
export interface Inspection extends Pose {
  travel: number;
}
export function inspectionPose(game: Tower): Inspection | undefined {
  const c = game.day.closure;
  if (!c || game.time < c[0] || game.time >= c[1]) return;
  const short = game.occupied(game.near)?.phase === 'lined';
  const key = short ? 'inspection-c2' : 'inspection-c1';
  let path = curves.get(key);
  if (!path) {
    const end: XY[] = short
      ? [
          [1774, 308],
          [1740, 308],
          [1740, 384],
        ]
      : [
          [1460, 308],
          [1415, 308],
          [1384, 277],
          [1360, 253],
        ];
    path = fromPoints([[3413, 378], [3404, 348], [3382, 308], [3313, 308], ...end]);
    curves.set(key, path);
  }
  const progress = taxiProgress(path, (game.time - c[0]) / (c[1] - c[0]));
  const [x, z] = point(path, progress);
  const delta = 2.5 / path.length;
  const yaw = heading(point(path, progress - delta), point(path, progress + delta));
  return { ...level(x, z, yaw), travel: path.length * progress };
}

function pushLine(p: Plane): XY[] {
  const [a, b] = spots[p.spot]!;
  const gate = stand(p.spot, p.type);
  const axis = lerp(a, b, (507 - a[1]) / (b[1] - a[1]));
  // On the piers the leads converge before reaching the apron taxilane.
  const x = p.spot === 19 ? 2458 : p.spot === 15 ? 2220 : p.spot === 14 ? 2127 : 2369;
  return [gate, ...(a[1] > 524 ? [a] : []), [x, 507], [Math.max(axis[0], x) + 43, 507]];
}
const fromApron: Record<string, XY[]> = {
  E3: [
    [1958, 507],
    [1925, 507],
    [1875, 425],
    [1847, 425],
  ],
  E4: [
    [2232, 507],
    [2210, 507],
    [2091, 425],
    [2070, 425],
  ],
  E5: [
    [2405, 507],
    [2382, 507],
    [2327, 425],
    [2305, 425],
  ],
};
const toApron: Record<string, XY[]> = {
  E3: [
    [1959, 425],
    [1926, 425],
    [1882, 507],
    [1854, 507],
  ],
  E4: [
    [2194, 425],
    [2161, 425],
    [2106, 507],
    [2068, 507],
  ],
  E5: [
    [2405, 507],
    [2372, 507],
    [2326, 425],
    [2306, 425],
  ],
};
function groundPoints(p: Plane, phase: Phase): XY[] {
  const e = p.entry,
    lane = entryLane(p);
  const c = hold.C1;
  switch (phase) {
    case 'push':
      return pushLine(p);
    case 'taxi':
      return [
        pushLine(p).at(-1)!,
        ...fromApron[lane]!,
        [1561, 425],
        [1531, 422],
        [1514, 408],
        p.taxiQueued ? [1514, 408] : c,
      ];
    case 'taxiQueue':
      return [
        [1514, 408],
        [1514, 408.1],
      ];
    case 'taxiC1':
      return [[1514, 408], c];
    case 'groundQueue': {
      const wait = p.queuedGroundPhase === 'park' ? exit[p.strip] : pushLine(p).at(-1)!;
      return [wait, [wait[0], wait[1] + 0.1]];
    }
    case 'crossOut':
      return [c, [1415, 308], [1320, 213], [1302, 199], crossEnd];
    case 'bravo':
      return e === 'W1'
        ? [crossEnd, [101, 199], [44, 188], [7, 161], [-16, 117], [-15, 90], hold.W1]
        : [crossEnd, [595, 199], [543, 192], [330, 114], [315, 99], [309, 90], hold.W2];
    case 'lineup':
      if (runways[p.strip].direction === -1) {
        const r = runways[p.strip],
          side = r.z + r.width / 2 + 13;
        return e === 'C1'
          ? [
              c,
              [1464, 358],
              [1451, 337],
              [1463, 312],
              [1481, 308],
              line.C1,
              [1530, side],
              [r.start + r.length - 130, side],
              [r.start + r.length - 55, r.z],
            ]
          : e === 'W1'
            ? [
                hold.W1,
                [0, 55],
                [13, 41],
                [43, 16],
                [80, 2],
                line.W1,
                [150, side],
                [r.start + r.length - 130, side],
                [r.start + r.length - 55, r.z],
              ]
            : [
                hold.W2,
                [303, 75],
                [300, 57],
                [312, 22],
                [342, 2],
                line.W2,
                [410, side],
                [r.start + r.length - 130, side],
                [r.start + r.length - 55, r.z],
              ];
      }
      return e === 'C1'
        ? [c, [1464, 358], [1451, 337], [1463, 312], [1481, 308], line.C1]
        : e === 'W1'
          ? [hold.W1, [0, 55], [13, 41], [43, 16], [80, 2], line.W1]
          : [hold.W2, [303, 75], [300, 57], [312, 22], [342, 2], line.W2];
    case 'land':
      if (runways[p.strip].direction === -1)
        return p.strip === '14R'
          ? [[2690, 0], [2620, 0], [2538, 12], [2504, 40], returnStop]
          : [[3098, 308], [3062, 308], [3020, 325], exit['14L']];
      return physicalStrip(p.strip) === '32L'
        ? [
            [310, 0],
            [1972, 0],
            [2050, 7],
            [2125, 25],
            [2378, 117],
            [2440, 154],
            [2484, 197],
            returnStop,
          ]
        : [[1700, 308], [2965, 308], [2996, 313], [3014, 334], exit['32R']];
    case 'crossIn':
      return [
        returnStop,
        [2514, 245],
        [2520, 267],
        [2530, 308],
        [2532, 342],
        [2516, 383],
        exit['32L'],
      ];
    case 'park': {
      const [lead] = spots[p.spot]!;
      const join: XY[] =
        physicalStrip(p.strip) === '32L'
          ? [exit['32L'], [2490, 409], [2475, 418], [2440, 425]]
          : [exit['32R'], [3014, 404], [3010, 416], [2993, 425]];
      const approach: XY[] =
        p.spot === 13
          ? [
              [2124, 507],
              [2120, 565],
            ]
          : p.spot === 10
            ? [
                [1889, 507],
                [1889, 563],
              ]
            : [lead];
      // Turn from the parallel lane into the lead line without reversing.
      return [
        ...join,
        ...(p.spot === 13
          ? ([
              [2370, 425],
              [2290, 425],
              [2230, 426],
              [2140, 451],
              [2124, 493],
            ] as XY[])
          : toApron[lane]!),
        ...approach,
        stand(p.spot, p.type),
      ];
    }
    default:
      return [stand(p.spot, p.type), stand(p.spot, p.type)];
  }
}
function curveFor(p: Plane, phase: Phase): Curve {
  const k = [p.spot, p.type, p.strip, p.entry, p.taxiQueued, phase].join('/');
  const cached = curves.get(k);
  if (cached) return cached;
  const curve = fromPoints(groundPoints(p, phase));
  curves.set(k, curve);
  return curve;
}
function ground(p: Plane, phase: Phase, t: number, duration: number): Pose {
  if (phase === 'push') {
    t -= timing.retract;
    duration -= timing.retract + timing.detach;
  }
  const curve = curveFor(p, phase),
    r = clamp(t / duration);
  // Short acceleration and deceleration zones; distance, not segment number, determines speed.
  const ramp = phase === 'push' ? 0.23 : 0.08;
  const dist = (u: number): number => {
    const k = clamp(u);
    if (phase === 'land') {
      // Hermite touchdown through roll-out, then a slow, controlled runway exit.
      if (physicalStrip(p.strip) === '32R') {
        const mean = curve.length / duration,
          exit = 7.85,
          brake = 0.18;
        const k0 = (74.08 * p.speed - exit) / (mean - exit * (1 - brake / 2));
        const stop = Math.max(0, k - 1 + brake);
        return (
          (((74.08 * p.speed - exit) / k0) * (1 - (1 - k) ** k0) +
            exit * (k - (0.5 * stop * stop) / brake)) /
          mean
        );
      }
      const slope = (duration * 74.08 * p.speed) / curve.length;
      return slope * k + (3 - 2 * slope) * k * k + (slope - 2) * k ** 3;
    }
    const ease =
      k < ramp
        ? (0.5 * k * k) / ramp / (1 - ramp)
        : k > 1 - ramp
          ? 1 - (0.5 * (1 - k) ** 2) / ramp / (1 - ramp)
          : (k - ramp / 2) / (1 - ramp);
    return taxiProgress(curve, ease);
  };
  const f = dist(r),
    [x, z] = point(curve, f),
    look = Math.min(0.25, 10 / curve.length);
  const yaw =
    heading(point(curve, f - look), point(curve, f + look)) + (phase === 'push' ? Math.PI : 0);
  const out = level(x, z, yaw);
  out.speed =
    t <= 0 || t >= duration
      ? 0
      : ((dist(r + 0.0005) - dist(r - 0.0005)) * 1000 * curve.length) / duration;
  if (phase === 'land') {
    if (t < 0.001) out.speed = 74.08 * p.speed;
    out.pitch = 0.066 * (1 - smooth(t / 5));
    out.flaps = 1 - smooth((r - 0.82) / 0.18);
    out.spoilers = smooth(t / 1.4) * (1 - smooth((r - 0.58) / 0.17));
  } else if (!p.arriving && phase !== 'push')
    out.flaps = 0.44 * (phase === 'taxi' ? smooth(t / 19) : 1);
  return out;
}
export function pose(p: Plane, t: number): Pose {
  if (p.phase === 'groundHold' && p.heldPhase) {
    const total =
      p.heldPhase === 'park' ? timing.park : p.heldPhase === 'taxiC1' ? timing.taxiC1 : timing.taxi;
    return ground(p, p.heldPhase, (p.heldProgress ?? 0) * total, total);
  }
  const elapsed = t - p.start,
    duration = p.end - p.start;
  switch (p.phase) {
    case 'gate':
      return level(...stand(p.spot, p.type), standYaw(p.spot));
    case 'done':
      if (p.arriving) return level(...stand(p.spot, p.type), standYaw(p.spot));
      return departure(p, t - p.end + timing.roll);
    case 'ready':
      return level(...pushLine(p).at(-1)!, Math.PI / 2);
    case 'crossWait':
      return { ...level(...hold.C1, Math.PI / 4), flaps: 0.44 };
    case 'hold':
      return ground(p, 'lineup', 0, timing.lineup);
    case 'lined':
      return ground(p, 'lineup', timing.lineup, timing.lineup);
    case 'returnWait':
      return level(...returnStop, -2.58);
    case 'exit':
      return level(...exit[p.strip], physicalStrip(p.strip) === '32L' ? 2.37 : Math.PI);
    case 'depart': {
      const roll = elapsed - (duration - timing.roll);
      return roll < 0 ? ground(p, 'lineup', elapsed, timing.lineup) : departure(p, roll);
    }
    case 'inbound':
    case 'final':
      return flying(p, t);
    default:
      return ground(p, p.phase, elapsed, duration);
  }
}
function departure(p: Plane, seconds: number): Pose {
  const [baseStart, baseZ] = line[p.entry],
    dir = runways[p.strip].direction,
    start = dir === 1 ? baseStart : runways[p.strip].start + runways[p.strip].length - 55,
    z = baseZ,
    rotation = p.type === 'E170' ? 32 : p.heavy ? 39 : 36;
  const speed = p.type === 'E170' ? 66 : 76;
  const groundRun = Math.min(rotation, seconds);
  const airborne = Math.max(0, seconds - rotation);
  const x =
    start +
    dir * ((0.5 * speed * groundRun ** 2) / rotation + speed * airborne + 0.55 * airborne ** 2);
  const a = level(x, z, dir === 1 ? -Math.PI / 2 : Math.PI / 2);
  a.alt = airborne * 9.4 * smooth(airborne / 4);
  a.speed = (speed * groundRun) / rotation + 1.1 * airborne;
  a.pitch = 0.17 * smooth((seconds - rotation + 3) / 5);
  a.gear = 1 - smooth((airborne - 2) / 6);
  a.flaps = 0.44 * (1 - smooth((airborne - 18) / 16));
  return a;
}
export function routeGuide(p: Plane, preview?: Order): XY[] {
  const subject = { ...p };
  let planned: Phase[] | undefined;
  if (preview === 'taxi' || preview === 'far' || preview?.startsWith('taxi')) {
    subject.entry =
      physicalStrip(subject.strip) === '32R'
        ? 'C1'
        : preview === 'far' || preview === 'taxiW1'
          ? 'W1'
          : preview === 'taxiW2'
            ? 'W2'
            : preview === 'taxiC1'
              ? 'C1'
              : subject.type === 'B738'
                ? 'W2'
                : 'C1';
    subject.taxiQueued = false;
    planned =
      physicalStrip(subject.strip) === '32L'
        ? runways[subject.strip].direction === -1
          ? ['taxi', 'crossOut', 'bravo', 'lineup']
          : ['taxi', 'crossOut', 'bravo']
        : runways[subject.strip].direction === -1
          ? ['taxi', 'lineup']
          : ['taxi'];
  } else if (preview === 'cross') {
    planned = subject.arriving ? ['crossIn'] : ['crossOut', 'bravo'];
  } else if (preview === 'lineup') {
    planned = ['lineup'];
  } else if (preview === 'holdShort') {
    planned = [];
  } else if (preview === 'depart') {
    planned = ['lineup'];
  } else if (preview === 'clear') {
    subject.phase = 'final';
    planned = ['land'];
  } else if (preview === 'park') {
    planned = ['park'];
  } else if (preview === 'change' || preview === 'reverse') {
    subject.strip = preview === 'change' ? parallel(subject.strip) : reciprocal(subject.strip);
    planned = subject.arriving
      ? ['land']
      : physicalStrip(subject.strip) === '32L'
        ? runways[subject.strip].direction === -1
          ? ['taxi', 'crossOut', 'bravo', 'lineup']
          : ['taxi', 'crossOut', 'bravo']
        : runways[subject.strip].direction === -1
          ? ['taxi', 'lineup']
          : ['taxi'];
  }
  const phases: Partial<Record<Phase, Phase[]>> = {
    gate: ['push', 'taxi'],
    push: ['push', 'taxi'],
    ready: ['taxi', 'crossOut', 'bravo'],
    taxi: ['taxi'],
    taxiQueue: ['taxiQueue'],
    taxiC1: ['taxiC1'],
    groundQueue: p.queuedGroundPhase ? [p.queuedGroundPhase] : [],
    crossWait: ['crossOut', 'bravo'],
    crossOut: ['crossOut', 'bravo'],
    bravo: ['bravo'],
    hold: ['lineup'],
    lineup: ['lineup'],
    inbound: ['land'],
    final: ['land'],
    land: ['land'],
    returnWait: ['crossIn'],
    crossIn: ['crossIn'],
    park: ['park'],
    groundHold: p.heldPhase ? [p.heldPhase] : [],
    exit: ['park'],
  };
  const path = (planned ?? phases[subject.phase] ?? []).flatMap(
    (phase) => curveFor(subject, phase).p,
  );
  if (!planned && ['hold', 'lineup', 'lined', 'depart'].includes(subject.phase))
    path.push(
      ...(runways[subject.strip].direction === 1
        ? [line[subject.entry]]
        : [
            [
              runways[subject.strip].start + runways[subject.strip].length - 55,
              runways[subject.strip].z,
            ] as XY,
          ]),
      runways[subject.strip].direction === 1
        ? [runways[subject.strip].start + runways[subject.strip].length, runways[subject.strip].z]
        : [runways[subject.strip].start, runways[subject.strip].z],
    );
  if (planned?.includes('land') || ['inbound', 'final'].includes(subject.phase))
    path.unshift([
      runways[subject.strip].touchdown - runways[subject.strip].direction * 170,
      runways[subject.strip].z,
    ]);
  return path;
}
