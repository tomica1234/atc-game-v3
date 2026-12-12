import * as T from 'three';
import { paintScheme } from './livery';

// Vary chord, thickness and dihedral continuously across the two wings.
function wingSkin(): T.BufferGeometry {
  const geometry = new T.BufferGeometry();
  const v: number[] = [],
    faces: number[] = [],
    colors: number[] = [];
  const segments = 40;
  for (let i = -36; i <= 36; i++) {
    const x = i / 2,
      span = Math.abs(x) / 18;
    const front = -4.5 + span * 7.8;
    const rear = 5.4 - 0.8 * span;
    for (let j = 0; j < segments; j++) {
      const theta = (j / segments) * Math.PI * 2;
      const chord = (1 - Math.cos(theta)) * 0.5;
      const y =
        -0.68 + Math.pow(span, 1.7) * 1.84 + Math.sin(theta) * (0.64 - 0.53 * span) * (1.3 - chord);
      v.push(x, y, front + (rear - front) * chord);
      const shade = chord < 0.055 ? 0.78 : chord > 0.72 ? 0.69 : 0.58;
      colors.push(shade, shade + 0.025, shade + 0.04);
      if (i === -36) continue;
      const a = (i + 36) * segments + j,
        b = (i + 36) * segments + ((j + 1) % segments);
      faces.push(a - segments, b - segments, a, a, b - segments, b);
    }
  }
  geometry.setAttribute('position', new T.Float32BufferAttribute(v, 3));
  geometry.setAttribute('color', new T.Float32BufferAttribute(colors, 3));
  geometry.setIndex(faces);
  geometry.computeVertexNormals();
  return geometry;
}
const models = new Map<string, T.Group>();
export function airliner(color: string): T.Group {
  const cached = models.get(color);
  if (cached) return cached.clone();
  const model = new T.Group();
  const paint = new T.MeshPhysicalMaterial({
    map: paintScheme(color),
    roughness: 0.31,
    clearcoat: 0.4,
    clearcoatRoughness: 0.2,
  });
  const porcelain = new T.MeshStandardMaterial({ color: '#e8ebef', roughness: 0.34 });
  const metal = new T.MeshStandardMaterial({ color: '#b2bcc6', metalness: 0.68, roughness: 0.32 });
  const black = new T.MeshStandardMaterial({ color: '#161d25', metalness: 0.18, roughness: 0.6 });
  const livery = new T.MeshStandardMaterial({ color, roughness: 0.28 });
  const glass = new T.MeshPhysicalMaterial({
    color: '#14222f',
    roughness: 0.12,
    metalness: 0.47,
    clearcoat: 0.85,
  });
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
  const stations = [
    [-19, 0, -0.64],
    [-18.93, 0.34, -0.63],
    [-18.64, 0.79, -0.57],
    [-18.1, 1.15, -0.52],
    [-17.35, 1.48, -0.38],
    [-16.45, 1.76, -0.18],
    [-15.45, 2.01, -0.035],
    [-14.3, 2.1, 0],
    [-12, 2.12, 0],
    [9, 2.12, 0],
    [11, 2.08, 0.04],
    [13, 1.9, 0.18],
    [15, 1.49, 0.49],
    [17, 0.94, 0.84],
    [18.8, 0.41, 1.16],
    [19, 0.22, 1.19],
  ] as const;
  const points: number[] = [],
    uv: number[] = [],
    indices: number[] = [];
  for (const side of [-1, 1]) {
    const first = points.length / 3;
    stations.forEach(([z, r, cy], i) => {
      for (let j = 0; j <= 40; j++) {
        const a = (j * Math.PI) / 40;
        points.push(side * r * Math.sin(a), cy + r * Math.cos(a), z);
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
  add(hull, paint);
  const wing = wingSkin();
  add(wing, new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.39, metalness: 0.19 }));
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
  profile(
    [
      [8.7, 1.7],
      [11.4, 2.55],
      [15.85, 8.14],
      [17.63, 8.14],
      [16.91, 1.12],
    ],
    0.39,
    livery,
  );
  profile(
    [
      [12.32, 3.98],
      [13.4, 5.34],
      [17.35, 6.37],
      [17.38, 6.03],
    ],
    0.41,
    porcelain,
  );
  profile(
    [
      [11.48, 2.92],
      [12, 3.58],
      [17.29, 5.61],
      [17.31, 5.43],
    ],
    0.415,
    metal,
  );
  const tail = new T.Shape();
  tail.moveTo(0, 10.7);
  tail.lineTo(6.8, 15.2);
  tail.lineTo(6.8, 16.42);
  tail.lineTo(0, 15.6);
  tail.lineTo(-6.8, 16.42);
  tail.lineTo(-6.8, 15.2);
  tail.closePath();
  add(new T.ExtrudeGeometry(tail, { depth: 0.23, bevelEnabled: false }), metal, 0, 1.1).rotation.x =
    Math.PI / 2;
  const gear = new T.Group();
  gear.name = 'gear';
  model.add(gear);
  for (const x of [-3.1, 0, 3.1]) {
    const z = x === 0 ? -12.1 : 2.15,
      r = x === 0 ? 0.41 : 0.61;
    add(new T.CylinderGeometry(0.105, 0.13, 2.77, 12), metal, x, -2.39, z, gear);
    add(
      new T.CylinderGeometry(0.09, 0.07, 2.55, 8),
      porcelain,
      x * 0.85,
      -2.42,
      z + 0.13,
      gear,
    ).rotation.z = x * 0.13;
    for (const side of [-1, 1]) {
      const cx = x + side * (x === 0 ? 0.23 : 0.41);
      add(
        new T.TorusGeometry(0.72 * r, 0.28 * r, 10, 24),
        black,
        cx,
        r - 4.32,
        z,
        gear,
      ).rotation.y = Math.PI / 2;
      add(
        new T.CylinderGeometry(0.49 * r, 0.49 * r, 0.54 * r, 16),
        metal,
        cx,
        r - 4.32,
        z,
        gear,
      ).rotation.z = Math.PI / 2;
    }
  }
  for (const side of [-1, 1]) {
    // Segmented flight deck glazing follows the rake of the nose.
    const panes = [
      [-17.63, 0.045, 1.01, 1.56],
      [-17.11, 1.06, 0.81, 1.32],
      [-16.19, 1.72, 0.61, 1.08],
      [-15.3, 1.98, 0.47, 1.01],
    ] as const;
    for (let i = 1; i < panes.length; i++) {
      const [z, x, y, h] = panes[i - 1]!,
        [z2, x2, y2, h2] = panes[i]!;
      const panel = new T.BufferGeometry();
      panel.setAttribute(
        'position',
        new T.Float32BufferAttribute(
          [
            side * x,
            y,
            z,
            side * x2,
            y2,
            z2 - 0.055,
            side * x,
            h,
            z + 0.5,
            side * x2,
            h2,
            z2 + 0.44,
          ],
          3,
        ),
      );
      panel.setIndex([0, 1, 2, 2, 1, 3]);
      panel.computeVertexNormals();
      glass.side = T.DoubleSide;
      add(panel, glass);
    }
    const tip = profile(
      [
        [3.34, 1],
        [4.48, 3.3],
        [5.03, 3.31],
        [4.65, 1],
      ],
      0.13,
      livery,
    );
    tip.position.x = side * 18 + 0.065;
    tip.rotateY(side * 0.26);
    tip.position.x -= side * 0.3;
    const lamp = add(
      new T.SphereGeometry(0.094, 8, 5),
      new T.MeshBasicMaterial({ color: side === 1 ? '#4bef85' : '#ff2929' }),
      side * 18,
      1.13,
      3.46,
    );
    lamp.castShadow = false;
    for (let j = 0; j < 3; j++) {
      const x = 5 + j * 3.8;
      add(
        new T.SphereGeometry(1, 12, 8),
        metal,
        x * side,
        -1.06 + 1.93 * (x / 18) ** 1.7,
        4.48 - j * 0.11,
      ).scale.set(0.2, 0.24, 1.68 - j * 0.2);
    }
    const x = side * 5.86,
      y = -1.98;
    function shell(section: number[][], mat: T.Material): void {
      const geometry = new T.LatheGeometry(
        section.map(([radius, z]) => new T.Vector2(radius, z)),
        40,
      );
      geometry.rotateX(Math.PI / 2);
      add(geometry, mat, x, y);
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
      livery,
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
    add(new T.CylinderGeometry(1.28, 1.28, 0.04, 40), black, x, y, -3.33).rotation.x = Math.PI / 2;
    add(new T.ConeGeometry(0.35, 0.55, 24), metal, x, y, -3.69).rotation.x = -Math.PI / 2;
    const blades = new T.InstancedMesh(new T.BoxGeometry(0.08, 1, 0.09), metal, 26);
    for (let j = 0; j < 26; j++) {
      const a = (j * Math.PI) / 13;
      blades.setMatrixAt(
        j,
        new T.Matrix4()
          .makeRotationZ(a + 0.23)
          .setPosition(x - 0.78 * Math.sin(a), y + 0.78 * Math.cos(a), -3.44),
      );
    }
    model.add(blades);
    add(new T.SphereGeometry(1, 16, 8), metal, x, -0.8, -1.06).scale.set(0.24, 0.68, 2.14);
  }
  models.set(color, model);
  return model.clone();
}
// Distant stationary aircraft share a single vertex-coloured mesh per livery.
export function parkedSilhouette(jet: T.Group): T.Mesh {
  jet.updateMatrixWorld(true);
  const positions: number[] = [],
    normals: number[] = [],
    colors: number[] = [];
  const vertex = new T.Vector3(),
    normal = new T.Vector3();
  jet.traverse((obj) => {
    if (!(obj instanceof T.Mesh) || obj instanceof T.InstancedMesh) return;
    const mat = obj.material as T.MeshStandardMaterial;
    if (mat.transparent) return;
    const geo = obj.geometry as T.BufferGeometry;
    const pos = geo.getAttribute('position'),
      dir = geo.getAttribute('normal');
    const index = geo.index;
    for (let i = 0; i < (index?.count ?? pos.count); i++) {
      const j = index ? index.getX(i) : i;
      vertex.fromBufferAttribute(pos, j).applyMatrix4(obj.matrixWorld);
      normal.fromBufferAttribute(dir, j).transformDirection(obj.matrixWorld);
      positions.push(vertex.x, vertex.y, vertex.z);
      normals.push(normal.x, normal.y, normal.z);
      colors.push(mat.color.r, mat.color.g, mat.color.b);
    }
  });
  const geo = new T.BufferGeometry();
  geo.setAttribute('position', new T.Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new T.Float32BufferAttribute(normals, 3));
  geo.setAttribute('color', new T.Float32BufferAttribute(colors, 3));
  const mesh = new T.Mesh(geo, new T.MeshLambertMaterial({ vertexColors: true }));
  mesh.castShadow = mesh.receiveShadow = true;
  return mesh;
}
