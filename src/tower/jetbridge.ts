import * as T from 'three';
import { Instances } from './geometry';
import { distance, lerp, mix, smooth, stand, standYaw, type XY } from './itami';
import { airframe } from './loft';
import { timing, type Aircraft, type Tower } from './operations';

// Primary passenger bridges, keyed by the last survey point in the OSM path.
// Some adjacent bridges are parked at the same stand and stay retracted.
const links: [number, XY][] = [
  [6, [1705.8, 654]],
  [7, [1725, 609.9]],
  [9, [1834.2, 676.3]],
  [11, [1965.5, 613.1]],
  [13, [2074.6, 673.5]],
  [14, [2166.1, 664.9]],
  [15, [2202.1, 616.1]],
  [17, [2323.3, 679.1]],
  [18, [2415, 682.6]],
  [19, [2463.6, 624.6]],
];
const ivory = '#dde2e0',
  metal = '#9fa8ac',
  rubber = '#212831',
  dark = '#515c60';
const cylinder = new T.CylinderGeometry(0.5, 0.5, 1, 24);
const wheels = new T.CylinderGeometry(0.5, 0.5, 1, 20).rotateX(Math.PI / 2);
const paint = new T.MeshStandardMaterial({ roughness: 0.56 });
function tunnel(): T.Group {
  const frame = new Instances(),
    windows = new Instances(),
    tube = new T.Group();
  for (let seg = 0; seg < 3; seg++) {
    const x = seg * 10 + 5,
      h = 3.23 - seg * 0.1,
      w = 3.68 - seg * 0.135;
    frame.box(x, 0, 0, 10, h, w, ivory);
    frame.box(x, -h * 0.5, 0, 10, 0.33, w + 0.07, dark);
    frame.box(x, h * 0.5, 0, 10, 0.17, w + 0.13, metal);
    frame.box(x + 4.77, 0, 0, 0.33, h + 0.37, w + 0.19, '#8e9da6');
    frame.box(x + 4.64, 0, 0, 0.083, h + 0.4, w + 0.2, rubber);
    for (const f of [-1, 1]) {
      windows.box(x, 0.13, f * w * 0.5, 9.42, 1.33, 0.032, '#526d79');
      for (let i = 0; i < 7; i++)
        frame.box(x - 4.82 + i * 1.56, 0.06, f * (w * 0.5 + 0.04), 0.083, h - 0.16, 0.085, metal);
      frame.box(x, 0.79, f * (w * 0.5 + 0.04), 9.67, 0.096, 0.071, dark);
      frame.box(x, -0.58, f * (w * 0.5 + 0.04), 9.67, 0.092, 0.071, dark);
      frame.box(x, -1.34, f * (w * 0.5 + 0.09), 9.94, 0.1, 0.12, '#858b90');
      frame.box(x, h * 0.5 + 0.19, f * 1.52, 9.8, 0.11, 0.14, ivory);
    }
    for (let n = -4; n < 5; n++) frame.box(x + n, h * 0.5 + 0.1, 0, 0.074, 0.066, w - 0.09, ivory);
  }
  frame.place(tube, paint);
  windows.place(
    tube,
    new T.MeshStandardMaterial({ roughness: 0.18, metalness: 0.61, envMapIntensity: 1.9 }),
  );
  return tube;
}
function adapter(): T.Group {
  const cab = new T.Group(),
    rings = new Instances(),
    body = new Instances();
  rings.box(0, -0.15, 0, 4, 3.03, 4, metal);
  rings.box(0, 0.13, 0, 4.04, 1.36, 4.04, '#334857');
  rings.box(0, 1.55, 0, 4.19, 0.25, 4.19, ivory);
  rings.box(0, -1.56, 0, 4.12, 0.22, 4.12, dark);
  for (let i = 0; i < 12; i++) {
    const a = (i * Math.PI) / 6;
    body.box(2.02 * Math.sin(a), 0.17, 2.02 * Math.cos(a), 0.086, 1.44, 0.083, ivory, a);
  }
  body.box(0, 1.79, 0, 1.86, 0.34, 1.05, metal);
  body.box(0.25, 1.97, 0, 0.68, 0.08, 0.78, dark);
  // Folded weather seal on the aircraft side of the moving head.
  body.box(1.74, -0.06, 0, 1.4, 2.83, 2.16, '#455059');
  for (let i = 0; i <= 9; i++)
    body.box(1.62 + i * 0.103, -0.07, 0, 0.063, 2.92, 2.22, i === 9 ? rubber : '#232f38');
  body.box(1.64, -1.51, 0, 1.82, 0.155, 2.56, metal);
  body.box(0, -1.87, 0, 2.39, 0.46, 1.77, dark);
  rings.place(cab, paint, true, cylinder);
  body.place(cab, paint);
  return cab;
}
function drive(): T.Group {
  const group = new T.Group(),
    axles = new Instances(),
    tyres = new Instances();
  const struts = new Instances(),
    lift = new T.Group();
  for (const f of [-1, 1]) {
    struts.box(0, 0.5, f * 0.98, 0.493, 1, 0.465, metal);
    struts.box(0, 0.36, f * 0.98, 0.68, 0.72, 0.65, ivory);
    for (const d of [-0.49, 0.49]) {
      tyres.box(d, 0.35, f * 1.62, 0.89, 0.89, 0.45, rubber);
      tyres.box(d, 0.35, f * 1.85, 0.49, 0.49, 0.045, metal);
    }
  }
  axles.box(0, 0.64, 0, 1.36, 0.46, 3.9, metal);
  axles.box(0, 0.97, 0, 1.07, 0.24, 3.61, '#e1b02f');
  tyres.place(group, paint, true, wheels);
  axles.place(group, paint);
  struts.place(lift, paint);
  lift.position.y = 0.76;
  lift.name = 'lift';
  group.add(lift);
  return group;
}

