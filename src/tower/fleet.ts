import { touchdown } from './touchdown';
import { aircraftLighting, beam } from './illumination';
import * as T from 'three';
import { airliner, parkedSilhouette } from './airliner';
import { aircraftShade, tow } from './handling';
import { apronAircraft, lengths, pose, stand, standYaw, smooth, type Pose } from './itami';
import { airframe } from './loft';
import { attachRealAircraft } from './real-aircraft';
import type { Aircraft, Plane, Tower } from './operations';
import type { Airline } from './livery';

function height(type: Aircraft): number {
  const spec = airframe(type);
  return spec.ground / spec.unit;
}
function create(type: Aircraft, company: Airline, compact: boolean): T.Group {
  const model = new T.Group();
  const procedural = airliner(company, type, compact);
  procedural.name = 'procedural';
  procedural.scale.setScalar(lengths[type] / 38);
  model.add(procedural);
  return model;
}
function animator(model: T.Group) {
  const gear = model.getObjectByName('gear')!,
    wing = model.getObjectByName('wing') as T.Mesh;
  const lamp = model.getObjectByName('taxilight')!,
    beacon = model.getObjectByName('beacon')!;
  const flexible = model.children.filter((o) => o.userData.flex);
  const front = gear.getObjectByName('front-leg')!,
    left = gear.getObjectByName('port-leg')!,
    right = gear.getObjectByName('starboard-leg')!;
  const fans: T.Object3D[] = [],
    wash: T.Object3D[] = [];
  model.traverse((o) => {
    if (o.name === 'rotor' || o.name === 'fan') fans.push(o);
    if (o.name === 'propwash') wash.push(o);
  });
  return (p: Plane, a: Pose, t: number) => {
    const running = p.phase !== 'gate' && p.phase !== 'done';
    gear.visible = a.gear > 0.005;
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
    for (const o of flexible)
      o.position.y = (o.userData.rest as number) + (o.userData.flex as number) * lift;
    if (wing.morphTargetInfluences) {
      wing.morphTargetInfluences[0] = a.flaps;
      wing.morphTargetInfluences[1] = a.spoilers;
      wing.morphTargetInfluences[2] = lift;
    }
    lamp.visible = running && p.phase !== 'push';
    beacon.visible = running && (t + p.index * 0.63) % 1.25 < 0.19;
    const rpm = p.phase === 'push' ? smooth((t - p.start - 10) / 22) : running ? 1 : 0;
    for (const f of fans) {
      if (f.name === 'rotor') f.visible = !running;
      else {
        for (const part of f.children) {
          if (part.name === 'rotating') part.visible = rpm > 0.38;
          if (part.name === 'blades' || part.name === 'spiral') part.visible = rpm <= 0.38;
        }
      }
      f.rotation.z = 0.24 + (rpm > 0 ? (t - p.start) * rpm * 12.4 : 0);
    }
    for (const f of wash) {
      f.visible = running;
      f.rotation.z = t * 16.9;
    }
    return lift;
  };
}
function orient(model: T.Group, type: Aircraft, a: Pose): void {
  const d = airframe(type);
  // Rotate about the main contact patch until liftoff, including the
  // 787's aft bogie. Keep the wheels out of the pavement during flare.
  const pivot = (d.main + (type === 'B788' ? 0.54 : 0)) / d.unit;
  const shift = a.gear * (pivot * Math.sin(a.pitch) - height(type) * (1 - Math.cos(a.pitch)));
  model.position.set(a.x, a.alt + height(type) + shift - 0.093, a.z);
  model.rotation.set(a.pitch, a.yaw, a.bank, 'YXZ');
}
export function fleet(
  scene: T.Scene,
  game: Tower,
  compact: boolean,
): {
  update: (camera: T.PerspectiveCamera, focus: Plane | undefined, forward: boolean) => void;
  pick: (camera: T.PerspectiveCamera, x: number, y: number) => Plane | undefined;
} {
  const silhouettes = new Map<string, T.Group>();
  function reduced(type: Aircraft, airline: Airline, model: T.Group): T.Group {
    const key = type + airline;
    if (!silhouettes.has(key)) silhouettes.set(key, parkedSilhouette(model));
    return silhouettes.get(key)!.clone();
  }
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
    const company = p.arriving ? 'ANA' : 'JAL';
    const model = create(p.type, company, compact);
    const low = reduced(p.type, company, model);
    const lowGear = low.getObjectByName('gear')!;
    const animate = animator(model);
    const illuminate = aircraftLighting(model, p.type, evening);
    const tractor = !p.arriving ? tow(scene, p) : null;
    scene.add(low, model);
    return {
      p,
      model,
      animate,
      illuminate,
      tractor,
      low,
      lowGear,
      shade: contact(p.type),
      sourceRequested: false,
    };
  });
  const stationary = apronAircraft
    .filter(([id]) => !game.planes.some((p) => p.spot === id))
    .map(([id, type, company]) => {
      const model = create(type, company, compact),
        low = reduced(type, company, model);
      model.getObjectByName('beacon')!.visible = false;
      model.getObjectByName('taxilight')!.visible = false;
      const [x, z] = stand(id, type);
      for (const m of [model, low]) {
        m.position.set(x, height(type) - 0.105, z);
        m.rotation.y = standYaw(id);
        scene.add(m);
      }
      const shade = contact(type);
      shade.position.set(x, 0.015, z);
      shade.rotation.order = 'YXZ';
      shade.rotation.y = model.rotation.y;
      return { model, low, type, sourceRequested: false };
    });
  const update = (
    camera: T.PerspectiveCamera,
    focus: Plane | undefined,
    forward: boolean,
  ): void => {
    const t = game.time;
    contactSmoke();
    const eye = camera.position;
    if (lamp) lamp.visible = false;
    for (const parked of stationary) {
      const { model, low } = parked;
      const dist = model.position.distanceToSquared(eye);
      low.visible = dist > 174 ** 2;
      model.visible = !low.visible;
      if (!parked.sourceRequested && !low.visible) {
        parked.sourceRequested = true;
        attachRealAircraft(model, parked.type, lengths[parked.type], height(parked.type));
      }
    }
    for (const aircraft of active) {
      const { p, model, low, lowGear, tractor, shade, animate, illuminate } = aircraft;
      if ((p.arriving && p.release > t) || (!p.arriving && p.phase === 'done' && p.end + 60 < t)) {
        low.visible = model.visible = shade.visible = false;
        continue;
      }
      const a = pose(p, t);
      orient(model, p.type, a);
      low.position.copy(model.position);
      low.rotation.copy(model.rotation);
      const dist = eye.distanceTo(model.position);
      const high = dist < 210 || p === focus || dist * camera.fov < 3600;
      low.visible = !high;
      if (high && !aircraft.sourceRequested) {
        aircraft.sourceRequested = true;
        attachRealAircraft(model, p.type, lengths[p.type], height(p.type));
      }
      lowGear.visible = a.gear > 0.4;
      model.visible = high && !(forward && focus === p);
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
