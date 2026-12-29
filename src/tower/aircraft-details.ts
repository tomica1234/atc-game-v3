import * as T from 'three';
import { getAircraftDefinition, type Aircraft } from '../content/aircraft/catalog';
import { airframe } from './loft';

const templates = new Map<Aircraft, T.Group>();

/** Moving landing gear and lamp mounts used with the viewer airframes. */
export function aircraftDetails(type: Aircraft): T.Group {
  const existing = templates.get(type);
  if (existing) return existing.clone();
  const model = new T.Group();
  const family = getAircraftDefinition(type).family;
  const prop = family === 'turboprop';
  const wide = family === 'wide';
  const crown = prop ? 1.59 : family === 'regional' ? 2.02 : wide ? 1.99 : 1.92;
  const spec = airframe(type);
  const { ground } = spec;
  const porcelain = new T.MeshStandardMaterial({ color: '#e8ebef', roughness: 0.34 });
  const metal = new T.MeshStandardMaterial({ color: '#b2bcc6', metalness: 0.68, roughness: 0.32 });
  const black = new T.MeshStandardMaterial({ color: '#161d25', metalness: 0.18, roughness: 0.6 });
  function add(
    shape: T.BufferGeometry,
    material: T.Material,
    x: number,
    y: number,
    z: number,
    parent = model,
  ): T.Mesh {
    const mesh = new T.Mesh(shape, material);
    mesh.position.set(x, y, z);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    parent.add(mesh);
    return mesh;
  }
  const beacon = add(
    new T.SphereGeometry(0.105, 8, 6),
    new T.MeshBasicMaterial({ color: '#ff2525', toneMapped: false }),
    0,
    crown + 0.04,
    prop ? -4.14 : -0.81,
  );
  beacon.castShadow = false;
  beacon.name = 'beacon';
  const gear = new T.Group();
  gear.name = 'gear';
  model.add(gear);
  for (const x of [-spec.track / 2, 0, spec.track / 2]) {
    const z = x === 0 ? spec.nose : spec.main;
    const r = x === 0 ? (wide ? 0.34 : 0.33) : wide ? 0.47 : 0.54;
    const hub = r - ground;
    const length = -hub - (x === 0 ? (prop ? 0.95 : 1.24) : prop ? -0.37 : 0.86);
    add(new T.CylinderGeometry(0.075, 0.096, length, 12), metal, x, hub + length / 2, z, gear);
    if (x === 0) {
      const lamp = add(
        new T.SphereGeometry(0.135, 10, 6),
        new T.MeshBasicMaterial({ color: '#fffbe3', toneMapped: false }),
        0,
        hub + 0.54,
        z - 0.14,
        gear,
      );
      lamp.name = 'taxilight';
      lamp.castShadow = false;
    }
    const brace = add(
      new T.CylinderGeometry(0.054, 0.054, length * 1.04, 8),
      porcelain,
      x * (prop ? 1 : 0.89),
      hub + length * 0.58,
      z + 0.23,
      gear,
    );
    brace.rotation.z = prop ? 0 : x * 0.075;
    brace.rotation.x = 0.28;
    if (wide && x !== 0)
      add(new T.BoxGeometry(0.19, 0.19, type === 'B77W' ? 1.72 : 1.15), metal, x, hub, z, gear);
    const axles =
      type === 'B77W' && x !== 0 ? [-0.78, 0, 0.78] : wide && x !== 0 ? [-0.54, 0.54] : [0];
    for (const axle of axles)
      for (const side of [-1, 1]) {
        const cx = x + side * (x === 0 ? 0.19 : 0.32);
        add(
          new T.TorusGeometry(0.72 * r, 0.28 * r, 10, 24),
          black,
          cx,
          hub,
          z + axle,
          gear,
        ).rotation.y = Math.PI / 2;
        add(
          new T.CylinderGeometry(0.49 * r, 0.49 * r, 0.54 * r, 16),
          metal,
          cx,
          hub,
          z + axle,
          gear,
        ).rotation.z = Math.PI / 2;
      }
  }
  // The axles keep their diameter as the complete struts pivot into their bays.
  for (const f of [-1, 0, 1]) {
    const leg = new T.Group();
    leg.name = f === 0 ? 'front-leg' : f < 0 ? 'port-leg' : 'starboard-leg';
    leg.position.set(
      (f * spec.track) / 2,
      f === 0 ? (prop ? -0.95 : -1.24) : prop ? 0.37 : -0.86,
      f === 0 ? spec.nose : spec.main,
    );
    for (const part of [...gear.children]) {
      if (part instanceof T.Group || Math.round((2 * part.position.x) / spec.track) !== f) continue;
      part.position.sub(leg.position);
      leg.add(part);
    }
    gear.add(leg);
  }
  templates.set(type, model);
  return model.clone();
}
