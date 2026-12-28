import * as T from 'three';
import { jetways } from './jetbridge';
import type { Tower } from './operations';
import { kixSpots } from '../content/airports/kansai';
import { Instances, Signage, seeded } from './geometry';
import type { Airport, XY } from './itami';

function rect(x: number, z: number, w: number, h: number): XY[] {
  return [
    [x - w / 2, z - h / 2],
    [x + w / 2, z - h / 2],
    [x + w / 2, z + h / 2],
    [x - w / 2, z + h / 2],
  ];
}
export const islands = [
  rect(2000, 400, 4520, 1260),
  rect(2000, 1900, 4100, 1260),
  rect(3180, 1150, 130, 250),
  rect(2000, 1150, 70, 250),
];
export const layout: Airport = {
  islands,
  taxi: [
    [
      'B',
      [
        [100, 180],
        [3900, 180],
      ],
    ],
    [
      'A',
      [
        [340, 2120],
        [3660, 2120],
      ],
    ],
    [
      'B2',
      [
        [600, 350],
        [3180, 350],
        [3180, 2040],
        [650, 2040],
      ],
    ],
    [
      'A2',
      [
        [600, 1880],
        [3250, 1880],
      ],
    ],
  ],
  edges: [],
  parking: Object.entries(kixSpots),
  apron: [rect(1900, 500, 2650, 400), rect(1900, 1800, 2650, 400), rect(1900, 2040, 2620, 195)],
  terminal: [rect(1945, 650, 2150, 110), rect(1945, 1650, 2150, 110), rect(1920, 1490, 530, 212)],
  bridge: [],
  rail: [
    [
      [2000, 800],
      [2000, 1450],
      [3510, 1450],
      [4900, 4900],
    ],
  ],
  hold: [[[340, 2210]], [[3660, 2210]]],
};
for (const [id, [lead]] of Object.entries(kixSpots)) {
  const x = lead[0];
  if (+id < 20) layout.taxi.push(['B3', [[x, 350], lead]]);
  else layout.taxi.push(['A3', [lead, [x - 90, 1920], [x - 150, 2020], [x - 150, 2120]]]);
}
for (const d of [1, -1]) {
  const turn = d === 1 ? 340 : 3660;
  layout.taxi.push([
    d === 1 ? 'C1' : 'C2',
    [
      [turn + 70 * d, 2120],
      [turn, 2150],
      [turn, 2260],
      [turn + 15 * d, 2290],
      [turn + 40 * d, 2300],
      [turn + 70 * d, 2300],
    ],
  ]);
  for (const side of [1, -1]) {
    const z = side === 1 ? 0 : 2300,
      x = 2000 + (side === 1 ? 520 : 770) * d;
    layout.taxi.push([
      side === 1 ? 'B4' : 'A4',
      [
        [x - 310 * d, z],
        [x - 180 * d, z + 25 * side],
        [x - 40 * d, z + 100 * side],
        [x, z + 140 * side],
        [x, z + side * 350],
      ],
    ]);
  }
}
export function kansaiScene(scene: T.Scene, evening: boolean, game: Tower): (t: number) => void {
  const bridges = jetways(scene, game);
  const b = new Instances(),
    signs = new Signage(),
    rand = seeded(456);
  const sea = new T.Mesh(
    new T.PlaneGeometry(80000, 80000),
    new T.MeshStandardMaterial({ color: 0x23677e, roughness: 0.34, metalness: 0.22 }),
  );
  sea.rotation.x = -Math.PI / 2;
  sea.position.y = -7;
  scene.add(sea);
  for (const island of islands) {
    const [x, z] = island[0]!,
      [u, v] = island[2]!;
    b.box((x + u) / 2, -5, (z + v) / 2, u - x, 9.4, v - z, '#85857b');
  }
  for (let i = 0; i < 850; i++)
    b.box(
      rand() * 10000 - 3000,
      -6.97,
      rand() * 8500 - 3000,
      6 + rand() * 40,
      0.03,
      0.55,
      '#6292a3',
    );
  for (const side of [1, -1]) {
    const z = side === 1 ? 650 : 1650;
    for (let j = 0; j < 14; j++) {
      const x = 970 + 150 * j;
      b.box(x, 9, z, 150, 18, 110, '#c9cbd0');
      b.box(x, 10, z - 55 * side, 150, 9, 1, evening ? '#eec284' : '#335467');
      for (let i = -7; i <= 7; i++) {
        b.box(x + i * 10, 10, z - 56 * side, 0.4, 12, 1, '#d6d6d4');
        b.box(x + i * 10, 19, z, 9.93, 2, 116, '#e6e7e9');
      }
      const spot = j + (side === 1 ? 1 : 21),
        ox = x + side * 23,
        oz = z - side * 68;
      b.box(ox, 5.5, z - side * 60, 4, 3.3, 16, '#c4cbd1');
      b.box(ox, 5.5, z - side * 60, 4.15, 1.3, 16, '#31435a');
      b.box(ox, 2, oz, 1.6, 4, 1.6, '#596267');
      b.box(ox, 5.5, oz, 5.3, 3.7, 5.3, '#d9dcdf');
      if (game.planes.some((p) => p.spot === spot))
        bridges.connect([[ox, oz], kixSpots[spot]![1]], spot);
      else b.box(ox - side * 5, 5.5, oz - side * 6, 3.6, 3.2, 15, '#b2bdc2', 0.68);
      signs.text(
        String(spot),
        [ox, 11, z - side * 57],
        [-side * 7, 0, 0],
        [0, 5, 0],
        '#ffce53',
        '#1d2227',
      );
      b.box(x + 55, 11, z - side * 76, 0.5, 22, 0.5, '#777f85');
      b.box(x + 55, 22, z - side * 76, 5, 2, 1, '#ffe4aa');
      for (let i = 0; i < 4; i++) b.box(x - 43 + i * 4, 1, z - side * 76, 3.6, 2, 2, '#e5e4dd');
    }
  }
  for (let i = -17; i <= 17; i++) {
    const y = 42 - 0.057 * i * i;
    b.box(1920 + 15 * i, y / 2, 1490, 15, y, 212, '#546975');
    b.box(1920 + 15 * i, y, 1490, 15.2, 2, 220, '#dde0df');
  }
  signs.text('KANSAI INTERNATIONAL AIRPORT', [1920, 29, 1597], [310, 0, 0], [0, 16, 0]);
  for (let i = 0; i < 9; i++) {
    b.box(1200 + 180 * i, 7, 850, 155, 14, 130, '#899096');
    b.box(1200 + 180 * i, 15, 850, 158, 2, 134, '#e0e1e3');
  }
  b.box(2000, 35, 1300, 19, 70, 19, '#d3d6da');
  b.box(2000, 74, 1300, 36, 9, 36, '#27404a');
  b.box(2000, 80, 1300, 39, 3, 39, '#e2e3df');
  const way = layout.rail[0]!;
  for (let i = 1; i < way.length; i++) {
    const a = way[i - 1]!,
      c = way[i]!;
    b.segment(a, c, 8, 31, 3, '#57616a');
    b.segment(a, c, 4, 24, 4, '#9fa6ad');
    for (let j = 0; j < 32; j++)
      b.box(
        a[0] + ((c[0] - a[0]) * j) / 32,
        -2,
        a[1] + ((c[1] - a[1]) * j) / 32,
        9,
        12,
        9,
        '#949599',
      );
  }
  b.place(scene);
  signs.place(scene);
  return bridges.animate;
}
