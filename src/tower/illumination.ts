import * as T from 'three';
import { seeded, texture } from './geometry';
import { smooth, type Pose } from './itami';
import { airframe, lightStation, wingRise } from './loft';
import type { Aircraft, Plane } from './operations';

let lightMap: T.CanvasTexture | undefined;
function bloom(): T.CanvasTexture {
  if (lightMap) return lightMap;
  const c = document.createElement('canvas');
  c.width = c.height = 96;
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(48, 48, 0, 48, 48, 48);
  g.addColorStop(0, '#ffffffff');
  g.addColorStop(0.06, '#ffffffd9');
  g.addColorStop(0.14, '#ffffff6e');
  g.addColorStop(0.38, '#ffffff28');
  g.addColorStop(1, '#ffffff00');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 96, 96);
  lightMap = texture(c);
  return lightMap;
}
export function sprite(
  body: T.Group,
  x: number,
  y: number,
  z: number,
  size: number,
  color: string,
): T.Sprite {
  const m = new T.SpriteMaterial({
    map: bloom(),
    color,
    transparent: true,
    depthWrite: false,
    toneMapped: false,
    blending: T.AdditiveBlending,
  });
  const dot = new T.Sprite(m);
  dot.position.set(x, y, z);
  dot.scale.setScalar(size);
  body.add(dot);
  return dot;
}
export function aircraftLighting(body: T.Group, type: Aircraft, evening: boolean) {
  const w = airframe(type),
    prop = type === 'DH8D',
    wide = type === 'B788' || type === 'B77W';
  const beacon = body.getObjectByName('beacon')!;
  const top = sprite(body, 0, beacon.position.y + 0.085, beacon.position.z, 1.78, '#ff3220');
  const back = sprite(
    body,
    0,
    prop ? 0.98 : 1.17,
    prop ? 17.12 : wide ? 18.52 : 17.84,
    1.5,
    '#effaff',
  );
  const flash: T.Sprite[] = [],
    nav: T.Sprite[] = [],
    forward: T.Sprite[] = [];
  const [lx, y, z] = lightStation(type);
  const rise = wingRise(type, (2 * lx) / w.span);
  for (const f of [-1, 1]) {
    const x = f * lx;
    nav.push(sprite(body, x, y, z, evening ? 2.61 : 1.25, f > 0 ? '#40f599' : '#ff301b'));
    flash.push(sprite(body, x + f * 0.09, y + 0.06, z + 0.09, evening ? 4.3 : 2.04, '#e2efff'));
    forward.push(
      sprite(
        body,
        f * (wide ? 3.5 : prop ? 6.7 : 3.24),
        prop ? 1.38 : -1.02,
        prop ? -4.59 : wide ? -6.15 : -4.21,
        4.35,
        '#fff4d9',
      ),
    );
  }
  const taxi = body.getObjectByName('taxilight')!;
  const pivot = taxi.parent!.position;
  const nose = sprite(
    body,
    0,
    pivot.y + taxi.position.y,
    pivot.z + taxi.position.z - 0.18,
    3.21,
    '#ffecc1',
  );
  const eye = new T.Vector3();
  return (p: Plane, a: Pose, time: number, camera: T.Camera, lift: number): void => {
    const active = p.phase !== 'gate' && p.phase !== 'done';
    const beat = (time + p.index * 0.43) % 1.19;
    const runway =
      p.phase === 'depart' || p.phase === 'land' || p.phase === 'final' || p.phase === 'inbound';
    const strobe = runway && (beat < 0.064 || (beat > 0.144 && beat < 0.202));
    eye.copy(camera.position).sub(body.position);
    const dist = eye.length();
    const facing = smooth(
      (0.14 - eye.normalize().applyAxisAngle(T.Object3D.DEFAULT_UP, -a.yaw).z) / 0.97,
    );
    top.visible = beacon.visible;
    back.visible = active && evening;
    for (const light of nav) {
      light.position.y = y + rise * lift;
      light.visible = active;
      light.material.opacity = evening ? 0.96 : 0.55;
    }
    for (const light of flash) {
      light.position.y = y + 0.06 + rise * lift;
      light.visible = strobe;
    }
    for (const light of forward) {
      light.visible = runway;
      light.material.opacity = (0.09 + 0.91 * facing) * (evening ? 1 : 0.7);
      light.scale.setScalar(Math.min(35, 4.56 + dist * 0.004) * (1 + facing * 0.6));
    }
    nose.visible = taxi.visible && a.gear > 0.99;
    nose.material.opacity = (0.28 + 0.72 * facing) * (evening ? 0.95 : 0.61);
  };
}
export function beam(scene: T.Scene): T.Mesh<T.PlaneGeometry, T.MeshBasicMaterial> {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 512;
  const g = c.getContext('2d')!;
  g.scale(1, 4);
  const gradient = g.createRadialGradient(64, 78, 1, 64, 68, 62);
  gradient.addColorStop(0, '#fff4cd90');
  gradient.addColorStop(0.38, '#fff5dc48');
  gradient.addColorStop(1, '#fff9de00');
  g.fillStyle = gradient;
  g.fillRect(0, 0, 128, 128);
  const lamp = new T.Mesh(
    new T.PlaneGeometry(21, 78),
    new T.MeshBasicMaterial({
      map: texture(c),
      transparent: true,
      opacity: 0.54,
      blending: T.AdditiveBlending,
      depthWrite: false,
    }),
  );
  lamp.rotation.order = 'YXZ';
  lamp.rotation.x = -Math.PI / 2;
  lamp.visible = false;
  scene.add(lamp);
  return lamp;
}
/** Distant city lights use one point cloud. The nearest road lights follow the streets. */
export function streetLights(scene: T.Scene, city: number[][]): void {
  const random = seeded(60521);
  const pos: number[] = [],
    colors: number[] = [];
  for (const box of city) {
    const [x, z, w, d, h] = box as [number, number, number, number, number];
    const n = Math.min(7, Math.ceil((w + d) / 23));
    for (let i = 0; i < n; i++) {
      pos.push(
        x + (random() - 0.5) * w,
        h * 0.65 + random() * (h * 0.38 + 1.1),
        z + (random() - 0.5) * d,
      );
      const t = random();
      colors.push(0.76 + 0.21 * t, 0.55 + 0.34 * t, 0.24 + 0.62 * t);
    }
  }
  const geo = new T.BufferGeometry();
  geo.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new T.Float32BufferAttribute(colors, 3));
  const mat = new T.PointsMaterial({
    map: bloom(),
    size: 3.4,
    toneMapped: false,
    transparent: true,
    vertexColors: true,
    sizeAttenuation: false,
    blending: T.AdditiveBlending,
    depthWrite: false,
    opacity: 0.68,
  });
  scene.add(new T.Points(geo, mat));
}
