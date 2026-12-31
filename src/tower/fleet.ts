import { touchdown } from './touchdown';
import { aircraftLighting, beam } from './illumination';
import * as T from 'three';
import { aircraftDetails } from './aircraft-details';
import { aircraftShade, tow } from './handling';
import { apronAircraft, lengths, pose, stand, standYaw, smooth, type Pose } from './itami';
import { airframe } from './loft';
import {
  applyViewerLivery,
  liveryForCallsign,
  viewerAircraftParts,
  type ViewerLivery,
} from './real-aircraft';
import type { Aircraft, Plane, Tower } from './operations';

function height(type: Aircraft): number {
  const spec = airframe(type);
  return spec.ground / spec.unit;
}
function create(
  source: T.Group,
  type: Aircraft,
  livery?: ViewerLivery,
): ReturnType<typeof viewerAircraftParts> & { model: T.Group; details: T.Group } {
  const body = source.clone();
  applyViewerLivery(body, type, livery);
  const details = aircraftDetails(type);
  const parts = viewerAircraftParts(body);
  const model = new T.Group();
  model.add(details, body);
  details.scale.setScalar(lengths[type] / 38);
  // The Q400 source already contains its wheels. Use the moving game gear for
  // airframes whose viewer model does not include an undercarriage.
  if (parts.gear.length) {
    const supports = details.getObjectByName('gear')!;
    supports.traverse((node) => {
      if (node instanceof T.Mesh && node.name !== 'taxilight') node.visible = false;
    });
  }
  // Parked apron planes start on the ground with gear extended.
  for (const wheel of parts.retractedWheels) wheel.visible = false;
  if (parts.noseGearBayCover) parts.noseGearBayCover.visible = false;
  return { model, details, ...parts };
}
function animator(
  details: T.Group,
  {
    gear: nativeGear,
    props,
    retractedWheels,
    noseGearBayCover,
  }: ReturnType<typeof viewerAircraftParts>,
) {
  const gear = details.getObjectByName('gear')!;
  const lamp = details.getObjectByName('taxilight')!;
  const beacon = details.getObjectByName('beacon')!;
  const front = gear.getObjectByName('front-leg')!;
  const left = gear.getObjectByName('port-leg')!;
  const right = gear.getObjectByName('starboard-leg')!;
  const parked = props.map((prop) => prop.quaternion.clone());
  return (p: Plane, a: Pose, t: number) => {
    const running = p.phase !== 'gate' && p.phase !== 'done';
    gear.visible = a.gear > 0.005;
    if (noseGearBayCover) noseGearBayCover.visible = !gear.visible;
    for (const wheel of nativeGear) wheel.visible = a.gear > 0.4;
    for (const wheel of retractedWheels) wheel.visible = a.gear < 0.45;
    const fold = ((1 - a.gear) * Math.PI) / 2;
    front.rotation.x = fold;
    if (p.type === 'DH8D') left.rotation.x = right.rotation.x = -fold;
    else {
      left.rotation.z = fold;
      right.rotation.z = -fold;
    }
    const lift =
      p.phase === 'land'
        ? 1 - smooth((t - p.start) / 4.75)
        : p.phase === 'depart'
          ? smooth((a.speed - 26) / 45)
          : a.alt > 0
            ? 1
            : 0;
    lamp.visible = running && p.phase !== 'push';
    beacon.visible = running && (t + p.index * 0.63) % 1.25 < 0.19;
    const rpm = p.phase === 'push' ? smooth((t - p.start - 10) / 22) : running ? 1 : 0;
    props.forEach((prop, index) => {
      prop.quaternion.copy(parked[index]!);
      prop.rotateX(rpm > 0 ? (t - p.start) * rpm * 16.9 : 0);
    });
    return lift;
  };
}
function orient(model: T.Group, type: Aircraft, a: Pose): void {
  const d = airframe(type);
  // Rotate about the main contact patch until liftoff, including the
  // 787's aft bogie. Keep the wheels out of the pavement during flare.
  const pivot = (d.main + (type === 'B788' || type === 'B77W' ? 0.56 : 0)) / d.unit;
  const shift = a.gear * (pivot * Math.sin(a.pitch) - height(type) * (1 - Math.cos(a.pitch)));
  model.position.set(a.x, a.alt + height(type) + shift - 0.093, a.z);
  model.rotation.set(a.pitch, a.yaw, a.bank, 'YXZ');
}
export function fleet(
  scene: T.Scene,
  game: Tower,
  templates: ReadonlyMap<Aircraft, T.Group>,
): {
  update: (camera: T.PerspectiveCamera, focus: Plane | undefined, forward: boolean) => void;
  pick: (camera: T.PerspectiveCamera, x: number, y: number) => Plane | undefined;
} {
  const contactSmoke = touchdown(scene, game);
  const evening = game.day.hour >= 17;
  const lamp = evening ? beam(scene) : undefined;
  const shadows = new Map<Aircraft, ReturnType<typeof aircraftShade>>();
  function contact(type: Aircraft): T.Mesh<T.PlaneGeometry, T.MeshBasicMaterial> {
    if (!shadows.has(type)) shadows.set(type, aircraftShade(type));
    const shadow = shadows.get(type)!;
    const m = shadow.clone();
    m.material = shadow.material.clone();
    scene.add(m);
    return m;
  }
  const active = game.planes.map((p) => {
    const { model, details, ...parts } = create(
      templates.get(p.type)!,
      p.type,
      liveryForCallsign(p.id, p.type),
    );
    const animate = animator(details, parts);
    const illuminate = aircraftLighting(model, p.type, evening);
    const tractor = !p.arriving ? tow(scene, p) : null;
    scene.add(model);
    return { p, model, animate, illuminate, tractor, shade: contact(p.type) };
  });
  for (const [id, type, livery] of apronAircraft) {
    if (game.planes.some((p) => p.spot === id)) continue;
    const { model, details } = create(templates.get(type)!, type, livery);
    details.getObjectByName('beacon')!.visible = false;
    details.getObjectByName('taxilight')!.visible = false;
    const [x, z] = stand(id, type);
    model.position.set(x, height(type) - 0.105, z);
    model.rotation.y = standYaw(id);
    scene.add(model);
    const shade = contact(type);
    shade.position.set(x, 0.015, z);
    shade.rotation.order = 'YXZ';
    shade.rotation.y = model.rotation.y;
  }
  const update = (
    camera: T.PerspectiveCamera,
    focus: Plane | undefined,
    forward: boolean,
  ): void => {
    const t = game.time;
    contactSmoke();
    if (lamp) lamp.visible = false;
    for (const { p, model, tractor, shade, animate, illuminate } of active) {
      const standReusedByOther =
        (!p.arriving &&
          p.release > t &&
          game.planes.some(
            (q) => q !== p && q.spot === p.spot && q.release < p.release && q.phase !== 'done',
          )) ||
        (p.arriving &&
          p.phase === 'done' &&
          game.planes.some(
            (q) => q !== p && q.spot === p.spot && q.release > p.release && t >= q.release - 30,
          ));
      if (
        p.id === game.impact?.first ||
        p.id === game.impact?.second ||
        (p.arriving && p.release > t) ||
        (!p.arriving && p.phase === 'done' && p.end + 60 < t) ||
        standReusedByOther
      ) {
        model.visible = shade.visible = false;
        continue;
      }
      const a = pose(p, t);
      orient(model, p.type, a);
      model.visible = !(forward && focus === p);
      if (model.visible) {
        const lift = animate(p, a, t);
        illuminate(p, a, t, camera, lift);
      }
      if (lamp && p === focus && a.alt < 24 && !['push', 'gate', 'done'].includes(p.phase)) {
        lamp.visible = true;
        lamp.material.opacity = 0.67 * (1 - a.alt / 24);
        const r = lengths[p.type] * 0.4 + 30;
        lamp.rotation.y = a.yaw;
        lamp.position.set(a.x - Math.sin(a.yaw) * r, 0.074, a.z - Math.cos(a.yaw) * r);
      }
      shade.visible = a.alt < 35;
      shade.position.set(a.x, 0.061, a.z);
      shade.rotation.order = 'YXZ';
      shade.rotation.y = a.yaw;
      shade.material.opacity = Math.exp(-a.alt * 0.137);
      tractor?.(a, t);
    }
  };
  const pick = (camera: T.PerspectiveCamera, x: number, y: number): Plane | undefined => {
    let match: Plane | undefined,
      closest = 0.055;
    for (const { p, model } of active) {
      if (game.time < p.release || p.phase === 'done') continue;
      const ndc = model.position.clone().project(camera);
      if (ndc.z < -1 || ndc.z > 1) continue;
      const d = Math.hypot((ndc.x - x) * camera.aspect, ndc.y - y);
      if (d < closest) {
        closest = d;
        match = p;
      }
    }
    return match;
  };
  return { update, pick };
}
