import { fan } from './fan';
import * as T from 'three';
import { fuselageGeometry } from '../content/aircraft/fuselage';
import { paintScheme, finMark, wingPaint, type Airline } from './livery';

import { airfoil } from '../content/aircraft/wing';
import { modelProfile, type ModelId } from '../content/aircraft/model-registry';
import { modelPaint } from './model-paint';
import { propeller } from './regional';
const models = new Map<string, T.Group>();
export function airliner(airline: Airline, type: ModelId = 'B738', compact = false): T.Group {
  const color = airline + type + (compact ? '2k' : '4k');
  const data = modelProfile(type);
  const artwork = data.artwork;
  const prop = data.propeller;
  const cached = models.get(color);
  if (cached) return cached.clone();
  const model = new T.Group();
  const paint = new T.MeshPhysicalMaterial({
    map: artwork ? paintScheme(airline, artwork, compact) : modelPaint(data, compact),
    roughness: 0.31,
    clearcoat: 0.4,
    clearcoatRoughness: 0.2,
  });
  const porcelain = new T.MeshStandardMaterial({ color: '#e8ebef', roughness: 0.34 });
  const metal = new T.MeshStandardMaterial({ color: '#b2bcc6', metalness: 0.68, roughness: 0.32 });
  const black = new T.MeshStandardMaterial({ color: '#161d25', metalness: 0.18, roughness: 0.6 });
  const livery = new T.MeshStandardMaterial({
    color: !artwork ? '#153b65' : airline === 'JAL' ? '#fbfcff' : '#143989',
    roughness: 0.28,
  });
  const { ground } = data;
  const flexAt = (fraction: number): number => {
    const f = Math.min(1, Math.max(0, (Math.abs(fraction) - 0.14) / 0.86));
    return data.wingFlex * f * f * (1.38 - 0.38 * f);
  };
  function add(
    shape: T.BufferGeometry,
    material: T.Material,
    x = 0,
    y = 0,
    z = 0,
    parent = model,
  ): T.Mesh {
    const m = new T.Mesh(shape, material);
    m.position.set(x, y, z);
    m.castShadow = true;
    m.receiveShadow = true;
    parent.add(m);
    return m;
  }
  const stations = data.stations;
  add(fuselageGeometry(stations, data.crossSectionExponent), paint);
  const skin = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.39, metalness: 0.19 });
  const wingSkin = skin.clone();
  if (artwork) wingSkin.map = wingPaint(airline, artwork, compact);
  const wing = data.wing;
  const tail = data.tail;
  add(
    airfoil(
      wing.half,
      wing.sections,
      wing.start,
      wing.winglets,
      !!data.blueWingTip && airline === 'ANA',
      false,
      flexAt,
    ),
    wingSkin,
  ).name = 'wing';
  add(airfoil(tail.half, tail.sections, tail.start, tail.winglets, false, true, flexAt), skin);
  const exhaust = stations[stations.length - 1]!;
  add(new T.CircleGeometry(exhaust[1], 24), black, 0, exhaust[2], exhaust[0] + 0.001).scale.y =
    exhaust[3] / exhaust[1];
  function profile(path: number[][], thickness: number, material: T.Material): T.Mesh {
    const s = new T.Shape();
    path.forEach(([z, y], i) => {
      if (!i) s.moveTo(z!, y!);
      else s.lineTo(z!, y!);
    });
    s.closePath();
    const m = add(
      new T.ExtrudeGeometry(s, { depth: thickness, bevelEnabled: false }),
      material,
      thickness / 2,
    );
    m.rotation.y = -Math.PI / 2;
    return m;
  }
  profile(data.fin, data.finThickness, livery);
  if (airline === 'ANA' && data.finAccent.length) {
    profile(
      data.finAccent,
      data.finThickness + 0.003,
      new T.MeshStandardMaterial({ color: '#009fdf', roughness: 0.35 }),
    );
  }
  if (data.finMark) {
    const decal = new T.MeshStandardMaterial({
      map: finMark(airline),
      transparent: true,
      depthWrite: false,
    });
    const [width, height, y, z, angle] = airline === 'JAL' ? data.finMark.jal : data.finMark.ana;
    for (const side of [-1, 1]) {
      const logo = add(new T.PlaneGeometry(width, height), decal, side * 0.143, y, z);
      logo.rotation.y = (side * Math.PI) / 2;
      if (angle) logo.rotateZ(-side * angle);
      logo.castShadow = false;
    }
  }
  if (data.tipFence) {
    const fence = data.tipFence;
    for (const side of [-1, 1]) {
      const part = profile(fence.path, fence.thickness, porcelain);
      part.position.x += side * fence.x;
      part.position.y = fence.y;
      flexible(part);
    }
  }
  // Wing-to-body fairing, dorsal aerials and satellite radome.
  if (data.fairing)
    add(new T.SphereGeometry(1, 32, 16), porcelain, 0, -1.24, -0.36).scale.set(...data.fairing);
  const crown = data.crown;
  if (data.radome)
    add(new T.SphereGeometry(1, 24, 10), porcelain, 0, crown - 0.063, 3.75).scale.set(
      0.49,
      0.21,
      1.06,
    );
  for (const z of [-8.8, 6.15])
    profile(
      [
        [z, crown - 0.045],
        [z + 0.11, crown + 0.24],
        [z + 0.19, crown + 0.24],
        [z + 0.24, crown - 0.045],
      ],
      0.039,
      porcelain,
    );
  const beacon = add(
    new T.SphereGeometry(0.105, 8, 6),
    new T.MeshBasicMaterial({ color: '#ff2525', toneMapped: false }),
    0,
    crown + 0.04,
    data.beaconZ,
  );
  beacon.castShadow = false;
  beacon.name = 'beacon';
  const gear = new T.Group();
  gear.name = 'gear';
  model.add(gear);
  for (const definition of data.gears) {
    const { x, z, radius: r, pivotY, axles, offset } = definition;
    const hub = r - ground;
    const length = pivotY - hub;
    const leg = new T.Group();
    leg.name = definition.name;
    leg.userData.foldAxis = definition.foldAxis;
    leg.userData.foldSign = definition.foldSign;
    // Build in the shared model frame and then transfer to the hinge frame.
    add(new T.CylinderGeometry(0.075, 0.096, length, 12), metal, x, hub + length / 2, z, leg);
    if (definition.name === 'front-leg') {
      const lamp = add(
        new T.SphereGeometry(0.135, 10, 6),
        new T.MeshBasicMaterial({ color: '#fffbe3', toneMapped: false }),
        x,
        hub + 0.54,
        z - 0.14,
        leg,
      );
      lamp.name = 'taxilight';
      lamp.castShadow = false;
    }
    const brace = add(
      new T.CylinderGeometry(0.054, 0.054, length * 1.04, 8),
      porcelain,
      x * definition.braceX,
      hub + length * 0.58,
      z + 0.23,
      leg,
    );
    brace.rotation.z = definition.braceTilt;
    brace.rotation.x = 0.28;
    if (axles.length > 1)
      add(new T.BoxGeometry(0.19, 0.19, axles.at(-1)! - axles[0]! + 0.07), metal, x, hub, z, leg);
    for (const axle of axles)
      for (const side of [-1, 1]) {
        const cx = x + side * offset;
        add(
          new T.TorusGeometry(0.72 * r, 0.28 * r, 10, 24),
          black,
          cx,
          hub,
          z + axle,
          leg,
        ).rotation.y = Math.PI / 2;
        add(
          new T.CylinderGeometry(0.49 * r, 0.49 * r, 0.54 * r, 16),
          metal,
          cx,
          hub,
          z + axle,
          leg,
        ).rotation.z = Math.PI / 2;
      }
    leg.position.set(x, pivotY, z);
    for (const part of leg.children) part.position.sub(leg.position);
    gear.add(leg);
  }
  const [lx, ly, lz] = data.light;
  function flexible(part: T.Object3D): void {
    part.userData.flex = flexAt(part.position.x / wing.half);
    part.userData.rest = part.position.y;
  }
  for (const side of [-1, 1]) {
    const lamp = add(
      new T.SphereGeometry(0.065, 8, 5),
      new T.MeshBasicMaterial({ color: side === 1 ? '#4bef85' : '#ff2929' }),
      side * lx,
      ly,
      lz,
    );
    lamp.castShadow = false;
    flexible(lamp);
    if (prop) {
      const pod = propeller(side, porcelain, metal, black);
      flexible(pod);
      model.add(pod);
      continue;
    }
  }
  for (const fair of data.flapFairings) {
    const fairing = add(new T.SphereGeometry(1, 14, 8), porcelain, fair.x, fair.y, fair.z);
    fairing.scale.set(0.14, 0.18, fair.length);
    flexible(fairing);
  }
  for (const engine of data.engines) {
    const pod = new T.Group();
    pod.name = 'engine';
    pod.position.set(engine.x, engine.y, engine.inlet + 4.37 * engine.axial);
    pod.scale.set(engine.diameterScale, engine.diameterScale, engine.axial);
    flexible(pod);
    model.add(pod);
    function shell(section: number[][], mat: T.Material): void {
      const geometry = new T.LatheGeometry(
        section.map(([radius, z]) => new T.Vector2(radius, z)),
        engine.chevrons && mat === porcelain ? 36 : 40,
      );
      geometry.rotateX(Math.PI / 2);
      const pos = geometry.getAttribute('position');
      for (let i = 0; i < pos.count; i++) {
        // CFM56 inlet clearance and the scalloped aft lip on the Dreamliner.
        if (engine.flatten && pos.getY(i) < -1.1) pos.setY(i, -1.1 + (pos.getY(i) + 1.1) * 0.42);
        if (
          engine.chevrons &&
          mat === porcelain &&
          i % section.length === section.length - 1 &&
          Math.floor(i / section.length) % 2 === 1
        )
          pos.setZ(i, 0.07);
      }
      geometry.computeVertexNormals();
      add(geometry, mat, 0, 0, 0, pod);
    }
    shell(
      [
        [1.43, -4.26],
        [1.49, -4],
        [1.51, -3.22],
        [1.48, -2.1],
        [1.34, -0.51],
        [1.23, -0.25],
      ],
      porcelain,
    );
    shell(
      [
        [1.27, -4.02],
        [1.28, -4.26],
        [1.35, -4.37],
        [1.41, -4.35],
        [1.45, -4.22],
      ],
      metal,
    );
    shell(
      [
        [1.27, -3.36],
        [1.27, -4.04],
      ],
      black,
    );
    shell(
      [
        [1.24, -0.28],
        [1.2, -0.15],
        [0.89, -0.14],
        [0.76, 0.75],
        [0.61, 0.82],
      ],
      metal,
    );
    shell(
      [
        [0.63, 0.79],
        [0.14, 1.55],
      ],
      black,
    );
    add(new T.CylinderGeometry(1.28, 1.28, 0.04, 40), black, 0, 0, -3.33, pod).rotation.x =
      Math.PI / 2;
    pod.add(fan(engine.fan));
    const band = new T.MeshStandardMaterial({ color: '#89939a', metalness: 0.38, roughness: 0.48 });
    shell(
      [
        [1.511, -3.245],
        [1.511, -3.217],
      ],
      band,
    );
    shell(
      [
        [1.481, -2.114],
        [1.481, -2.083],
      ],
      band,
    );
    const pylon = profile(
      engine.pylonPath ?? [
        [-3.28, 1.19],
        [-2.44, 1.64],
        [1.47, 1.56],
        [1.24, 1.17],
      ],
      0.35,
      metal,
    );
    pylon.scale.y = engine.pylonScale;
    pod.add(pylon);
  }
  models.set(color, model);
  return model.clone();
}

