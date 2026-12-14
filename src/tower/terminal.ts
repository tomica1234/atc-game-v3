import * as T from 'three';
import { curtainWall, galleryRoof } from './materials';
import { jetways } from './jetbridge';
import type { Tower } from './operations';
import { Instances, seeded, Signage, Surface } from './geometry';
import { distance, lerp, tower, type Airport, type XY } from './itami';

const ivory = '#d8d7d3',
  fascia = '#d3d7da',
  steel = '#9299a0',
  dark = '#424c55',
  ink = '#273440';

// Composite facade based on the OSM wall segments, with continuous floor slabs
// and individually spaced mullions on the airside gallery and finger piers.
export function terminal(scene: T.Scene, data: Airport, game: Tower, evening: boolean) {
  const structure = new Instances(),
    detail = new Instances(),
    glass = new Instances(),
    round = new Instances(),
    lights = new Instances(),
    signs = new Signage(),
    roof = new Surface(10);
  const random = seeded(270);
  const pane = evening ? '#54606a' : '#5d7986';
  const light = evening ? '#ffdf94' : '#ccdae1';
  const frame = (x: number, z: number, w: number, d: number, h: number): XY[] => {
    const p: XY[] = [
      [x - w / 2, z - d / 2],
      [x + w / 2, z - d / 2],
      [x + w / 2, z + d / 2],
      [x - w / 2, z + d / 2],
    ];
    roof.polygon(p, h);
    return p;
  };
  function wall(p: XY[], height: number, large: boolean): void {
    roof.polygon(p, height);
    for (let i = 0; i < p.length; i++) {
      const a = p[i]!,
        b = p[(i + 1) % p.length]!,
        l = distance(a, b);
      if (l < 0.02) continue;
      const angle = Math.atan2(a[1] - b[1], b[0] - a[0]);
      structure.segment(a, b, 2.2, 0.64, 4.9, '#a8aaac', 0.35);
      glass.segment(a, b, (height + 4.4) / 2, 0.46, height - 4.1, pane, 0.19);
      structure.segment(a, b, 4.92, 1.88, 1.4, ivory, 1);
      structure.segment(a, b, height - 1, 1.65, 1.98, fascia, 0.94);
      detail.segment(a, b, height - 0.15, 2.08, 0.23, '#eeeee9', 1.1);
      detail.segment(a, b, height - 2.2, 1.3, 0.39, dark, 0.7);
      if (large) structure.segment(a, b, 9.45, 1.4, 0.91, ivory, 0.6);
      if (l < 1.8) continue;
      const n = Math.ceil(l / (large ? 2.9 : 2.15));
      for (let j = 0; j < n; j++) {
        const [x, z] = lerp(a, b, j / n);
        detail.box(
          x,
          (height + 2.8) / 2,
          z,
          large ? 0.33 : 0.16,
          height - 6,
          large ? 1.52 : 0.66,
          j % 4 === 0 ? fascia : steel,
          angle,
        );
        if (j % 3 === 0) {
          structure.box(x, 2.2, z, 0.68, 4.84, 1.34, ivory, angle);
          detail.box(x, 0.56, z, 0.73, 1.28, 1.44, '#6b7177', angle);
        }
        if (evening && random() < 0.5) {
          const [xx, zz] = lerp(a, b, (j + 0.5) / n);
          lights.box(xx, 6.3 + random() * 1.9, zz, l / n - 0.4, 0.18, 0.48, light, angle);
        }
      }
      for (const y of large ? [6.4, 8.7, 10.9, 13.8] : [6.51, 8.15])
        if (y < height - 1) detail.segment(a, b, y, 0.69, 0.11, '#8e969b', 0.25);
      if (large) {
        detail.segment(a, b, height + 0.56, 0.12, 0.12, steel);
        detail.segment(a, b, height + 1.32, 0.16, 0.14, fascia);
        for (let j = 0; j < n; j++) {
          const [x, z] = lerp(a, b, j / n);
          detail.box(x, height + 0.66, z, 0.1, 1.3, 0.12, steel);
        }
      }
    }
  }
  data.terminal.forEach((p, i) => wall(p, i === 0 ? 16.35 : i === 1 ? 12 : 11.3, i === 0));
  const acUnit = (x: number, h: number, z: number, w: number, d: number): void => {
    structure.box(x, h + 0.22, z, w + 0.5, 0.44, d + 0.5, dark);
    detail.box(x, h + 1, z, w, 1.5, d, fascia);
    detail.box(x, h + 1.79, z, w * 0.89, 0.075, d * 0.7, '#5d6870');
    for (let k = -w * 0.4; k < w * 0.44; k += 1.33)
      round.box(x + k, h + 1.85, z, 1.02, 0.1, 1.02, ink);
  };

  // Airside observation terrace, restaurant level and parapet behind the main hall.
  wall(frame(2138, 759, 140, 55, 25.2), 25.2, false);
  for (const x of [2001, 2274]) {
    structure.box(x, 19.6, 758, 117, 6.35, 48, ivory);
    glass.box(x, 19.53, 733, 116, 4, 2.35, pane);
    detail.box(x, 22.7, 758, 120, 0.48, 51, '#d5d6d5');
    for (let j = 0; j < 37; j++)
      detail.box(x - 56 + j * 3.1, 19.35, 731.73, 0.22, 4.4, 0.43, steel);
    for (const z of [748, 771])
      for (let j = 0; j < 6; j++) acUnit(x - 46 + 18.4 * j, 22.96, z, 12, 4);
  }
  for (let j = 0; j < 57; j++) {
    const x = 1955 + j * 6.5;
    structure.box(x, 17.5, 717, 0.31, 2.5, 0.31, dark);
    detail.box(x, 17.98, 710, 0.15, 3.18, 0.15, steel);
    if (j % 2 === 0) {
      detail.box(x, 16.99, 721, 8, 1.1, 2, '#706455');
      round.box(x - 2.3, 17.89, 721, 2, 1, 2, '#526440');
      round.box(x + 0.5, 17.83, 721, 3.1, 0.85, 2.1, '#62764a');
    }
  }
  structure.box(2139, 20.15, 719, 369, 0.53, 7.2, '#aca094');
  detail.box(2139, 19.6, 710, 368, 0.07, 0.23, '#a4a9ac');
  for (let j = 0; j < 11; j++) acUnit(2078 + j * 11.6, 25.2, 775, 8.4, 3.5);
  signs.text(
    'OSAKA INTERNATIONAL AIRPORT',
    [2138, 22.6, 730.75],
    [-113, 0, 0],
    [0, 5.9, 0],
    '#fdfefa',
    '#263446',
  );
  for (const x of [2020, 2256]) {
    for (let j = 0; j < 4; j++) acUnit(x, 11.32, 628 + j * 17, 11, 6);
    detail.box(x, 11.64, 661, 1.2, 0.85, 94, dark);
  }
  const movingBridges = jetways(scene, game);
  for (const [i, p] of data.bridge.entries()) {
    // Leave a safe gap at the aircraft door. Rotundas, telescoping trunks, chassis and cab.
    if (p.length < 2) continue;
    if (movingBridges.connect(p)) {
      const [x, z] = p.at(-2)!;
      round.box(x, 5.54, z, 5.14, 3.64, 5.14, fascia);
      round.box(x, 1.94, z, 1.5, 4.3, 1.5, steel);
      round.box(x, 7.48, z, 5.32, 0.28, 5.32, dark);
      for (let n = 1; n < p.length - 1; n++) {
        structure.segment(p[n - 1]!, p[n]!, 5.55, 3.74, 3.33, ivory, 0.15);
        glass.segment(p[n - 1]!, p[n]!, 5.7, 3.79, 1.29, pane);
      }
      continue;
    }
    const len = distance(p[0]!, p[p.length - 1]!);
    const mobile = len > 12;
    const end = mobile ? lerp(p[0]!, p[p.length - 1]!, 1 - 3 / len) : p[p.length - 1]!;
    const y = mobile ? 5.45 : 5.7;
    for (let k = 1; k < p.length; k++) {
      const a = p[k - 1]!,
        b = k === p.length - 1 ? end : p[k]!;
      if (distance(a, b) < 0.1) continue;
      structure.segment(a, b, y, 3.55, 3.22, i % 4 === 0 ? '#cccccc' : '#dadcda', 0.4);
      detail.segment(a, b, y - 1.66, 3.76, 0.39, dark, 1.1);
      detail.segment(a, b, y + 1.63, 3.8, 0.22, steel, 0.4);
      if (mobile) glass.segment(a, b, y + 0.16, 3.63, 1.21, '#53707e', 0.12);
      const n = Math.max(2, Math.round(distance(a, b) / 2.62));
      for (let j = 0; j < n; j++) {
        const [x, z] = lerp(a, b, j / n);
        detail.box(
          x,
          y,
          z,
          j === 0 ? 0.67 : 0.1,
          3.35,
          3.79,
          steel,
          Math.atan2(a[1] - b[1], b[0] - a[0]),
        );
      }
    }
    if (!mobile) continue;
    const [x, z] = end,
      [cx, cz] = p[0]!;
    round.box(cx, 5.6, cz, 5.5, 4.1, 5.5, fascia);
    round.box(cx, 1.94, cz, 1.5, 4.3, 1.5, steel);
    round.box(cx, 7.88, cz, 5.85, 0.3, 5.85, dark);
    round.box(x, 5.44, z, 4.25, 3.55, 4.25, '#a9aeb2');
    round.box(x, 5.56, z, 4.34, 1.1, 4.34, '#333f48');
    round.box(x, 7.27, z, 4.52, 0.19, 4.52, fascia);
    const [sx, sz] = lerp([cx, cz], end, 0.81);
    const angle = Math.atan2(cz - z, x - cx);
    detail.box(sx, 2.35, sz, 1.25, 3.92, 1.33, steel, angle);
    detail.box(sx, 0.85, sz, 1.12, 0.63, 4.4, fascia, angle);
    for (const f of [-1, 1]) {
      detail.box(
        sx + Math.sin(angle) * f * 1.7,
        0.39,
        sz + Math.cos(angle) * f * 1.7,
        1.16,
        0.85,
        0.85,
        ink,
        angle,
      );
    }
  }

  // The equipment storey under the cab has a straight, gridded facade at Itami.
  const [tx, tz] = tower;
  structure.box(tx, 23, tz, 12.5, 46.3, 14.2, ivory);
  for (const dx of [-4, 0, 4]) detail.box(tx + dx, 23, tz - 7.13, 0.066, 46, 0.1, steel);
  structure.box(tx, 50.55, tz, 16.08, 14.55, 16.08, '#687079');
  for (let i = 0; i <= 8; i++) {
    for (const f of [-1, 1]) {
      detail.box(tx - 8 + i * 2, 50.65, tz + f * 8.1, 0.12, 14.57, 0.12, '#abaeaf');
      detail.box(tx + f * 8.1, 50.65, tz - 8 + i * 2, 0.12, 14.57, 0.12, '#aaaeb1');
    }
    detail.box(tx, 43.4 + i * 1.8, tz, 16.35, 0.16, 16.35, steel);
  }
  structure.box(tx, 58.1, tz, 16.95, 0.76, 16.95, dark);
  structure.box(tx, 59.52, tz, 13, 2.38, 13, ivory);
  structure.box(tx, 60.7, tz, 15.61, 0.35, 15.6, ink);
  const cabin = (y: number, r1: number, r2: number, h: number, color: string): void => {
    const m = new T.Mesh(
      new T.CylinderGeometry(r1, r2, h, 8),
      new T.MeshStandardMaterial({ color, roughness: 0.23, metalness: 0.3 }),
    );
    m.position.set(tx, y, tz);
    m.rotation.y = Math.PI / 8;
    m.castShadow = true;
    scene.add(m);
  };
  cabin(63.36, 9.18, 7.32, 5.13, '#172c39');
  cabin(66.2, 9.35, 9.5, 0.64, '#30373f');
  cabin(66.84, 6, 8.7, 0.69, steel);
  for (let j = 0; j < 8; j++) {
    const a = (j + 0.5) * Math.PI * 0.25,
      dx = Math.cos(a),
      dz = Math.sin(a);
    const post = new T.Mesh(
      new T.CylinderGeometry(0.094, 0.094, 5.6, 6),
      new T.MeshStandardMaterial({ color: dark }),
    );
    post.position.set(tx + 8.3 * dx, 63.3, tz + 8.3 * dz);
    post.quaternion.setFromUnitVectors(
      new T.Vector3(0, 1, 0),
      new T.Vector3(1.75 * dx, 5, 1.75 * dz).normalize(),
    );
    scene.add(post);
    if (j % 2 === 0) round.box(tx + 3 * dx, 68.99, tz + 3 * dz, 0.1, 5.3, 0.1, '#aeadad');
  }
  lights.box(tx, 68, tz, 0.5, 0.54, 0.5, '#fa4119');
  // South operations block and glazed link to the control tower.
  structure.box(1837.1, 16.6, 772.2, 69.7, 33.4, 32.8, ivory);
  structure.box(1835, 34.8, 772.2, 66, 4.17, 27, ivory);
  glass.box(1837.1, 30.75, 772.2, 70.13, 5.37, 33.2, '#485c68');
  for (let j = 0; j < 6; j++) {
    glass.box(1837.1, 3.38 + j * 4.39, 772.2, 70.02, 2.39, 33.12, '#556771');
  }
  for (let j = 0; j <= 20; j++)
    structure.box(1802.3 + j * 3.48, 14, 772.2, 0.57, 28.3, 33.51, ivory);
  glass.box(1798, 21.5, 773, 12, 4.67, 6, ink);
  for (let j = 0; j < 6; j++) acUnit(1809 + j * 10.2, 36.87, 773, 7, 4);
  structure.box(1846, 39.4, 778, 9.6, 6.24, 11, ivory);
  round.box(1846, 43.3, 778, 4.5, 2.3, 4.5, fascia);

  // Maintenance area on the north apron and low workshops along the perimeter road.
  function hangar(
    x: number,
    z: number,
    width: number,
    depth: number,
    height: number,
    open: boolean,
  ): void {
    structure.box(x, height - 0.46, z, width + 2, 1.4, depth + 3, steel);
    structure.box(x, height / 2, z + depth * 0.22, width, height, depth * 0.55, ivory);
    for (const f of [-1, 1])
      structure.box(x + f * (width / 2 - 1), height / 2, z, 2, height, depth, ivory);
    const front = z - depth * 0.5;
    structure.box(
      x,
      height * 0.5,
      front + (open ? 7 : 0),
      width - 3,
      height - 0.4,
      0.44,
      open ? '#222c32' : '#97a2a6',
    );
    glass.box(x, height - 3.17, front - 0.33, width - 5, 2.4, 0.28, dark);
    for (let j = -width * 0.44; j < width * 0.44; j += 4.5) {
      detail.box(x + j, height / 2, front - 0.47, 0.24, height, 0.42, fascia);
      detail.box(x + j, height + 0.4, z, 0.19, 0.18, depth, ivory);
    }
  }
  hangar(2900, 786, 91, 159, 28, true);
  for (let i = 0; i < 5; i++) hangar(3153 + i * 35.5, 565, 33, 40, 11 + (i % 2) * 2, false);
  // Elevated monorail and Osaka-airport station. The track centreline is from OSM.
  for (const path of data.rail)
    for (let j = 1; j < path.length; j++) {
      const a = path[j - 1]!,
        b = path[j]!;
      structure.segment(a, b, 10.4, 1.02, 1.76, '#aba69d', 0.6);
      const n = Math.ceil(distance(a, b) / 37);
      for (let i = 0; i < n; i++) {
        const [x, z] = lerp(a, b, i / n);
        round.box(x, 4.8, z, 1.33, 10.2, 1.33, fascia);
      }
    }
  structure.box(2149, 10, 863, 111, 3, 16, ivory);
  structure.box(2149, 18, 863, 111, 2.1, 18.5, fascia);
  glass.box(2149, 14, 863, 110, 6.1, 15.4, pane);
  structure.box(2154, 9.48, 831, 9, 4.4, 56, fascia);
  for (let i = 0; i < 3; i++)
    for (let j = 0; j < 5; j++) acUnit(2111 + 20 * j, 19.07, 858 + 5 * i, 14, 2.4);
  const path = data.rail.find((p) => p.some(([x, z]) => Math.abs(x - 2359) < 2 && z < 863));
  const track = new T.CatmullRomCurve3(
    (
      path ?? [
        [1770, 924],
        [1910, 861],
        [2359, 861],
      ]
    ).map(([x, z]) => new T.Vector3(x, 12.7, z)),
  );
  const trains = Array.from({ length: 4 }, (_, i) => {
    const car = new Instances(),
      group = new T.Group();
    car.box(0, 0.3, 0, 13.45, 3.04, 2.86, '#dce1e0');
    car.box(0, 0.54, 0, 13.49, 1.35, 2.92, '#233344');
    car.box(0, -0.36, 0, 13.56, 0.4, 2.96, '#2564af');
    car.box(0, -0.66, 0, 13.55, 0.18, 2.96, '#72c9cc');
    car.box(0, 2, 0, 10, 0.49, 1.76, steel);
    if (i === 0 || i === 3) car.box(i === 0 ? 6.77 : -6.77, 0.28, 0, 0.25, 2.28, 2.87, ink);
    for (let n = -6; n < 7; n += 2) car.box(n, 0.5, 0, 0.21, 1.68, 2.99, fascia);
    car.place(group);
    scene.add(group);
    return group;
  });
  const trackLength = track.getLength();
  roof.place(scene, galleryRoof());
  structure.place(scene);
  detail.place(scene, new T.MeshStandardMaterial({ roughness: 0.61 }), false);
  glass.place(scene, curtainWall(evening));
  round.place(scene, new T.MeshStandardMaterial(), true, new T.CylinderGeometry(0.5, 0.5, 1, 10));
  lights.place(scene, new T.MeshBasicMaterial({ toneMapped: false }), false);
  signs.place(scene);
  return (time: number) => {
    movingBridges.animate(time);
    const u = 0.54 + 0.36 * Math.sin(time / 31);
    trains.forEach((m, i) => {
      const t = u - (i * 13.78) / trackLength;
      m.position.copy(track.getPointAt(t));
      const dir = track.getTangentAt(t);
      m.rotation.y = Math.atan2(-dir.z, dir.x);
    });
  };
}
