import { kix, fuk } from '../content/airports/kansai';
import * as T from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { groundShade } from './apron';
import { Signage } from './geometry';
import { sprite } from './illumination';
import type { Inspection } from './itami';

// An original airport operations estate car, local nose along -Z. Metres.
// Batch the body by finish. Only the wheels and blue light bar move separately.
export function patrolVan(scene: T.Scene): (pose: Inspection | undefined, time: number) => void {
  const car = new T.Group();
  car.visible = false;
  const labels = new Signage(512);
  const finishes = new Map<T.Material, T.BufferGeometry[]>();
  const paint = new T.MeshPhysicalMaterial({ color: '#ddef19', roughness: 0.31, clearcoat: 0.58 });
  const glass = new T.MeshPhysicalMaterial({
    color: '#273846',
    metalness: 0.41,
    roughness: 0.135,
    clearcoat: 0.88,
  });
  const trim = new T.MeshStandardMaterial({ color: '#20232a', roughness: 0.55 });
  const rubber = new T.MeshStandardMaterial({ color: '#18191e', roughness: 0.94 });
  const alloy = new T.MeshStandardMaterial({ color: '#b9c0c5', metalness: 0.56, roughness: 0.36 });
  const red = new T.MeshStandardMaterial({
    color: '#b90512',
    emissive: '#630010',
    roughness: 0.24,
  });
  const white = new T.MeshStandardMaterial({
    color: '#f6fbff',
    emissive: '#fff6d6',
    roughness: 0.24,
  });
  const blue = new T.MeshStandardMaterial({
    color: '#114ea2',
    emissive: '#1356be',
    roughness: 0.19,
  });
  function add(g: T.BufferGeometry, m: T.Material, x = 0, y = 0, z = 0): void {
    if (!finishes.has(m)) finishes.set(m, []);
    const shape = g.index ? g.toNonIndexed() : g;
    shape.deleteAttribute('uv');
    finishes.get(m)!.push(shape.translate(x, y, z));
  }
  function box(
    m: T.Material,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    r = 0.02,
    rx = 0,
    ry = 0,
  ): void {
    const b = r ? new RoundedBoxGeometry(w, h, d, 2, r) : new T.BoxGeometry(w, h, d);
    add(b.rotateX(rx).rotateY(ry), m, x, y, z);
  }
  const profile = new T.Shape();
  profile.moveTo(-2.215, 0.31);
  profile.lineTo(-1.832, 0.31);
  profile.absarc(-1.42, 0.31, 0.412, Math.PI, 0, true);
  profile.lineTo(1.008, 0.31);
  profile.absarc(1.42, 0.31, 0.412, Math.PI, 0, true);
  profile.lineTo(2.23, 0.31);
  profile.quadraticCurveTo(2.35, 0.32, 2.34, 0.53);
  profile.lineTo(2.31, 0.772);
  profile.quadraticCurveTo(2.3, 0.873, 2.12, 0.91);
  profile.lineTo(1.13, 1.045);
  profile.lineTo(-2.18, 1.144);
  profile.quadraticCurveTo(-2.28, 1.12, -2.28, 1.02);
  profile.lineTo(-2.315, 0.536);
  profile.quadraticCurveTo(-2.31, 0.35, -2.215, 0.31);
  const body = new T.ExtrudeGeometry(profile, {
    depth: 1.656,
    bevelThickness: 0.065,
    bevelSize: 0.055,
    bevelSegments: 4,
    curveSegments: 12,
  });
  add(body.translate(0, 0, -0.828).rotateY(Math.PI / 2), paint);
  box(trim, 0, 0.485, 0, 1.4, 0.48, 4.3, 0.075);
  box(trim, 0, 0.337, 0, 1.795, 0.12, 1.993, 0.033);
  box(trim, 0, 0.379, 2.256, 1.807, 0.21, 0.235, 0.08);
  box(paint, 0, 0.373, -2.236, 1.787, 0.174, 0.334, 0.07);
  // Inclined windscreen, tapered pillars and a dark continuous belt around the cabin.
  const cabin = new RoundedBoxGeometry(1.738, 0.702, 3.394, 4, 0.084);
  const verts = cabin.getAttribute('position');
  for (let i = 0; i < verts.count; i++) {
    const y = verts.getY(i),
      z = verts.getZ(i);
    const h = (y + 0.351) / 0.702;
    verts.setX(i, verts.getX(i) * (1 - 0.142 * h));
    verts.setZ(i, z + h * (z < 0 ? 0.694 : -0.191));
  }
  cabin.computeVertexNormals();
  add(cabin, glass, 0, 1.345, 0.502);
  box(paint, 0, 1.667, 0.758, 1.532, 0.119, 2.604, 0.057);
  box(paint, 0, 1.668, 1.99, 1.575, 0.084, 0.368, 0.04);
  box(red, 0, 1.659, 2.17, 0.574, 0.052, 0.021, 0.01);
  for (let i = 0; i < 4; i++) box(trim, 0, 0.636 + i * 0.062, -2.376, 0.957, 0.054, 0.053, 0.012);
  box(trim, 0, 0.438, -2.4, 1.165, 0.125, 0.035, 0.015);
  box(alloy, 0, 0.746, -2.402, 0.924, 0.02, 0.016, 0);
  box(trim, 0, 0.827, 2.344, 0.775, 0.07, 0.039, 0.018);
  box(trim, 0.206, 1.224, 2.15, 0.566, 0.023, 0.03, 0.009);
  box(trim, 0, 1.209, 2.157, 0.044, 0.122, 0.044, 0.01);
  labels.text('FOLLOW ME', [0, 1.392, 2.123], [1.34, 0, 0], [0, 0.212, -0.06], '#eef94c');
  labels.text('01', [0, 0.638, 2.363], [0.39, 0, 0], [0, 0.18, 0], '#131b23', '#f4f3e8');
  labels.text('01', [0, 0.544, -2.437], [-0.39, 0, 0], [0, 0.18, 0], '#131b23', '#f4f3e8');
  const wheels: T.Group[] = [];
  const flashes: T.Sprite[] = [];

  for (const s of [-1, 1]) {
    box(paint, 0.816 * s, 1.351, -0.858, 0.095, 0.935, 0.072, 0.031, 0.805, 0.17 * s);
    for (const [z, w] of [
      [0.23, 0.102],
      [1.17, 0.094],
      [1.95, 0.149],
    ] as const) {
      const pillar = new RoundedBoxGeometry(0.036, 0.603, w, 2, 0.015);
      add(
        pillar.rotateZ(0.172 * s).rotateX(z > 1 ? -0.143 : 0.064),
        z === 0.23 ? paint : trim,
        0.81 * s,
        1.341,
        z,
      );
    }
    for (const z of [-0.037, 0.989]) {
      box(trim, 0.901 * s, 0.928, z, 0.036, 0.039, 0.204, 0.017);
      box(alloy, 0.916 * s, 0.936, z, 0.017, 0.019, 0.164, 0.009);
    }
    for (const z of [-0.962, 0.205, 1.147]) {
      const rear = z > 1;
      box(trim, 0.894 * s, rear ? 0.931 : 0.704, z, 0.004, rear ? 0.332 : 0.707, 0.009, 0);
    }
    box(trim, 0.898 * s, 0.48, 0.0, 0.013, 0.041, 1.98, 0.006);
    box(trim, 0.943 * s, 1.141, -0.886, 0.213, 0.04, 0.055, 0.019);
    box(trim, s * 1.032, 1.206, -0.892, 0.191, 0.133, 0.123, 0.046);
    box(alloy, s * 1.033, 1.206, -0.832, 0.151, 0.101, 0.016, 0.008);
    box(red, s * 0.757, 0.898, 2.291, 0.266, 0.277, 0.169, 0.067, 0.088, 0.326 * s);
    box(white, s * 0.744, 0.897, 2.37, 0.215, 0.042, 0.024, 0.011, 0.1, 0.326 * s);
    box(trim, s * 0.667, 0.767, -2.325, 0.393, 0.207, 0.159, 0.061, -0.166, -0.257 * s);
    box(white, s * 0.664, 0.778, -2.364, 0.365, 0.144, 0.108, 0.053, -0.189, -0.257 * s);
    box(trim, s * 0.717, 0.49, -2.382, 0.173, 0.097, 0.038, 0.021);
    const lamp = sprite(car, 0.657 * s, 0.784, -2.449, 1.14, '#fff3d6');
    lamp.material.opacity = 0.76;
    labels.text(
      kix ? 'KIX' : fuk ? 'FUK' : 'ITM',
      [s * 0.895, 0.726, -0.403],
      [0, 0, -s * 0.374],
      [0, 0.19, 0],
      '#15202a',
    );
    labels.text('空港業務', [s * 0.895, 0.726, 0.613], [0, 0, -s * 0.54], [0, 0.19, 0], '#15202a');
    for (const z of [1.42, -1.42]) {
      const wheel = new T.Group();
      wheel.position.set(0.792 * s, 0.344, z);
      car.add(wheel);
      const tire = new T.Mesh(
        new T.TorusGeometry(0.257, 0.0875, 14, 36).rotateY(Math.PI / 2),
        rubber,
      );
      tire.scale.x = 1.34;
      wheel.add(tire);
      const rim = new T.Mesh(
        new T.CylinderGeometry(0.195, 0.195, 0.226, 32).rotateZ(Math.PI / 2),
        alloy,
      );
      wheel.add(rim);
      const inserts = new T.InstancedMesh(
        new T.CylinderGeometry(0.031, 0.031, 0.009, 9).rotateZ(Math.PI / 2),
        trim,
        10,
      );
      for (let i = 0; i < 10; i++) {
        const a = (i * Math.PI) / 5;
        inserts.setMatrixAt(
          i,
          new T.Matrix4().makeTranslation(0.114 * s, 0.141 * Math.cos(a), 0.141 * Math.sin(a)),
        );
      }
      wheel.add(inserts);
      wheel.children.forEach((m) => {
        m.receiveShadow = m.castShadow = true;
      });
      wheels.push(wheel);
      const arch = new T.TorusGeometry(0.377, 0.025, 8, 26, Math.PI).rotateY(Math.PI / 2);
      add(arch, trim, 0.88 * s, 0.317, z);
    }
    box(trim, s * 0.571, 1.771, 0.798, 0.054, 0.058, 2.122, 0.018);
    for (const z of [0.09, 1.46]) box(trim, s * 0.566, 1.744, z, 0.069, 0.079, 0.135, 0.014);
    box(trim, s * 0.356, 1.818, -0.014, 0.196, 0.062, 0.152, 0.014);
    box(blue, s * 0.382, 1.908, -0.04, 0.468, 0.098, 0.196, 0.042);
    flashes.push(sprite(car, s * 0.435, 1.936, -0.04, 2.92, '#1c87ff'));
    box(trim, s * 0.512, 1.98, 1.46, 0.012, 0.457, 0.012, 0, 0.13);
  }
  box(trim, 0, 1.861, -0.042, 1.295, 0.051, 0.22, 0.024);
  box(alloy, 0, 1.917, 0.0, 0.293, 0.083, 0.191, 0.021);
  box(alloy, 0, 1.807, 1.484, 1.34, 0.05, 0.074, 0.016);
  const shade = groundShade();
  shade.scale.set(3.91, 7.4, 1);
  shade.material.opacity = 0.97;
  shade.position.y = 0.065;
  car.add(shade);
  labels.place(car);
  for (const [material, parts] of finishes) {
    const mesh = new T.Mesh(mergeGeometries(parts), material);
    mesh.castShadow = mesh.receiveShadow = true;
    car.add(mesh);
    for (const g of parts) g.dispose();
  }
  scene.add(car);
  return (a, t) => {
    car.visible = !!a;
    if (!a) return;
    car.position.set(a.x, 0.032, a.z);
    car.rotation.y = a.yaw;
    for (const wheel of wheels) wheel.rotation.x = -a.travel / 0.344;
    for (const [i, f] of flashes.entries()) {
      f.material.opacity = 0.1 + 0.9 * Math.pow(Math.sin(t * 9.21 + 1.57 * i), 8);
    }
  };
}
