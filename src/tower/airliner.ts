import { fan } from './fan';
import * as T from 'three';
import { fairSections } from './windshield';
import { paintScheme, finMark, wingPaint, type Airline } from './livery';

import { airframe, surfaceLoft, regionalSurface, wingRise, lightStation } from './loft';
import { regionalSections, propeller } from './regional';
import type { Aircraft } from './operations';
import { getAircraftDefinition } from '../content/aircraft/catalog';
const models = new Map<string, T.Group>();
export function airliner(airline: Airline, type: Aircraft = 'B738', compact = false): T.Group {
  const color = airline + type + (compact ? '2k' : '4k');
  const family = getAircraftDefinition(type).family;
  const wide = family === 'wide',
    e = family === 'regional',
    prop = family === 'turboprop',
    regional = e || prop;
  const cached = models.get(color);
  if (cached) return cached.clone();
  const model = new T.Group();
  const paint = new T.MeshPhysicalMaterial({
    map: paintScheme(airline, type, compact),
    roughness: 0.31,
    clearcoat: 0.4,
    clearcoatRoughness: 0.2,
  });
  const porcelain = new T.MeshStandardMaterial({ color: '#e8ebef', roughness: 0.34 });
  const metal = new T.MeshStandardMaterial({ color: '#b2bcc6', metalness: 0.68, roughness: 0.32 });
  const black = new T.MeshStandardMaterial({ color: '#161d25', metalness: 0.18, roughness: 0.6 });
  const livery = new T.MeshStandardMaterial({
    color: airline === 'JAL' ? '#fbfcff' : '#143989',
    roughness: 0.28,
  });
  const spec = airframe(type);
  const { ground } = spec;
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
  // Each cross-section has a radius and vertical centre. Split the UVs along the crown and keel.
  // Measured longitudinal sections: station, breadth radius, centre, depth radius.
  const stations: [number, number, number, number][] = regional
    ? regionalSections(prop)
    : wide
      ? [
          [-19, 0, -0.8, 0],
          [-18.96, 0.31, -0.79, 0.24],
          [-18.8, 0.63, -0.75, 0.5],
          [-18.43, 0.99, -0.63, 0.83],
          [-17.9, 1.3, -0.46, 1.17],
          [-17.22, 1.57, -0.24, 1.53],
          [-16.57, 1.77, -0.12, 1.77],
          [-15.62, 1.89, -0.02, 1.94],
          [-13.6, 1.933, 0, 1.99],
          [7.7, 1.933, 0, 1.99],
          [9.8, 1.89, 0.05, 1.94],
          [12.6, 1.54, 0.35, 1.56],
          [15.6, 0.93, 0.73, 0.94],
          [17.9, 0.41, 0.99, 0.42],
          [18.46, 0.16, 1.08, 0.17],
        ]
      : [
          [-19, 0, -0.61, 0],
          [-18.95, 0.28, -0.6, 0.21],
          [-18.72, 0.58, -0.57, 0.46],
          [-18.29, 0.9, -0.45, 0.78],
          [-17.75, 1.17, -0.33, 1.06],
          [-17.23, 1.36, -0.22, 1.31],
          [-16.76, 1.49, -0.08, 1.56],
          [-16.06, 1.65, -0.015, 1.73],
          [-14.35, 1.77, 0, 1.85],
          [-12, 1.81, 0, 1.92],
          [5.6, 1.81, 0, 1.92],
          [8.5, 1.78, 0.1, 1.82],
          [11.5, 1.57, 0.4, 1.51],
          [14.6, 1.03, 0.8, 1.05],
          [17.61, 0.22, 1.37, 0.28],
        ];
  const contours = fairSections(stations);
  const points: number[] = [],
    uv: number[] = [],
    indices: number[] = [];
  for (const side of [-1, 1]) {
    const first = points.length / 3;
    contours.forEach(([z, r, cy, ry], i) => {
      for (let j = 0; j <= 40; j++) {
        const a = (j * Math.PI) / 40;
        points.push(side * r * Math.sin(a), cy + ry * Math.cos(a), z);
        uv.push(side === 1 ? 0.5 + (z + 19) / 76 : (z + 19) / 76, 1 - j / 40);
        if (!i || !j) continue;
        const k = first + i * 41 + j;
        if (side === 1) indices.push(k - 42, k - 1, k - 41, k - 41, k - 1, k);
        else indices.push(k - 42, k - 41, k - 1, k - 41, k, k - 1);
      }
    });
  }
  const hull = new T.BufferGeometry();
  hull.setAttribute('position', new T.Float32BufferAttribute(points, 3));
  hull.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
  hull.setIndex(indices);
  hull.computeVertexNormals();
  // Match normals across the duplicated crown and keel UV seams.
  const normals = hull.getAttribute('normal');
  const offset = contours.length * 41;
  for (let i = 0; i < contours.length; i++) {
    for (const j of [0, 40]) {
      const k = i * 41 + j;
      const s = new T.Vector3()
        .fromBufferAttribute(normals, k)
        .add(new T.Vector3().fromBufferAttribute(normals, k + offset))
        .normalize();
      normals.setXYZ(k, s.x, s.y, s.z);
      normals.setXYZ(k + offset, s.x, s.y, s.z);
    }
  }
  add(hull, paint);
  const skin = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.39, metalness: 0.19 });
  const wingSkin = skin.clone();
  wingSkin.map = wingPaint(airline, type, compact);
  add(
    regional ? regionalSurface(prop) : surfaceLoft(wide, false, airline === 'ANA'),
    wingSkin,
  ).name = 'wing';
  add(regional ? regionalSurface(prop, true) : surfaceLoft(wide, true), skin);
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
  const top = spec.height - ground;
  profile(
    prop
      ? [
          [9.68, 1.29],
          [12.65, 1.83],
          [15.23, top - 0.32],
          [18.04, top - 0.32],
          [16.39, 0.94],
        ]
      : e
        ? [
            [8.97, 1.73],
            [11.42, 2.49],
            [15.65, top - 0.19],
            [16.2, top],
            [17.87, top],
            [16.38, 1.25],
          ]
        : wide
          ? [
              [9.3, 1.76],
              [11.3, 2.48],
              [16.16, top - 0.37],
              [16.94, top],
              [18.46, top],
              [15.86, 1.16],
            ]
          : [
              [8.55, 1.75],
              [12.5, 3.46],
              [16.9, top - 0.36],
              [17.46, top],
              [18.12, top],
              [16.54, 1.56],
            ],
    0.28,
    livery,
  );
  if (airline === 'ANA') {
    const cyan = new T.MeshStandardMaterial({ color: '#009fdf', roughness: 0.35 });
    profile(
      prop
        ? [
            [17.28, top - 0.3],
            [18.05, top - 0.3],
            [16.4, 0.95],
            [12.51, 1.17],
            [15.52, 1.64],
          ]
        : wide
          ? [
              [18.46, top],
              [15.86, 1.16],
              [13, 1.68],
              [15.41, 2.18],
            ]
          : [
              [18.12, top],
              [16.54, 1.56],
              [13.49, 1.65],
              [16.09, 2.31],
            ],
      0.283,
      cyan,
    );
  }
  const decal = new T.MeshStandardMaterial({
    map: finMark(airline),
    transparent: true,
    depthWrite: false,
  });
  const jal = airline === 'JAL';
  for (const side of [-1, 1]) {
    const logo = add(
      new T.PlaneGeometry(
        jal ? (wide ? 2.64 : e ? 3.25 : 2.92) : prop ? 3.91 : wide ? 4.2 : 4.62,
        jal ? (wide ? 2.64 : e ? 3.25 : 2.92) : prop ? 1.45 : 1.31,
      ),
      decal,
      side * 0.143,
      jal ? (wide ? 4.07 : e ? 4.55 : 4.51) : prop ? 4.17 : wide ? 4.3 : 4.94,
      prop ? 14.93 : e ? 14.76 : wide ? 15.16 : 15.31,
    );
    logo.rotation.y = (side * Math.PI) / 2;
    if (!jal) logo.rotateZ(-side * (prop ? 1.047 : wide ? 0.847 : 0.937));
    logo.castShadow = false;
  }
  // Wing-to-body fairing, dorsal aerials and satellite radome.
  if (!prop)
    add(new T.SphereGeometry(1, 32, 16), porcelain, 0, -1.24, -0.36).scale.set(
      wide ? 2.42 : 2.06,
      0.87,
      wide ? 6.44 : 5.39,
    );
  const crown = prop ? 1.59 : e ? 2.02 : wide ? 1.99 : 1.92;
  if (!regional)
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
    if (wide && x !== 0) add(new T.BoxGeometry(0.19, 0.19, 1.15), metal, x, hub, z, gear);
    for (const axle of wide && x !== 0 ? [-0.54, 0.54] : [0])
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
  const [lx, ly, lz] = lightStation(type);
  function flexible(part: T.Object3D): void {
    part.userData.flex = wingRise(type, (part.position.x * 2) / spec.span);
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
    for (const t of [0.32, 0.51, 0.71]) {
      const z = wide ? 1.54 + Math.max(0, t - 0.4) * 9 : 1.5 + Math.max(0, t - 0.31) * 4.24;
      const fairing = add(
        new T.SphereGeometry(1, 14, 8),
        porcelain,
        (side * t * spec.span) / 2,
        -1.57 + t * (wide ? 2.5 : 1.74),
        z,
      );
      fairing.scale.set(0.14, 0.18, 1.53 - t * 0.64);
      flexible(fairing);
    }
    const x = side * spec.engine;
    const y = (wide ? 2.08 : e ? 1.31 : 1.43) * spec.unit - ground;
    const pod = new T.Group();
    const diameterScale = wide ? 0.856 : e ? 0.664 : 0.753;
    const axial = wide ? 0.91 : e ? 0.72 : 0.8;
    pod.position.set(x, y, spec.inlet + 4.37 * axial);
    pod.scale.set(diameterScale, diameterScale, axial);
    flexible(pod);
    model.add(pod);
    function shell(section: number[][], mat: T.Material): void {
      const geometry = new T.LatheGeometry(
        section.map(([radius, z]) => new T.Vector2(radius, z)),
        wide && mat === porcelain ? 36 : 40,
      );
      geometry.rotateX(Math.PI / 2);
      const pos = geometry.getAttribute('position');
      for (let i = 0; i < pos.count; i++) {
        // CFM56 inlet clearance and the scalloped aft lip on the Dreamliner.
        if (!wide && !e && pos.getY(i) < -1.1) pos.setY(i, -1.1 + (pos.getY(i) + 1.1) * 0.42);
        if (
          wide &&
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
    pod.add(fan(type));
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
      [
        [-3.28, 1.19],
        [-2.44, 1.64],
        [1.47, 1.56],
        [1.24, 1.17],
      ],
      0.35,
      metal,
    );
    if (e) pylon.scale.y = 1.2;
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