// Keep the original UVs on the fuselage and fin when switching detail levels.
// Batch the remaining parts in model space, retaining wing paint and a separate
// undercarriage so airborne traffic doesn't appear to have permanently fixed gear.
export function parkedSilhouette(jet: T.Group): T.Group {
  jet.updateMatrixWorld(true);
  const group = new T.Group();
  const vertex = new T.Vector3(),
    normal = new T.Vector3();
  const gear = jet.getObjectByName('gear');
  function batch(undercarriage: boolean): void {
    const positions: number[] = [],
      normals: number[] = [],
      colors: number[] = [],
      triangles: number[] = [];
    jet.traverse((obj) => {
      if (
        !(obj instanceof T.Mesh) ||
        obj instanceof T.InstancedMesh ||
        obj.parent?.name === 'fan' ||
        obj.name === 'beacon' ||
        obj.name === 'taxilight'
      )
        return;
      if ((obj.parent === gear || obj.parent?.parent === gear) !== undercarriage) return;
      const mat = obj.material as T.MeshStandardMaterial;
      if (mat.map) {
        const graphic = new T.Mesh(obj.geometry, mat);
        obj.matrixWorld.decompose(graphic.position, graphic.quaternion, graphic.scale);
        graphic.castShadow = obj.castShadow;
        graphic.receiveShadow = obj.receiveShadow;
        group.add(graphic);
        return;
      }
      if (mat.transparent) return;
      const geo = obj.geometry as T.BufferGeometry;
      const pos = geo.getAttribute('position'),
        dir = geo.getAttribute('normal'),
        paint = mat.vertexColors ? geo.getAttribute('color') : undefined;
      const base = positions.length / 3;
      const normalMatrix = new T.Matrix3().getNormalMatrix(obj.matrixWorld);
      for (let j = 0; j < pos.count; j++) {
        vertex.fromBufferAttribute(pos, j).applyMatrix4(obj.matrixWorld);
        normal.fromBufferAttribute(dir, j).applyNormalMatrix(normalMatrix);
        positions.push(vertex.x, vertex.y, vertex.z);
        normals.push(normal.x, normal.y, normal.z);
        if (paint)
          colors.push(
            mat.color.r * paint.getX(j),
            mat.color.g * paint.getY(j),
            mat.color.b * paint.getZ(j),
          );
        else colors.push(mat.color.r, mat.color.g, mat.color.b);
      }
      const idx = geo.index;
      for (let i = 0; i < (idx?.count ?? pos.count); i++)
        triangles.push(base + (idx ? idx.getX(i) : i));
    });
    if (!positions.length) return;
    const geo = new T.BufferGeometry();
    geo.setAttribute('position', new T.Float32BufferAttribute(positions, 3));
    geo.setAttribute('normal', new T.Float32BufferAttribute(normals, 3));
    geo.setAttribute('color', new T.Float32BufferAttribute(colors, 3));
    geo.setIndex(triangles);
    const mesh = new T.Mesh(geo, new T.MeshLambertMaterial({ vertexColors: true }));
    mesh.name = undercarriage ? 'gear' : 'body';
    mesh.castShadow = mesh.receiveShadow = true;
    group.add(mesh);
  }
  batch(false);
  batch(true);
  return group;
}
