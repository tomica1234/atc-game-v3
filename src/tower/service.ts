import { kix, fuk } from '../content/airports/kansai';
import * as T from 'three';
import { groundShade } from './apron';
import { Instances, seeded, Signage, Surface } from './geometry';
import { lerp, spots, type XY } from './itami';

type Paint = (
  x: number,
  y: number,
  z: number,
  w: number,
  h: number,
  d: number,
  color: string,
  rotation?: number,
) => void;
const ivory = '#e3e7e5',
  rubber = '#232831',
  glass = '#2c424e',
  grey = '#687079';
function workVan(
  box: Paint,
  wheel: Paint,
  signs: Signage,
  point: (x: number, z: number) => XY,
  yaw: number,
  brand: string,
  color: string,
): void {
  box(0, 0.52, 0, 1.95, 0.33, 4.89, rubber);
  box(0, 1, 0.02, 2.01, 0.62, 4.91, ivory);
  box(0, 1.42, -0.28, 1.99, 0.3, 4.35, ivory);
  box(0, 1.89, -0.07, 1.94, 0.78, 3.9, glass);
  box(0, 2.21, -0.04, 1.99, 0.12, 4.09, ivory);
  box(0, 1.74, 1.37, 1.968, 1.03, 1.7, ivory);
  box(0, 1.03, -2.46, 1.04, 0.21, 0.062, rubber);
  box(0, 0.74, -2.49, 0.35, 0.18, 0.044, '#e6cb5e');
  box(0, 2.37, 0, 0.22, 0.24, 0.21, '#ff981a');
  for (const f of [-1, 1]) {
    box(f * 0.7, 1, -2.46, 0.32, 0.15, 0.08, '#f9f7c1');
    box(f * 0.83, 1, 2.48, 0.18, 0.21, 0.081, '#cf3e38');
    box(f * 1.05, 1.68, -1.93, 0.22, 0.19, 0.16, rubber);
    box(f * 0.989, 1.29, 0.08, 0.036, 0.16, 4.72, color);
    for (const j of [-1.95, -0.82, 0.61]) box(f * 0.96, 1.84, j, 0.07, 0.67, 0.095, ivory);
    for (const z of [-1.56, 1.62]) {
      wheel(f * 0.86, 0.389, z, 0.34, 0.79, 0.79, rubber);
      wheel(f * 1.044, 0.389, z, 0.031, 0.4, 0.4, '#b4b8c1');
    }
    const [x, z] = point(0.99 * f, 1.36);
    signs.text(
      brand,
      [x, 1.825, z],
      [-f * 1.07 * Math.sin(yaw), 0, -f * 1.07 * Math.cos(yaw)],
      [0, 0.49, 0],
      color,
    );
  }
}

