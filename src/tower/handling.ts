import * as T from 'three';
import { groundShade } from './apron';
import { Instances } from './geometry';
import { lengths, spans, pose, smooth, type Pose } from './itami';
import { airframe } from './loft';
import { timing, type Plane, type Aircraft } from './operations';

// One contact texture per type, measured in the aircraft frame. This adds
// the small-scale darkening that a large directional shadow map cannot resolve.
export function aircraftShade(type: Aircraft): T.Mesh<T.PlaneGeometry, T.MeshBasicMaterial> {
  const spec = airframe(type),
    w = spans[type] * 1.18,
    d = lengths[type] * 1.28;
  const c = document.createElement('canvas');
  c.width = c.height = 512;
  const g = c.getContext('2d')!;
  g.translate(256, 256);
  g.scale(512 / w, 512 / d);
  function oval(x: number, z: number, rx: number, rz: number, opacity: number, angle = 0): void {
    g.save();
    g.translate(x, z);
    g.rotate(angle);
    g.scale(rx, rz);
    const grad = g.createRadialGradient(0, 0, 0, 0, 0, 1);
    grad.addColorStop(0, '#181824');
    grad.addColorStop(0.42, '#151a23a8');
    grad.addColorStop(1, '#191e2d00');
    g.globalAlpha = opacity;
    g.fillStyle = grad;
    g.fillRect(-1, -1, 2, 2);
    g.restore();
  }
  const prop = type === 'DH8D',
    wide = type === 'B788' || type === 'B77W';
  oval(0, 0, d * 0.165, d * 0.51, 0.39);
  oval(0, -d * 0.038, d * 0.112, d * 0.354, 0.29);
  function tyre(x: number, z: number): void {
    oval(x, z, 1.75, 1.59, 0.6);
    oval(x, z, 0.82, 0.7, 0.87);
  }
  tyre(0, spec.nose / spec.unit);
  for (const side of [-1, 1]) {
    const x = (side * spec.engine) / spec.unit;
    const tx = (side * spec.track) / (2 * spec.unit);
    const tz = spec.main / spec.unit;
    oval(
      side * w * 0.18,
      prop ? -1.65 : 1.8,
      w * 0.29,
      d * 0.114,
      0.25,
      side * (prop ? 0.015 : 0.37),
    );
    oval(
      x,
      spec.inlet / spec.unit + (wide ? 2.9 : 1.94),
      wide ? 3.5 : 2.24,
      wide ? 5.5 : 3.46,
      prop ? 0.2 : 0.44,
    );
    if (wide) {
      tyre(tx, tz - 0.78);
      tyre(tx, tz + 0.78);
    } else tyre(tx, tz);
  }
  const mesh = new T.Mesh(
    new T.PlaneGeometry(w, d),
    new T.MeshBasicMaterial({
      map: new T.CanvasTexture(c),
      transparent: true,
      depthWrite: false,
      toneMapped: false,
    }),
  );
  mesh.rotation.order = 'YXZ';
  mesh.rotation.x = -Math.PI / 2;
  return mesh;
}

