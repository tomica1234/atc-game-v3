import * as T from 'three';
import { getAircraftDefinition, type Aircraft } from '../content/aircraft/catalog';
import { aircraftDetails } from './aircraft-details';
import { dent } from './airframe-dent';
import { contactFragments } from './contact-fragments';
import { surfacePoint } from './contact-points';
import { fireDelay } from './contact-sound';
import type { AircraftImpact } from './engine';
import type { Pose } from './flightpath';
import { impactEffect } from './impact-effect';
import { applyViewerLivery, liveryForCallsign, viewerAircraftParts } from './real-aircraft';
import { breakWing } from './wing-break';

interface ContactPoint {
  local: T.Vector3;
  world: T.Vector3;
  inward: T.Vector3;
  wing?: 1 | -1;
}

function contactPoints(
  model: T.Group,
  type: Aircraft,
  position: T.Vector3,
  attitude: T.Euler,
): ContactPoint[] {
  const { length, height } = getAircraftDefinition(type);
  const centerline = (point: T.Vector3): boolean => Math.abs(point.x) < length * 0.025;
  const fuselage = (point: T.Vector3): boolean =>
    centerline(point) && point.y > -height * 0.19 && point.y < height * 0.28;
  const localPoints = [
    { local: surfacePoint(model, 'z', -1, fuselage), inward: new T.Vector3(0, 0, 1) },
    { local: surfacePoint(model, 'z', 1, fuselage), inward: new T.Vector3(0, 0, -1) },
    {
      local: surfacePoint(
        model,
        'y',
        1,
        (point) =>
          centerline(point) &&
          point.z > length * 0.16 &&
          point.z < length * 0.34 &&
          point.y < height * 0.31,
      ),
      inward: new T.Vector3(0, -1, 0),
    },
    ...([-1, 1] as const).map((wing) => ({
      local: surfacePoint(model, 'x', wing, () => true),
      inward: new T.Vector3(-wing, 0, 0),
      wing,
    })),
  ];
  return localPoints.map((point) => ({
    ...point,
    world: point.local.clone().applyEuler(attitude).add(position),
  }));
}

function closestPair(first: ContactPoint[], second: ContactPoint[]): [ContactPoint, ContactPoint] {
  let pair: [ContactPoint, ContactPoint] = [first[0]!, second[0]!];
  let distance = Infinity;
  for (const a of first) {
    for (const b of second) {
      const gap = a.world.distanceToSquared(b.world);
      if (gap >= distance) continue;
      pair = [a, b];
      distance = gap;
    }
  }
  return pair;
}

function prepareModel(
  template: T.Group,
  type: Aircraft,
  pose: Pose,
  callsign: string,
): {
  group: T.Group;
  position: T.Vector3;
  attitude: T.Euler;
  points: ContactPoint[];
} {
  const group = template.clone(true);
  applyViewerLivery(group, type, liveryForCallsign(callsign, type));
  const dimensions = getAircraftDefinition(type);
  const { gear } = viewerAircraftParts(group);
  if (pose.gear < 0.4) {
    for (const wheel of gear) wheel.visible = false;
  } else if (!gear.length) {
    const undercarriage = aircraftDetails(type).getObjectByName('gear')!;
    undercarriage.scale.setScalar(dimensions.length / 38);
    undercarriage.getObjectByName('taxilight')!.visible = false;
    group.add(undercarriage);
  }
  const position = new T.Vector3(pose.x, pose.alt + dimensions.ground - 0.093, pose.z);
  const attitude = new T.Euler(pose.pitch, pose.yaw, pose.bank, 'YXZ');
  return { group, position, attitude, points: contactPoints(group, type, position, attitude) };
}

function deform(
  group: T.Group,
  type: Aircraft,
  point: ContactPoint,
  ground: boolean,
): { update: (age: number) => void; dispose: () => void } {
  if (point.wing && !ground) return breakWing(group, point.wing, 0.7);
  const { length } = getAircraftDefinition(type);
  const radius = Math.min(3.8, length * 0.078);
  const damage = dent(
    group,
    point.local,
    radius,
    point.inward.clone().multiplyScalar(ground ? 0.48 : 1.28),
  );
  return {
    update(age) {
      damage.update(Math.min(age / 0.14, 1));
    },
    dispose: damage.dispose,
  };
}

