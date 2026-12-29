import { onAirportChange, kix, fuk, kixSpots, kixSigns, kixExit } from '../content/airports/kansai';
import { fukSpots, fukSigns, fukExit, fukTower } from '../content/airports/fukuoka';
import { fromPoints, taxiProgress, point, type Curve } from '../content/airports/ground-curve';
import { clamp, smooth, mix, runways, level, flying, type Pose } from './flightpath';
export { clamp, smooth, mix, runways, type Pose } from './flightpath';
import {
  entryLane,
  timing,
  taxiDuration,
  taxiMotion,
  type Aircraft,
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
export type { XY } from '../content/airports/types';
import type { XY } from '../content/airports/types';
import { activeAirport } from '../content/airports';
import { lengths } from '../content/aircraft/catalog';
import {
  spots as itmSpots,
  hold,
  line,
  exit as itmExit,
  crossEnd,
  returnStop,
} from '../content/airports/rjoo';
export { lengths, spans } from '../content/aircraft/catalog';
import { signs as itmSigns, apronAircraft as parked } from '../content/airports/rjoo';
import type { ViewerLivery } from './real-aircraft';
export { hold, line };
const parkedKix: readonly (readonly [number, Aircraft, ViewerLivery])[] = [
  [10, 'B77W', 'SIA'],
  [11, 'A320', 'APJ'],
  [12, 'B77W', 'UAE'],
  [20, 'A320', 'JST'],
  [21, 'B738', 'JJA'],
  [22, 'A320', 'VJC'],
  [24, 'B77W', 'BAW'],
];
const parkedFuk: readonly (readonly [number, Aircraft, ViewerLivery])[] = [
  [7, 'A320', 'SFJ'],
  [51, 'B738', 'JJA'],
  [55, 'A320', 'CEB'],
];
export let spots = kix ? kixSpots : fuk ? fukSpots : itmSpots,
  signs = kix ? kixSigns : fuk ? fukSigns : itmSigns,
  apronAircraft: readonly (readonly [number, Aircraft, ViewerLivery])[] = kix
    ? parkedKix
    : fuk
      ? parkedFuk
      : parked;
let exit = kix ? kixExit : fuk ? fukExit : itmExit;
export interface Airport {
  islands?: XY[][];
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
export let tower: XY = kix ? [2850, 1440] : fuk ? fukTower : activeAirport.tower;
onAirportChange(() => {
  spots = kix ? kixSpots : fuk ? fukSpots : itmSpots;
  signs = kix ? kixSigns : fuk ? fukSigns : itmSigns;
  apronAircraft = kix ? parkedKix : fuk ? parkedFuk : parked;
  exit = kix ? kixExit : fuk ? fukExit : itmExit;
  tower = kix ? [2850, 1440] : fuk ? fukTower : activeAirport.tower;
  curves.clear();
});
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
const curves = new Map<string, Curve>();

export function kixHoldX(strip: Strip, entry: 'W1' | 'W2' | 'C1'): number {
  if (strip === '32R') return entry === 'W2' ? 1371.5 : 887;
  if (strip === '14L') return entry === 'W2' ? 3925.4 : 4355;
  if (strip === '32L') return entry === 'W2' ? 506.6 : 22;
  return entry === 'W2' ? 3506.5 : 3989.3;
}

export function fukHoldX(strip: Strip, entry: 'W1' | 'W2' | 'C1'): number {
  if (strip === '32R') return entry === 'W2' ? 475 : 57;
  if (strip === '14L') return entry === 'W2' ? 2350 : 2750;
  if (strip === '32L') return entry === 'W2' ? 660 : 304;
  return entry === 'W2' ? 2350 : 2748;
}

export interface Inspection extends Pose {
  travel: number;
}
export function inspectionPose(game: Tower): Inspection | undefined {
  const c = game.activeClosure;
  if (!c || game.time < c[0] || game.time >= c[1]) return;
  const short = game.occupied(game.near)?.phase === 'lined';
  const key = (kix ? 'kix-' : fuk ? 'fuk-' : '') + (short ? 'inspection-c2' : 'inspection-c1');
  let path = curves.get(key);
  if (!path) {
    if (kix) {
      const end: XY[] = short
        ? [
            [1865, 2300],
            [1833.5, 2270],
            [1833.5, 2155],
          ]
        : [
            [1020, 2300],
            [986.5, 2270],
            [986.5, 2155],
          ];
      path = fromPoints([[3925.4, 2155], [3925.4, 2268], [3895, 2300], ...end]);
    } else if (fuk) {
      const end: XY[] = short
        ? [
            [725, 210.3],
            [695, 238],
            [695, 295],
          ]
        : [
            [255, 210.3],
            [227, 238],
            [227, 295],
          ];
      path = fromPoints([[2380, 295], [2380, 238], [2350, 210.3], ...end]);
    } else {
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
    }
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
  if (kix) return [gate, [a[0], 1878], [a[0] + 12, 1906], [a[0] + 33, 1916]];
  if (fuk) {
    if (p.spot >= 50) return [gate, [a[0], -192], [a[0] + 12, -170], [a[0] + 32, -158]];
    if (p.spot <= 12) return [gate, [a[0], 492], [a[0] + 12, 468], [a[0] + 32, 456]];
    return [gate, [a[0], 426], [a[0] + 12, 408], [a[0] + 32, 398]];
  }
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
  if (fuk) {
    const r = runways[p.strip],
      d = r.direction,
      z = r.z,
      side = z === 0 ? -1 : 1;
    const [ex, ez] = exit[p.strip],
      x = spots[p.spot]![0][0],
      turn = fukHoldX(p.strip, p.entry),
      intl = p.spot >= 50;
    const push = pushLine(p);
    switch (phase) {
      case 'push':
        return push;
      case 'taxi':
        if (z === 0) {
          if (intl) {
            return [
              push.at(-1)!,
              [x + 36, -132],
              [turn + 34 * d, -132],
              [turn + 10 * d, -106],
              [turn, -68],
            ];
          }
          return d === 1
            ? [
                push.at(-1)!,
                [x + 30, 374],
                [-160, 374],
                [-215, 330],
                [-215, -90],
                [-160, -132],
                [turn - 28, -132],
                [turn, -96],
                [turn, -68],
              ]
            : [
                push.at(-1)!,
                [x + 30, 374],
                [3005, 374],
                [3060, 330],
                [3060, -90],
                [3005, -132],
                [turn + 28, -132],
                [turn, -96],
                [turn, -68],
              ];
        }
        if (!intl) {
          return [
            push.at(-1)!,
            [x + 30, 374],
            [turn + 34 * d, 374],
            [turn + 10 * d, 326],
            [turn, 278],
          ];
        }
        return d === 1
          ? [
              push.at(-1)!,
              [x + 30, -132],
              [-160, -132],
              [-215, -90],
              [-215, 330],
              [-160, 374],
              [turn - 28, 374],
              [turn, 320],
              [turn, 278],
            ]
          : [
              push.at(-1)!,
              [x + 30, -132],
              [3005, -132],
              [3060, -90],
              [3060, 330],
              [3005, 374],
              [turn + 28, 374],
              [turn, 320],
              [turn, 278],
            ];
      case 'lineup':
        return z === 0
          ? [
              [turn, -68],
              [turn, -26],
              [turn + 15 * d, -5],
              [turn + 40 * d, 0],
              [turn + 68 * d, 0],
            ]
          : [
              [turn, 278],
              [turn, 240],
              [turn + 15 * d, 215],
              [turn + 40 * d, 210.3],
              [turn + 68 * d, 210.3],
            ];
      case 'land':
        if (!intl && z === 0) {
          return d === 1
            ? [
                [r.touchdown, 0],
                [1880, 0],
                [2180, 6],
                [2285, 35],
                [2301, 80],
                [2301, 125],
              ]
            : [
                [r.touchdown, 0],
                [950, 0],
                [650, 6],
                [544, 35],
                [528, 80],
                [528, 125],
              ];
        }
        return [
          [r.touchdown, z],
          [ex - 425 * d, z],
          [ex - 245 * d, z + 28 * side],
          [ex - 35 * d, ez - 14 * side],
          [ex, ez],
        ];
      case 'crossIn':
        return d === 1
          ? [
              [2301, 125],
              [2301, 175],
              [2301, 245],
              [2302, 295],
              [2302, 325],
            ]
          : [
              [528, 125],
              [528, 175],
              [529, 245],
              [529, 295],
              [529, 325],
            ];
      case 'park': {
        const leadZ = p.spot <= 12 ? 495 : 425;
        if (z === 0 && intl) {
          const offset = x < ex ? 42 : -42;
          return [
            [ex, ez],
            [ex - 20 * d, -96],
            [x + offset, -96],
            [x + offset * 0.4, -196],
            [x, -218],
            stand(p.spot, p.type),
          ];
        }
        if (z > 0 && !intl) {
          const offset = x < ex ? 42 : -42;
          return [
            [ex, ez],
            [ex - 20 * d, 338],
            [x + offset, 338],
            [x + offset * 0.4, leadZ - 22],
            [x, leadZ],
            stand(p.spot, p.type),
          ];
        }
        const perimX = d === 1 ? 3090 : -245;
        if (z === 0 && !intl) {
          if (!p.perimeterBypass) {
            const cx = d === 1 ? 2302 : 529;
            const offset = x < cx ? 42 : -42;
            return [
              [cx, 325],
              [cx - 14 * d, 338],
              [x + offset, 338],
              [x + offset * 0.4, leadZ - 22],
              [x, leadZ],
              stand(p.spot, p.type),
            ];
          }
          const cx = d === 1 ? 2301 : 528;
          const offset = x < perimX ? 42 : -42;
          return [
            [cx, 125],
            [cx + 28 * d, 96],
            [perimX - 35 * d, 96],
            [perimX, 130],
            [perimX, 305],
            [perimX - 35 * d, 338],
            [x + offset, 338],
            [x, leadZ],
            stand(p.spot, p.type),
          ];
        }
        const offset = x < perimX ? 42 : -42;
        return [
          [ex, ez],
          [ex + 25 * d, 338],
          [perimX - 35 * d, 338],
          [perimX, 305],
          [perimX, -60],
          [perimX - 35 * d, -96],
          [x + offset, -96],
          [x, -218],
          stand(p.spot, p.type),
        ];
      }
      default:
        return [stand(p.spot, p.type), stand(p.spot, p.type)];
    }
  }
  if (kix) {
    const r = runways[p.strip],
      d = r.direction,
      z = r.z,
      side = z === 0 ? 1 : -1;
    const [ex, ez] = exit[p.strip],
      x = spots[p.spot]![0][0],
      turn = kixHoldX(p.strip, p.entry);
    const push = pushLine(p);
    switch (phase) {
      case 'push':
        return push;
      case 'taxi':
        if (z === 0)
          return [
            push.at(-1)!,
            [2250, 1916],
            [2195.4, 1859],
            [2195.3, 1564],
            [2134, 1505],
            [2083, 1506],
            [2033.1, 1457],
            [2033.2, 245],
            ...(d === 1
              ? ([
                  [1995, 200.2],
                  [turn + 56, 200.2],
                  [turn + 14, 180],
                  [turn, 146],
                  [turn, 108],
                ] as XY[])
              : ([
                  [2072, 200.2],
                  [turn - 56, 200.2],
                  [turn - 14, 180],
                  [turn, 146],
                  [turn, 108],
                ] as XY[])),
          ];
        return d === 1
          ? [
              push.at(-1)!,
              ...(x > 3260
                ? ([
                    [3226, 1916],
                    [3197, 1926],
                    [3150, 1990],
                    [3123, 2000],
                    [2982, 2000],
                    [2942, 2017],
                    [2908, 2083],
                    [2872, 2100],
                  ] as XY[])
                : x > 2500
                  ? ([
                      [2465, 1916],
                      [2426, 1946],
                      [2426, 2064],
                      [2390, 2100],
                    ] as XY[])
                  : ([
                      [2235, 1916],
                      [2195.4, 1946],
                      [2195.4, 2064],
                      [2155, 2100],
                    ] as XY[])),
              [turn + 50, 2100],
              [turn + 15, 2115],
              [turn, 2156],
              [turn, 2200],
            ]
          : [
              push.at(-1)!,
              [x - 5, 1916],
              [x - 35, 1940],
              [x - 35, 1975],
              [x, 2000],
              ...(turn > 4100
                ? ([
                    [4206, 2000],
                    [4256, 2050],
                    [4338, 2117],
                    [4355, 2155],
                    [4355, 2200],
                  ] as XY[])
                : ([
                    [3885, 2000],
                    [3915, 2022],
                    [3925.4, 2065],
                    [3925.4, 2200],
                  ] as XY[])),
            ];
      case 'lineup':
        return z === 0
          ? [
              [turn, 108],
              [turn, 44],
              [turn + 15 * d, 10],
              [turn + 40 * d, 0],
              [turn + 70 * d, 0],
            ]
          : [
              [turn, 2200],
              [turn, 2260],
              [turn + 15 * d, 2290],
              [turn + 40 * d, 2300],
              [turn + 70 * d, 2300],
            ];
      case 'land':
        return z === 0 && d === 1
          ? [
              [320, 0],
              [2020, 0],
              [2156, 21],
              [2283, 75],
              [2348, 112],
              [2365, 132],
              [ex, ez],
            ]
          : [
              [r.touchdown, z],
              [ex - 475 * d, z],
              [ex - 290 * d, z + 45 * side],
              [ex - 40 * d, ez - 25 * side],
              [ex, ez],
            ];
      case 'park': {
        if (z === 0) {
          const step: XY[] =
            x > 3340
              ? [
                  [3123, 2000],
                  [3226, 1916],
                ]
              : x > 2840
                ? [
                    [2622, 2000],
                    [2725, 1916],
                  ]
                : [
                    [2141, 2000],
                    [2195, 1958],
                    [2250, 1916],
                  ];
          return [
            [ex, ez],
            [ex, 174],
            [ex - d * 40, 200],
            [1933 + 60 * d, 200],
            [1933, 250],
            [1933, 1944],
            [1948, 1984],
            [1990, 2000],
            ...step,
            [x - 52, 1916],
            [x - 15, 1901],
            [x, 1865],
            stand(p.spot, p.type),
          ];
        }
        if (x >= ex + 95)
          return [
            [ex, ez],
            [ex, 2035],
            [ex + 38, 2000],
            [x - 95, 2000],
            [x - 52, 1916],
            [x - 15, 1901],
            [x, 1865],
            stand(p.spot, p.type),
          ];
        if (x <= ex - 95)
          return [
            [ex, ez],
            [ex, 2035],
            [ex - 38, 2000],
            [x + 95, 2000],
            [x + 52, 1916],
            [x + 15, 1901],
            [x, 1865],
            stand(p.spot, p.type),
          ];
        return [
          [ex, ez],
          [ex, 2035],
          [ex - 40, 2000],
          [ex - 135, 2000],
          [ex - 92, 1916],
          [x - 25, 1916],
          [x, 1865],
          stand(p.spot, p.type),
        ];
      }
      default:
        return [stand(p.spot, p.type), stand(p.spot, p.type)];
    }
  }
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
      if (p.spot === 16 || p.spot === 20) {
        const turn: XY[] =
          p.spot === 16
            ? [
                [2400, 425],
                [2369, 470],
              ]
            : [[2510, 437]];
        return [...join, ...turn, lead, stand(p.spot, p.type)];
      }
      const approach: XY[] =
        p.spot === 13 || p.spot === 12
          ? [
              [2124, 507],
              [2120, 565],
            ]
          : p.spot === 9 || p.spot === 10
            ? [
                [1889, 507],
                [1889, 563],
              ]
            : [lead];
      // Turn from the parallel lane into the lead line without reversing.
      return [
        ...join,
        ...(p.spot === 13 || p.spot === 12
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
  const k = [p.spot, p.type, p.strip, p.entry, p.taxiQueued, p.perimeterBypass, phase].join('/');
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
  if ((p.phase === 'groundHold' && p.heldPhase) || p.groundResume) {
    const phase = p.heldPhase ?? p.phase;
    const motion = taxiMotion(p, t);
    const sample = ground(p, phase, motion.elapsed, taxiDuration(phase));
    sample.speed *= motion.rate;
    return sample;
  }
  if (
    p.expediteAt !== undefined &&
    p.expediteEnd !== undefined &&
    ['land', 'crossIn', 'crossOut', 'lineup'].includes(p.phase)
  ) {
    const origDuration = p.expediteEnd - p.start;
    const virtualElapsed =
      t <= p.expediteAt ? t - p.start : p.expediteAt - p.start + (t - p.expediteAt) * 1.45;
    return ground(p, p.phase, virtualElapsed, origDuration);
  }
  const elapsed = t - p.start,
    duration = p.end - p.start;
  switch (p.phase) {
    case 'gate':
      return level(...stand(p.spot, p.type), standYaw(p.spot));
    case 'climb':
      return departure(p, t - (p.climbStart ?? p.start - timing.roll));
    case 'done':
      if (p.arriving) return level(...stand(p.spot, p.type), standYaw(p.spot));
      return departure(p, t - (p.climbStart ?? p.end - timing.roll));
    case 'ready':
      return level(...pushLine(p).at(-1)!, Math.PI / 2);
    case 'crossWait':
      return { ...level(...hold.C1, Math.PI / 4), flaps: 0.44 };
    case 'hold':
      return ground(p, 'lineup', 0, timing.lineup);
    case 'lined':
      return ground(p, 'lineup', timing.lineup, timing.lineup);
    case 'returnWait':
      if (fuk) return level(runways[p.strip].direction === 1 ? 2301 : 528, 125, Math.PI);
      return level(...returnStop, -2.58);
    case 'exit':
      if (fuk && p.spot < 40 && physicalStrip(p.strip) === '32L')
        return ground(p, 'crossIn', timing.cross, timing.cross);
      if (kix || fuk) return ground(p, 'land', timing.land, timing.land);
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
    start = kix
      ? kixHoldX(p.strip, p.entry) + 70 * dir
      : fuk
        ? fukHoldX(p.strip, p.entry) + 68 * dir
        : dir === 1
          ? baseStart
          : runways[p.strip].start + runways[p.strip].length - 55,
    z = kix || fuk ? runways[p.strip].z : baseZ,
    rotation =
      p.type === 'DH8D'
        ? 27
        : p.type === 'E170'
          ? 31
          : p.type === 'A320'
            ? 34
            : p.type === 'B77W'
              ? 41
              : p.type === 'B788'
                ? 39
                : 36;
  const speed =
    p.type === 'DH8D'
      ? 59
      : p.type === 'E170'
        ? 66
        : p.type === 'A320'
          ? 74
          : p.type === 'B77W'
            ? 80
            : p.type === 'B788'
              ? 77
              : 75;
  const climbRate = p.type === 'DH8D' ? 8.6 : p.type === 'B77W' ? 9.1 : 9.4;
  const straightX = (sec: number): number => {
    const gr = Math.min(rotation, sec);
    const ab = Math.max(0, sec - rotation);
    return start + dir * ((0.5 * speed * gr ** 2) / rotation + speed * ab + 0.55 * ab ** 2);
  };
  const groundRun = Math.min(rotation, seconds);
  const airborne = Math.max(0, seconds - rotation);
  const baseYaw = dir === 1 ? -Math.PI / 2 : Math.PI / 2;
  let x = straightX(seconds);
  let curZ = z;
  let yaw = baseYaw;
  let bank = 0;
  if (p.climbTurn && p.climbTurnAt !== undefined && p.climbStart !== undefined) {
    const s0 = p.climbTurnAt - p.climbStart;
    if (seconds > s0) {
      const turnDur = 18;
      const steps = 24;
      const dt = (seconds - s0) / steps;
      x = straightX(s0);
      curZ = z;
      for (let i = 0; i < steps; i++) {
        const tau = s0 + (i + 0.5) * dt;
        const u = clamp((tau - s0) / turnDur);
        const theta = (Math.PI / 6) * smooth(u);
        const hdg = baseYaw - p.climbTurn * theta;
        const v = tau <= rotation ? (speed * tau) / rotation : speed + 1.1 * (tau - rotation);
        x += -v * Math.sin(hdg) * dt;
        curZ += -v * Math.cos(hdg) * dt;
      }
      const uEnd = clamp((seconds - s0) / turnDur);
      yaw = baseYaw - p.climbTurn * (Math.PI / 6) * smooth(uEnd);
      bank = -p.climbTurn * 0.34 * 4 * uEnd * (1 - uEnd);
    }
  }
  const a = level(x, curZ, yaw);
  a.bank = bank;
  a.alt = airborne * climbRate * smooth(airborne / 4);
  a.speed = (speed * groundRun) / rotation + 1.1 * airborne;
  a.pitch = 0.17 * smooth((seconds - rotation + 3) / 5);
  a.gear = 1 - smooth((airborne - 2) / 6);
  a.flaps = 0.44 * (1 - smooth((airborne - 18) / 16));
  return a;
}
export function routeGuide(p: Plane, preview?: Order, alternateSpot?: number): XY[] {
  const subject = { ...p };
  let planned: Phase[] | undefined;
  if (preview === 'far' && subject.arriving && subject.phase === 'returnWait') {
    subject.perimeterBypass = true;
    planned = ['park'];
  } else if (preview === 'spotChange' && alternateSpot !== undefined) {
    subject.spot = alternateSpot;
    planned = subject.phase === 'returnWait' ? ['crossIn', 'park'] : ['park'];
  } else if (preview === 'taxi' || preview === 'far' || preview?.startsWith('taxi')) {
    subject.entry =
      kix || fuk
        ? preview === 'taxiW2'
          ? 'W2'
          : 'C1'
        : physicalStrip(subject.strip) === '32R'
          ? 'C1'
          : preview === 'far' || preview === 'taxiW1'
            ? 'W1'
            : preview === 'taxiW2'
              ? 'W2'
              : preview === 'taxiC1'
                ? 'C1'
                : subject.heavy
                  ? 'W1'
                  : subject.type === 'B738' || subject.type === 'A320'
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
  if ((kix || fuk) && planned)
    planned = planned.filter((phase) => phase !== 'crossOut' && phase !== 'bravo');
  const path = (planned ?? phases[subject.phase] ?? []).flatMap(
    (phase) => curveFor(subject, phase).p,
  );
  if (!planned && ['hold', 'lineup', 'lined', 'depart'].includes(subject.phase))
    path.push(
      ...(kix
        ? [
            [
              kixHoldX(subject.strip, subject.entry) + 70 * runways[subject.strip].direction,
              runways[subject.strip].z,
            ] as XY,
          ]
        : fuk
          ? [
              [
                fukHoldX(subject.strip, subject.entry) + 68 * runways[subject.strip].direction,
                runways[subject.strip].z,
              ] as XY,
            ]
          : runways[subject.strip].direction === 1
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
