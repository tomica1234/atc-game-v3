import * as THREE from 'three';
import type { AirportData } from '../../core/airport/airport-data';
import type { WorldPosition } from '../../core/math/vector2d';

export interface AirportLabel {
  readonly text: string;
  readonly position: THREE.Vector3;
  readonly kind: 'runway' | 'taxiway' | 'stand' | 'building';
}

export function point3(point: WorldPosition, height = 0): THREE.Vector3 {
  return new THREE.Vector3(point.x, height, -point.y);
}

export function pavementBetween(
  from: WorldPosition,
  to: WorldPosition,
  width: number,
  height: number,
  material: THREE.Material,
): THREE.Mesh {
  const a = point3(from, height);
  const b = point3(to, height);
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(width, 0.4, a.distanceTo(b)), material);
  mesh.position.copy(a).lerp(b, 0.5);
  mesh.rotation.y = Math.atan2(b.x - a.x, b.z - a.z);
  return mesh;
}

function box(
  width: number,
  height: number,
  depth: number,
  color: THREE.ColorRepresentation,
  center: THREE.Vector3,
): THREE.Mesh {
  const mesh = new THREE.Mesh(
    new THREE.BoxGeometry(width, height, depth),
    new THREE.MeshStandardMaterial({ color, roughness: 0.86 }),
  );
  mesh.position.copy(center);
  return mesh;
}

