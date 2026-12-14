import * as T from 'three';
import { type Instances, Surface, seeded } from './geometry';
import { distance, lerp, type XY } from './itami';
import type { Quality } from './interface';

import type { Streets } from './geography';

/** Painted carriageways under the last mile of the approach and across the
 * perimeter. All stretches share three draw calls, independent of road count. */
export function streets(scene: T.Scene, plan: Streets, quality: Quality): void {
  const edges = new Surface(16),
    asphalt = new Surface(17),
    marks = new Surface(7);
  for (const [w, bridge, path] of plan.road) {
    if (quality === 'lite' && w < 6) continue;
    const surface = bridge ? 0.34 : -0.251 + 0.002 * w;
    if (w > 4) edges.ribbon(path, w + (w < 7 ? 1.13 : 2.26), surface - 0.031);
    asphalt.ribbon(path, w, surface);
    if (w < 7) continue;
    for (const side of [-1, 1]) marks.ribbon(path, 0.14, surface + 0.016, side * (w * 0.5 - 0.43));
    for (let i = 1; i < path.length; i++) {
      const a = path[i - 1]!,
        b = path[i]!;
      const dist = distance(a, b);
      for (let j = 5; j < dist - 6; j += 12)
        marks.ribbon([lerp(a, b, j / dist), lerp(a, b, (j + 4.9) / dist)], 0.18, surface + 0.012);
    }
  }
  edges.place(scene, new T.MeshLambertMaterial({ color: '#999995' }), false);
  asphalt.place(scene, new T.MeshLambertMaterial({ color: '#53575a' }), false);
  marks.place(scene, new T.MeshLambertMaterial({ color: '#dad6cb' }), false);
}

// The Tsubasa Park boundary is mapped. Layout, paths, parked cars and the
// low, roofed viewing area are approximations for the simulated landscape.
export function observationPark(
  scene: T.Scene,
  grass: Surface,
  park: XY[],
  fixtures: Instances,
): void {
  const walk = new Surface(18),
    bays = new Surface(),
    paint = new Surface();
  grass.polygon(park, -0.312);
  const path: XY[] = [
    [-263, -154],
    [-285, -82],
    [-304, -43],
    [-301, 25],
    [-273, 67],
    [-230, 98],
    [-195, 124],
  ];
  walk.ribbon(path, 4.8, -0.181);
  walk.ribbon(
    [
      [-302, -1],
      [-268, 4],
      [-232, 10],
      [-201, 22],
    ],
    4.2,
    -0.183,
  );
  walk.ribbon(
    [
      [-270, 73],
      [-256, 36],
      [-246, -17],
      [-289, -68],
    ],
    2.8,
    -0.185,
  );
  walk.ribbon(
    [
      [-288, -76],
      [-232, -71],
      [-213, -43],
      [-205, -21],
    ],
    3.1,
    -0.18,
  );
  walk.rect(-291, -9, 24, 39, -0.174);
  for (const f of [-1, 1]) {
    for (let i = 0; i <= 5; i++)
      fixtures.box(-289 + f * 5.1, 1.63, -25 + 6.3 * i, 0.21, 3.62, 0.21, '#908678');
    fixtures.box(-289 + f * 5.1, 3.23, -9.2, 0.34, 0.53, 34, '#b1ab9b');
  }
  fixtures.box(-289, 3.57, -9.1, 13.5, 0.39, 34.4, '#ebebdf');
  for (let i = 0; i < 11; i++)
    fixtures.box(-295.25 + i * 1.25, 3.8, -9.1, 0.072, 0.08, 34.4, '#9f9d94');
  for (let i = 0; i < 5; i++) {
    fixtures.box(-284, 0.39, -21 + 6 * i, 0.9, 0.62, 3.1, '#917454');
    fixtures.box(-285, 0.25, -21 + 6 * i, 0.4, 0.4, 2.9, '#605b54');
  }
  const r = seeded(987);
  const palette = ['#e2e1de', '#bfbdb7', '#dad8d3', '#47413d', '#354459', '#efefec', '#8b3935'];
  bays.rect(-383, -58, 68, 86, -0.205);
  for (let i = 0; i < 4; i++) {
    const x = -408 + 16.6 * i;
    for (const f of [-1, 1]) {
      paint.rect(x + f * 5.4, -58, 0.12, 82, -0.168);
      for (let j = 0; j < 33; j++) {
        const z = -98.8 + j * 2.53;
        paint.rect(x + f * 2.6, z, 5.2, 0.13, -0.163);
        if (r() > 0.72 || j === 32) continue;
        const cx = x + f * 2.75,
          cz = z + 1.28;
        const col = palette[Math.floor(r() * palette.length)]!;
        const h = 0.52 + r() * 0.26;
        fixtures.box(cx, 0.39, cz, 4.36, 0.94, 1.81, col);
        fixtures.box(cx, 0.8 + h * 0.43, cz, 3.13, h, 1.74, '#293439');
        fixtures.box(cx, 1 + h * 0.74, cz, 2.92, 0.13, 1.68, col);
      }
    }
  }
  walk.place(scene, new T.MeshStandardMaterial({ color: '#bcac93', roughness: 0.91 }));
  bays.place(scene, new T.MeshLambertMaterial({ color: '#656665' }));
  paint.place(scene, new T.MeshLambertMaterial({ color: '#ecebe2' }));
}