export function jetways(
  scene: T.Scene,
  game: Tower,
): { connect: (path: XY[], spot?: number) => boolean; animate: (t: number) => void } {
  const update: ((t: number) => void)[] = [];
  const template = { tube: tunnel(), head: adapter(), truck: drive() };
  function connect(path: XY[], spot?: number): boolean {
    const link =
      spot !== undefined
        ? ([spot] as const)
        : links.find(([, end]) => distance(path.at(-1)!, end) < 0.8);
    if (!link) return false;
    const [id] = link,
      plane = game.planes.find((p) => p.spot === id);
    const type: Aircraft = plane?.type ?? (id === 9 ? 'B788' : 'B738');
    const spec = airframe(type),
      origin = path.at(-2)!;
    const doorStation =
      type === 'B77W'
        ? -15.35
        : type === 'B788'
          ? -14.78
          : type === 'A320'
            ? -13.95
            : type === 'E170'
              ? -13.89
              : -14.1;
    const radius =
      type === 'B77W'
        ? 3.1
        : type === 'B788'
          ? 2.84
          : type === 'A320'
            ? 1.97
            : type === 'E170'
              ? 1.47
              : 1.84;
    const [x, z] = stand(id, type),
      yaw = standYaw(id),
      cos = Math.cos(yaw),
      sin = Math.sin(yaw);
    const dx = -(radius + 2.52),
      dz = doorStation / spec.unit;
    const dock: XY = [x + cos * dx + sin * dz, z - sin * dx + cos * dz];
    const stowed: XY = [dock[0] - cos * 6.9, dock[1] + sin * 6.9];
    const dockHeight = spec.ground / spec.unit + 0.95;
    const tube = template.tube.clone(),
      head = template.head.clone(),
      truck = template.truck.clone();
    const lift = truck.getObjectByName('lift')!;
    tube.position.set(origin[0], 5.53, origin[1]);
    head.rotation.y = yaw;
    scene.add(tube, head, truck);
    let previous = -1;
    function place(t: number): void {
      const attached =
        type === 'DH8D'
          ? 0
          : !plane
            ? id === 6 || id === 9
              ? 1
              : 0
            : plane.phase === 'gate'
              ? 1
              : plane.phase === 'push'
                ? 1 - smooth((t - plane.start) / timing.retract)
                : plane.phase === 'done' && plane.arriving
                  ? smooth((t - plane.end - 3) / 17)
                  : 0;
      if (previous === attached) return;
      previous = attached;
      const end = lerp(stowed, dock, attached),
        y = mix(5.4, dockHeight, attached);
      const width = distance(origin, end),
        dy = y - 5.53;
      const angle = Math.atan2(origin[1] - end[1], end[0] - origin[0]);
      head.position.set(end[0], y, end[1]);
      tube.rotation.set(0, angle, Math.atan2(dy, width), 'YXZ');
      tube.scale.x = Math.hypot(width, dy) / 30;
      const [tx, tz] = lerp(origin, end, 0.82);
      truck.position.set(tx, 0, tz);
      truck.rotation.y = angle;
      lift.scale.y = 5.53 + 0.82 * dy - 2.14;
    }
    place(0);
    if (plane) update.push(place);
    return true;
  }
  return { connect, animate: (t: number) => update.forEach((f) => f(t)) };
}