export function buildAirportScene(
  scene: THREE.Scene,
  airport: AirportData,
): { labels: AirportLabel[]; bounds: THREE.Box3 } {
  const labels: AirportLabel[] = [];
  const bounds = new THREE.Box3();
  const grass = box(120000, 4, 120000, '#476650', new THREE.Vector3(0, -3.5, 0));
  scene.add(grass);

  const asphalt = new THREE.MeshStandardMaterial({ color: '#3c4852' });
  const taxiPavement = new THREE.MeshStandardMaterial({ color: '#65737b' });
  const white = new THREE.MeshBasicMaterial({ color: '#f6f5e6' });
  const yellow = new THREE.MeshBasicMaterial({ color: '#f2c461' });
  const paint = new THREE.BoxGeometry();
  const matrix = new THREE.Matrix4();
  const marks: THREE.Matrix4[] = [];
  const addMarking = (width: number, depth: number, x: number, z: number): void => {
    marks.push(matrix.makeScale(width, 0.2, depth).setPosition(x, 0.7, z).clone());
  };

  for (const taxiway of airport.taxiways) {
    for (const [index, from] of taxiway.path.slice(0, -1).entries()) {
      const to = taxiway.path[index + 1]!;
      scene.add(pavementBetween(from, to, taxiway.widthMeters, 0.05, taxiPavement));
      scene.add(pavementBetween(from, to, 1.4, 0.4, yellow));
      bounds.expandByPoint(point3(from)).expandByPoint(point3(to));
    }
    const start = taxiway.path[0];
    const end = taxiway.path.at(-1);
    if (start && end) {
      labels.push({
        text: taxiway.name,
        position: point3({ x: (start.x + end.x) / 2, y: (start.y + end.y) / 2 }, 8),
        kind: 'taxiway',
      });
    }
  }

  for (const runway of airport.runways) {
    const start = runway.thresholdPosition;
    const end = runway.departureEndPosition;
    const length = Math.hypot(end.x - start.x, end.y - start.y);
    const runwayGroup = new THREE.Group();
    runwayGroup.position.copy(point3(start));
    runwayGroup.rotation.y = Math.atan2(end.x - start.x, start.y - end.y);
    const surface = new THREE.Mesh(new THREE.BoxGeometry(runway.widthMeters, 0.4, length), asphalt);
    surface.position.set(0, 0.2, length / 2);
    runwayGroup.add(surface);

    marks.length = 0;
    for (const side of [-1, 1]) {
      addMarking(1.8, length, side * (runway.widthMeters / 2 - 2), length / 2);
      for (let stripe = 1; stripe <= 4; stripe++) {
        const x = (side * stripe * runway.widthMeters) / 12;
        addMarking(2.5, 24, x, 24);
        addMarking(2.5, 24, x, length - 24);
      }
    }
    for (let offset = 105; offset < length - 95; offset += 75) {
      addMarking(2.6, 32, 0, offset);
    }
    const markings = new THREE.InstancedMesh(paint, white, marks.length);
    marks.forEach((transform, index) => markings.setMatrixAt(index, transform));
    runwayGroup.add(markings);
    scene.add(runwayGroup);
    bounds.expandByPoint(point3(start)).expandByPoint(point3(end));
    labels.push({ text: runway.designation, position: point3(start, 10), kind: 'runway' });

    for (const hold of runway.holdingPositions) {
      const holdBar = new THREE.Mesh(new THREE.BoxGeometry(24, 0.4, 4), yellow);
      holdBar.position.copy(point3(hold.position, 1));
      holdBar.rotation.y = runwayGroup.rotation.y + Math.PI / 2;
      scene.add(holdBar);
    }
  }

  for (const item of airport.staticFurniture ?? []) {
    const width = item.widthMeters;
    const depth = item.heightMeters;
    const height = item.kind === 'APRON' ? 0.5 : item.kind === 'TOWER' ? 48 : 18;
    const center = point3(item.position, item.kind === 'APRON' ? -0.55 : height / 2);
    const color = item.kind === 'APRON' ? '#82908c' : '#a9b6bd';
    scene.add(box(width, height, depth, color, center));
    if (item.kind !== 'APRON') {
      const cabin = item.kind === 'TOWER' ? 0.8 : 1.02;
      scene.add(box(width * cabin, 7, depth * cabin, '#354f61', point3(item.position, height + 1)));
      if (item.label)
        labels.push({
          text: item.label,
          position: point3(item.position, height + 8),
          kind: 'building',
        });
    }
    bounds.expandByPoint(center);
  }

  for (const gate of airport.gates) {
    scene.add(box(75, 0.3, 75, '#858f94', point3(gate.position, -0.36)));
    labels.push({ text: gate.number, position: point3(gate.position, 4), kind: 'stand' });
    bounds.expandByPoint(point3(gate.position));
  }

  // A low, deterministic skyline kept outside the playable airport.
  const city = new THREE.InstancedMesh(
    new THREE.BoxGeometry(),
    new THREE.MeshStandardMaterial(),
    2600,
  );
  city.name = 'skyline';
  const origin = bounds.getCenter(new THREE.Vector3());
  const corridors = airport.runways.map((runway) => {
    const start = point3(runway.thresholdPosition);
    const axis = point3(runway.departureEndPosition).sub(start).normalize();
    return { start, axis };
  });
  let count = 0;
  for (let i = -25; i <= 25; i++)
    for (let j = -25; j <= 25; j++) {
      const x = origin.x + i * 126;
      const z = origin.z + j * 126;
      if (
        x > bounds.min.x - 190 &&
        x < bounds.max.x + 190 &&
        z > bounds.min.z - 190 &&
        z < bounds.max.z + 190
      )
        continue;
      if (
        corridors.some(
          ({ start, axis }) => Math.abs((x - start.x) * axis.z - (z - start.z) * axis.x) < 180,
        )
      )
        continue;
      if (count >= city.count) break;
      const k = Math.abs(i * 37 + j * 19 + i * j * 11);
      const height = 9 + (k % 21) + (k % 17 === 0 ? 38 : 0);
      city.setMatrixAt(
        count,
        matrix.makeScale(43 + (k % 47), height, 34 + (k % 54)).setPosition(x, height / 2 - 1.5, z),
      );
      city.setColorAt(count, new THREE.Color().setHSL(0.56, 0.11, 0.48 + (k % 23) / 100));
      count++;
    }
  city.count = count;
  scene.add(city);
  return { labels, bounds };
}