let tractorTemplate: T.Group | undefined;
function tractor(): T.Group {
  if (tractorTemplate) return tractorTemplate.clone();
  const body = new Instances(),
    wheels = new Instances(),
    trim = new Instances(),
    g = new T.Group();
  const white = '#e9edeb',
    tyre = '#1d2027',
    glass = '#233847',
    metal = '#969ca2';
  body.box(0, 0.59, 0, 2.87, 0.52, 4.53, tyre);
  body.box(0, 0.98, 0, 3.08, 0.49, 4.71, white);
  body.box(0, 1.23, -0.95, 2.98, 0.12, 2.53, metal);
  body.box(0, 1.23, -0.95, 2.76, 0.16, 2.34, white);
  body.box(0, 1.27, 1.11, 2.65, 0.33, 1.7, white);
  body.box(0, 1.77, 1, 2.53, 0.78, 1.67, glass);
  body.box(0, 2.18, 1, 2.72, 0.1, 1.89, white);
  body.box(0, 2.27, 1, 0.65, 0.09, 0.4, tyre);
  body.box(0, 2.38, 1, 0.42, 0.17, 0.26, '#ffa115');
  body.box(0, 1.77, 0.15, 0.076, 0.82, 0.07, white);
  body.box(0, 0.53, 3.65, 0.14, 0.125, 3.29, '#faa529');
  for (const f of [-1, 1]) {
    body.box(f * 1.272, 1.78, 1, 0.052, 0.78, 0.091, white);
    body.box(f * 1.538, 1.02, 0, 0.033, 0.115, 4.61, '#b3232e');
    body.box(f * 1.39, 1.85, 0.08, 0.31, 0.055, 0.115, metal);
    body.box(f * 1.54, 1.92, 0.08, 0.137, 0.284, 0.094, tyre);
    for (const j of [-1, 1]) {
      const z = j * 1.49;
      body.box(f * 1.23, 1.77, 1 + j * 0.809, 0.073, 0.78, 0.12, white);
      wheels.box(f * 1.38, 0.494, z, 0.46, 1, 1, tyre);
      wheels.box(f * 1.61, 0.494, z, 0.048, 0.618, 0.618, metal);
      wheels.box(f * 1.635, 0.494, z, 0.044, 0.457, 0.457, '#61646a');
      wheels.box(f * 1.66, 0.494, z, 0.048, 0.25, 0.25, '#c6c9c4');
      body.box(f * 0.94, 1.06, j * 2.35, 0.35, 0.17, 0.084, j === 1 ? '#c62028' : '#fffddc');
    }
    body.box(0, 0.639, 2.383 * f, 2.94, 0.23, 0.15, tyre);
    body.box(0, 0.925, 2.363 * f, 1.16, 0.23, 0.034, '#42494d');
    for (let k = -3; k <= 3; k++) trim.box(k * 0.131, 0.924, 2.39 * f, 0.041, 0.225, 0.014, metal);
    for (let i = 0; i < 4; i++)
      trim.box(f * 1.55, 0.89, -0.43 + i * 0.26, 0.055, 0.1, 0.137, '#545b5f');
  }
  body.place(g);
  trim.place(g, new T.MeshStandardMaterial({ roughness: 0.48 }), false);
  wheels.place(
    g,
    new T.MeshStandardMaterial({ roughness: 0.71 }),
    true,
    new T.CylinderGeometry(0.5, 0.5, 1, 26).rotateZ(Math.PI / 2),
  );
  const shade = groundShade();
  shade.material.opacity = 0.85;
  shade.scale.set(6.4, 8.35, 1);
  shade.position.y = 0.157;
  g.add(shade);
  tractorTemplate = g;
  return g.clone();
}
export function tow(scene: T.Scene, p: Plane) {
  const spec = airframe(p.type),
    d = -spec.nose / spec.unit + 5.2;
  const model = tractor();
  scene.add(model);
  let stopped: Pose | undefined;
  return (a: Pose, t: number): void => {
    const end = p.pushEndedAt;
    const released = end !== undefined && t >= end;
    const elapsed = end === undefined ? 0 : t - end;
    model.visible = p.phase === 'gate' || p.phase === 'push' || (released && elapsed < 27);
    if (!model.visible) return;
    if (released && !stopped) stopped = pose({ ...p, phase: 'ready' }, t);
    const base = released ? stopped! : a;
    const detach = released
      ? timing.detach + elapsed
      : p.phase === 'push'
        ? Math.max(0, t - p.end + timing.detach)
        : 0;
    const turn = smooth((detach - 2) / 7);
    const away = Math.max(0, detach - 5);
    const down = 3 * smooth(detach / 4) + 8 * turn;
    const side = away < 5 ? 0.3 * away ** 2 : 7.5 + 3 * (away - 5);
    model.rotation.y = base.yaw + turn * Math.PI * 0.5;
    model.position.set(
      base.x - Math.sin(base.yaw) * (d + down),
      -0.101,
      base.z - Math.cos(base.yaw) * (d + down) + side,
    );
  };
}