function stageImpact(
  scene: T.Scene,
  templates: ReadonlyMap<Aircraft, T.Group>,
  impact: AircraftImpact,
): { point: T.Vector3; update: (age: number) => void; dispose: () => void } {
  const ground = impact.kind === 'ground';
  const [first, second] = impact.types;
  const a = prepareModel(templates.get(first)!, first, impact.poses[0], impact.first);
  const b = prepareModel(templates.get(second)!, second, impact.poses[1], impact.second);
  const pair = closestPair(a.points, b.points);
  const point = pair[0].world.clone().lerp(pair[1].world, 0.5);
  const apart = a.position.clone().sub(b.position);
  apart.y = 0;
  if (apart.lengthSq() < 1e-5) apart.set(Math.cos(a.attitude.y), 0, -Math.sin(a.attitude.y));
  apart.normalize();
  const effects = ([a, b] as const).map((model, index) => {
    const i = index === 0 ? 0 : 1;
    const contact = pair[i];
    const type = impact.types[i];
    const outward = i === 0 ? apart.clone() : apart.clone().negate();
    const turn = outward.dot(new T.Vector3(1, 0, 0).applyEuler(model.attitude)) < 0 ? -1 : 1;
    const damage = deform(model.group, type, contact, ground);
    const aligned = model.position.clone().add(point.clone().sub(contact.world));
    if (ground) aligned.y = model.position.y;
    const speed = impact.poses[i].speed;
    const floor = getAircraftDefinition(type).ground;
    const forward = new T.Vector3(-Math.sin(model.attitude.y), 0, -Math.cos(model.attitude.y));
    scene.add(model.group);
    return {
      update(age: number) {
        const reaction = 1 - Math.exp(-5 * age);
        model.group.position.copy(aligned);
        model.group.rotation.copy(model.attitude);
        if (ground) {
          model.group.position.addScaledVector(forward, Math.min(1.2, speed * 0.18) * reaction);
          model.group.rotation.x += Math.sin(age * 21) * Math.exp(-7 * age) * 0.012;
        } else {
          model.group.position.addScaledVector(forward, Math.min(18, speed * 0.2) * age);
          model.group.position.addScaledVector(outward, (4.5 + i * 2.4) * age);
          model.group.position.y = Math.max(floor, aligned.y - (2.4 + i * 0.7) * age ** 2);
          model.group.rotation.z += turn * reaction * (contact.wing ? 0.56 : 0.34);
          model.group.rotation.y -= turn * reaction * 0.18;
          model.group.rotation.x -= reaction * 0.24;
        }
        damage.update(age);
      },
      dispose() {
        damage.dispose();
        model.group.removeFromParent();
      },
    };
  });
  return {
    point,
    update: (age) => effects.forEach((effect) => effect.update(age)),
    dispose: () => effects.forEach((effect) => effect.dispose()),
  };
}

export function aircraftImpact(
  scene: T.Scene,
  templates: ReadonlyMap<Aircraft, T.Group>,
): (impact: AircraftImpact | undefined, age: number) => T.Vector3 | undefined {
  const fragments = contactFragments(scene);
  const fireball = impactEffect(scene);
  const origin = new T.Vector3();
  let current: AircraftImpact | undefined;
  let shot: ReturnType<typeof stageImpact> | undefined;
  return (impact, age) => {
    if (impact !== current) {
      shot?.dispose();
      current = impact;
      shot = impact ? stageImpact(scene, templates, impact) : undefined;
    }
    shot?.update(age);
    const point = shot?.point;
    const ground = impact?.kind === 'ground';
    fragments(point ? age : -1, point ?? origin, ground);
    fireball(ground || age < fireDelay ? undefined : point, Math.max(0, age - fireDelay));
    return point;
  };
}