export function groundServices(scene: T.Scene, evening: boolean): void {
  const shades = new Instances(320);
  const vehicles = new Instances(282),
    wheels = new Instances(325),
    fixtures = new Instances(360);
  const round = new Instances(),
    cones = new Instances(),
    lamps = new Instances(),
    labels = new Signage();
  const safety = new Surface(),
    drive = new Surface(),
    boundary = new Surface(),
    shoulder = new Surface();
  function local(
    x: number,
    z: number,
    yaw: number,
  ): { point: (a: number, b: number) => XY; box: Paint; wheel: Paint } {
    const c = Math.cos(yaw),
      s = Math.sin(yaw);
    const point = (a: number, b: number): XY => [x + a * c + b * s, z - a * s + b * c];
    const make =
      (group: Instances): Paint =>
      (a, y, b, w, h, d, col, r = 0) => {
        const [xx, zz] = point(a, b);
        group.box(xx, y, zz, w, h, d, col, yaw + r);
      };
    return { point, box: make(vehicles), wheel: make(wheels) };
  }
  const random = seeded(318);
  function van(a: number, b: number, yaw: number, ana: boolean): void {
    const { point, box, wheel } = local(a, b, yaw);
    shades.box(a, 0.053, b, 4.25, 1, 8.95, '#ffffff', yaw);
    workVan(box, wheel, labels, point, yaw, ana ? 'ANA' : 'JAL', ana ? '#124e9c' : '#b32432');
  }
  function dolly(a: number, b: number, yaw: number, n: number): void {
    const { box, wheel, point } = local(a, b, yaw);
    for (let i = 0; i < n; i++) {
      const z = i * 3.55;
      const [x0, z0] = point(0, z);
      shades.box(x0, 0.054, z0, 3.6, 1, 5.9, '#ffffff', yaw);
      box(0, 0.42, z, 1.66, 0.19, 2.81, '#757e85');
      box(0, 0.56, z, 1.7, 0.14, 2.79, '#cbcbba');
      box(0, 0.34, z - 1.78, 0.14, 0.1, 0.86, '#636873');
      for (const f of [-1, 1])
        for (const j of [-1, 1]) wheel(f * 0.764, 0.208, z + j * 0.89, 0.21, 0.46, 0.46, rubber);
      if (random() > 0.21) {
        const shade = random() > 0.35 ? '#b6b8b4' : '#7c8c9e';
        box(0, 1.26, z, 1.53, 1.29, 2.38, shade);
        box(0, 1.94, z, 1.58, 0.068, 2.45, '#d6d7ce');
        for (const side of [-1, 1]) {
          box(0.774 * side, 1.19, z, 0.038, 0.92, 1.78, '#74808b');
          for (let j = -1; j < 2; j++)
            box(0.8 * side, 1.26, z + 0.91 * j, 0.05, 1.29, 0.044, ivory);
          box(0.807 * side, 1.48, z + 0.48, 0.04, 0.21, 0.49, '#dae3de');
        }
      }
    }
  }
  function cone(x: number, z: number): void {
    fixtures.box(x, 0.02, z, 0.415, 0.095, 0.415, '#484949');
    cones.box(x, 0.38, z, 0.35, 0.73, 0.35, '#fe6225');
    round.box(x, 0.43, z, 0.184, 0.123, 0.184, '#fff6e1');
  }
  function lightMast(x: number, z: number, height: number): void {
    round.box(x, height * 0.5, z, 0.39, height, 0.39, steelGrey);
    round.box(x, 0.92, z, 0.75, 2.1, 0.75, grey);
    round.box(x, height, z, 3.23, 0.26, 3.23, '#3b454a');
    for (let j = 0; j < 8; j++) {
      const a = (Math.PI * j) / 4;
      fixtures.box(
        x + 1.17 * Math.sin(a),
        height + 0.49,
        z + 1.17 * Math.cos(a),
        0.75,
        0.9,
        0.44,
        grey,
        a,
      );
      lamps.box(
        x + 1.409 * Math.sin(a),
        height + 0.49,
        z + 1.409 * Math.cos(a),
        0.62,
        0.69,
        0.08,
        evening ? '#fff5c1' : '#e2e8e4',
        a,
      );
    }
  }
  const steelGrey = '#a2a4a0';
  if (kix || fuk) {
    for (const [key, [lead, end]] of Object.entries(spots)) {
      const id = Number(key),
        yaw = Math.atan2(lead[0] - end[0], lead[1] - end[1]);
      const { point } = local(end[0], end[1], yaw);
      for (const scale of [-1, 1]) {
        cone(...point(11.2 * scale, 0.5));
        cone(...point(11.2 * scale, 9.2));
        boundary.ribbon([point(17.5 * scale, -7), point(17.5 * scale, 14)], 0.17, -0.003);
      }
      for (let i = -15; i <= 15; i += 3.5)
        safety.ribbon([point(i, -13.5), point(i + 3, -9.5)], 0.28, -0.004);
      boundary.ribbon([point(-16, -9.5), point(18, -9.5)], 0.19, 0.013);
      boundary.ribbon([point(-16, -13.5), point(18, -13.5)], 0.19, 0.013);
      const ana = id % 2 === 0;
      van(...point(14.6, -4.5), yaw + 0.14, ana);
      dolly(...point(16.2, -11.5), yaw + Math.PI * 0.5, id % 3 === 0 ? 4 : 3);
      if (id % 2 === 1) dolly(...point(-15.4, -3.2), yaw + 0.04, 2);
      if (kix) lightMast(end[0] + 29, 1779, 26);
    }
    if (kix) {
      const t1Lane: XY[] = [
        [2225, 1781],
        [2680, 1781],
        [3176, 1781],
        [3680, 1781],
        [4085, 1781],
      ];
      drive.ribbon(t1Lane, 7.8, -0.068);
      for (const f of [-1, 1]) boundary.ribbon(t1Lane, 0.16, -0.019, 3.55 * f);
      for (let x = 2240; x < 4070; x += 14)
        boundary.ribbon(
          [
            [x, 1781],
            [x + 7.5, 1781],
          ],
          0.15,
          -0.023,
        );
      // Terminal 2 (Island 2) & International Cargo apron floodlights and GSE staging.
      for (let x = 2260; x <= 2840; x += 96) {
        lightMast(x, 586, 24);
        if (x < 2760) {
          van(x + 18, 594, Math.PI * 0.5, x % 192 === 0);
          dolly(x + 28, 592, 0, 4);
        }
      }
      for (let x = 1040; x <= 1840; x += 110) {
        lightMast(x, 1806, 27);
        dolly(x + 12, 1814, 0, 5);
        if (x % 220 === 0) van(x - 10, 1816, Math.PI * 0.5, x < 1450);
      }
      shoulder.rect(1440, 1818, 860, 56, -0.14);
    }
  } else {
    // Beyond the nose stop, on the service side of each stand.
    for (const [key, [lead, end]] of Object.entries(spots)) {
      const id = Number(key),
        yaw = Math.atan2(lead[0] - end[0], lead[1] - end[1]);
      const { point } = local(end[0], end[1], yaw);
      if (id >= 21 || [9, 12, 16].includes(id)) continue;
      for (const scale of [-1, 1]) {
        cone(...point(10.53 * scale, 0.3));
        cone(...point(10.53 * scale, 8.76));
        const sign = point(12.9 * scale, 3.26);
        boundary.ribbon([point(16 * scale, -6), point(16 * scale, 13)], 0.17, -0.003);
        if (scale === 1 && id % 2 === 1) {
          van(...sign, yaw + 0.175, id < 14);
          // Tow the baggage train along the service road, clear of the nacelles.
          dolly(...point(14.7, -5.8), yaw + Math.PI * 0.5, 3);
        } else if (scale === -1 && id !== 15) dolly(...point(-13.75, 1), yaw + 0.04, 2);
      }
      const row = point(0, -12.8);
      for (let i = -15; i <= 15; i += 3.5) {
        safety.ribbon([point(i, -15), point(i + 3, -10)], 0.285, -0.004);
      }
      boundary.ribbon([point(-16, -10), point(18, -10)], 0.195, 0.013);
      boundary.ribbon([point(-16, -15), point(18, -15)], 0.195, 0.013);
      if (id === 15 || id === 8 || id === 11) {
        van(...point(15, -17.6), yaw + Math.PI * 0.5, id < 14);
        dolly(...point(25, -7.4), yaw, 5);
      }
      if (id === 8 || id === 15 || id === 19) lightMast(row[0] - 14, row[1] + 5.8, 23);
    }
    for (const x of [1525, 1640, 1863, 1949, 2042, 2216, 2336, 2431, 2577, 2760, 3020])
      lightMast(x, x < 1650 ? 658 : x > 2520 ? 630 : 696, 24 + random() * 5);
    for (const x of [1625, 1861, 1899, 1944, 2036, 2083, 2145, 2195, 2326, 2404, 2478]) {
      const ana = x < 2120;
      van(x, 684 + random() * 7, Math.PI * 0.5, ana);
      for (let j = 0; j < 3; j++) dolly(x + 7 + j * 3.1, 681, 0.024, 5);
    }
    const lane: XY[] = [
      [1495, 653],
      [1622, 653],
      [1746, 687],
      [1916, 692],
      [2041, 698],
      [2216, 696],
      [2312, 699],
      [2451, 690],
      [2601, 673],
      [2840, 672],
    ];
    drive.ribbon(lane, 7.6, -0.068);
    for (const f of [-1, 1]) boundary.ribbon(lane, 0.155, -0.019, 3.48 * f);
    for (let j = 1; j < lane.length; j++) {
      const a = lane[j - 1]!,
        b = lane[j]!;
      const n = Math.floor((b[0] - a[0]) / 7);
      for (let k = 0; k < n; k++)
        boundary.ribbon([lerp(a, b, k / n), lerp(a, b, (k + 0.55) / n)], 0.15, -0.023);
    }
    // Staging area for cargo, beyond passenger parking.
    for (let i = 0; i < 12; i++) {
      dolly(2682 + i * 4.3, 758, 0, 5);
      if (i % 3 === 0) van(2681 + i * 4.3, 744, Math.PI * 0.5, false);
    }
    shoulder.rect(2742, 751, 243, 134, -0.14);
  }
  drive.place(scene, new T.MeshStandardMaterial({ color: '#818284', roughness: 0.9 }));
  shoulder.place(scene, new T.MeshStandardMaterial({ color: '#919294', roughness: 0.9 }));
  boundary.place(scene, new T.MeshStandardMaterial({ color: '#e1e1d9' }));
  safety.place(scene, new T.MeshStandardMaterial({ color: '#ddd4c5' }));
  const shadow = groundShade();
  shadow.material.opacity = 0.79;
  shades.place(scene, shadow.material, false, new T.PlaneGeometry().rotateX(-Math.PI / 2));
  fixtures.place(scene);
  vehicles.place(scene);
  wheels.place(
    scene,
    new T.MeshStandardMaterial({ roughness: 0.72 }),
    true,
    new T.CylinderGeometry(0.5, 0.5, 1, 10).rotateZ(Math.PI / 2),
  );
  round.place(
    scene,
    new T.MeshStandardMaterial({ roughness: 0.65 }),
    true,
    new T.CylinderGeometry(0.5, 0.5, 1, 12),
  );
  cones.place(scene, new T.MeshStandardMaterial(), true, new T.CylinderGeometry(0.109, 0.5, 1, 10));
  lamps.place(scene, new T.MeshBasicMaterial(), false);
  labels.place(scene);
}