/** A reusable twin-engine jet model. Local forward is north (negative Z). */
export function buildAircraftModel(accentColor: string): THREE.Group {
  const body = new THREE.MeshStandardMaterial({ color: '#fffaf0', roughness: 0.62 });
  const wing = new THREE.MeshStandardMaterial({ color: '#bacbd2', roughness: 0.76 });
  const accent = new THREE.MeshStandardMaterial({ color: accentColor, roughness: 0.62 });
  const glass = new THREE.MeshStandardMaterial({ color: '#243b50' });
  const model = new THREE.Group();

  const fuselage = new THREE.Mesh(new THREE.CapsuleGeometry(2.5, 30, 5, 12), body);
  fuselage.rotation.x = Math.PI / 2;
  model.add(fuselage);
  const windshield = new THREE.Mesh(new THREE.SphereGeometry(2.15, 10, 6), glass);
  windshield.position.set(0, 1.9, -13);
  windshield.scale.set(0.83, 0.45, 1.05);
  model.add(windshield);

  const pairedWing = (
    span: number,
    rootFront: number,
    tipFront: number,
    rootBack: number,
    tipBack: number,
    thickness: number,
    material: THREE.Material,
  ): THREE.Mesh => {
    const shape = new THREE.Shape();
    shape.moveTo(0, rootFront);
    shape.lineTo(span, tipFront);
    shape.lineTo(span, tipBack);
    shape.lineTo(0, rootBack);
    shape.lineTo(-span, tipBack);
    shape.lineTo(-span, tipFront);
    shape.closePath();
    const mesh = new THREE.Mesh(
      new THREE.ExtrudeGeometry(shape, { depth: thickness, bevelEnabled: false }),
      material,
    );
    mesh.rotation.x = Math.PI / 2;
    return mesh;
  };

  model.add(
    pairedWing(18, -4, 1, 5, 3.3, 0.55, wing),
    pairedWing(6, 11, 14, 16, 15.6, 0.4, accent),
  );

  const finShape = new THREE.Shape();
  finShape.moveTo(9, 1);
  finShape.lineTo(14, 7);
  finShape.lineTo(16, 7);
  finShape.lineTo(16.5, 1);
  finShape.closePath();
  const fin = new THREE.Mesh(
    new THREE.ExtrudeGeometry(finShape, { depth: 0.6, bevelEnabled: false }),
    accent,
  );
  fin.rotation.y = -Math.PI / 2;
  model.add(fin);

  const engineGeometry = new THREE.CylinderGeometry(1.9, 1.6, 5, 12);
  const intakeGeometry = new THREE.CircleGeometry(1.4, 12);
  for (const side of [-1, 1]) {
    const engine = new THREE.Mesh(engineGeometry, accent);
    engine.rotation.x = -Math.PI / 2;
    engine.position.set(side * 6, -1.55, -1.1);
    const intake = new THREE.Mesh(intakeGeometry, glass);
    intake.rotation.y = Math.PI;
    intake.position.set(engine.position.x, engine.position.y, -3.62);
    model.add(engine, intake);
  }
  const windows = new THREE.InstancedMesh(new THREE.BoxGeometry(0.18, 0.44, 0.32), glass, 52);
  let index = 0;
  for (const side of [-1, 1]) {
    for (let row = 0; row < 26; row++) {
      windows.setMatrixAt(
        index++,
        new THREE.Matrix4().makeTranslation(side * 2.43, 0.58, row - 12.5),
      );
    }
  }
  model.add(windows);
  const gear = new THREE.Group();
  gear.name = 'gear';
  for (const x of [-3, 0, 3]) {
    const z = x === 0 ? -11 : 2;
    gear.add(box(0.26, 3.8, 0.26, '#75818b', new THREE.Vector3(x, -1.9, z)));
    const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.63, 0.63, 0.85, 12), glass);
    wheel.rotation.z = Math.PI / 2;
    wheel.position.set(x, -3.67, z);
    gear.add(wheel);
  }
  const shadow = new THREE.Mesh(
    new THREE.CircleGeometry(1, 24),
    new THREE.MeshBasicMaterial({
      color: '#15212c',
      transparent: true,
      opacity: 0.32,
      depthWrite: false,
    }),
  );
  shadow.rotation.x = -Math.PI / 2;
  shadow.scale.set(7, 17, 1);
  shadow.position.set(0, -3.35, 0);
  gear.add(shadow);
  model.add(gear);
  return model;
}
