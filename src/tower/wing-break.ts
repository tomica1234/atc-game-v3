import * as T from 'three';

/** Sample the actual intersections of the model's triangles with the break plane. */
function section(mesh: T.Mesh, x: number, bounds: T.Box3): void {
  const { index, attributes } = mesh.geometry;
  const position = attributes.position;
  if (!position) return;
  const count = index?.count ?? position.count;
  const vertices = [new T.Vector3(), new T.Vector3(), new T.Vector3()];
  const intersection = new T.Vector3();
  for (let i = 0; i + 2 < count; i += 3) {
    vertices.forEach((vertex, corner) => {
      vertex
        .fromBufferAttribute(position, index ? index.getX(i + corner) : i + corner)
        .applyMatrix4(mesh.matrixWorld);
    });
    for (let edge = 0; edge < 3; edge++) {
      const from = vertices[edge]!;
      const to = vertices[(edge + 1) % 3]!;
      if (from.x < x === to.x < x) continue;
      bounds.expandByPoint(intersection.lerpVectors(from, to, (x - from.x) / (to.x - from.x)));
    }
  }
}

function rigidMesh(object: T.Object3D): object is T.Mesh {
  return object instanceof T.Mesh && object.geometry instanceof T.BufferGeometry;
}

function tornFace(center: T.Vector3, size: T.Vector3): T.Mesh {
  const geometry = new T.BufferGeometry();
  const outline = [
    [0.45, -0.5],
    [0.46, -0.2],
    [0.23, 0.07],
    [0.16, 0.28],
    [-0.02, 0.5],
    [-0.21, 0.31],
    [-0.27, 0.05],
    [-0.43, -0.22],
    [-0.34, -0.45],
  ];
  const vertices = outline.flatMap(([y, z]) => [0, y! * size.y, z! * size.z]);
  const triangles = outline.flatMap((_, i) => [outline.length, i, (i + 1) % outline.length]);
  geometry.setAttribute('position', new T.Float32BufferAttribute([...vertices, 0, 0, 0], 3));
  geometry.setIndex(triangles);
  geometry.computeVertexNormals();
  const face = new T.Mesh(
    geometry,
    new T.MeshStandardMaterial({ color: '#3a3d3e', roughness: 0.84, side: T.DoubleSide }),
  );
  face.position.copy(center);
  return face;
}

export function breakWing(
  aircraft: T.Group,
  side: 1 | -1,
  cutFraction: number,
): { tip: T.Vector3; update: (age: number) => void; dispose: () => void } {
  aircraft.updateMatrixWorld(true);
  const tip = new T.Vector3();
  const local = new T.Vector3();
  const parts: { mesh: T.Mesh; reaches: number }[] = [];
  aircraft.traverse((mesh) => {
    if (!rigidMesh(mesh)) return;
    const position = mesh.geometry.getAttribute('position');
    if (!position) return;
    let reaches = 0;
    for (let i = 0; i < position.count; i++) {
      local.fromBufferAttribute(position, i).applyMatrix4(mesh.matrixWorld);
      reaches = Math.max(reaches, local.x * side);
      if (local.x * side > tip.x * side) tip.copy(local);
    }
    parts.push({ mesh, reaches });
  });

  const cut = tip.x * cutFraction;
  const bodyCut = new T.Plane();
  const pieceCut = new T.Plane();
  const wing = new T.Group();
  const piece = new T.Group();
  const bounds = new T.Box3();
  wing.visible = false;
  const materials: T.Material[] = [];
  for (const { mesh, reaches } of parts) {
    if (reaches <= Math.abs(cut)) continue;
    section(mesh, cut, bounds);
    const clipped = (material: T.Material, plane: T.Plane): T.Material => {
      const copy = material.clone();
      copy.clippingPlanes = [plane];
      copy.clipShadows = true;
      materials.push(copy);
      return copy;
    };
    const material: T.Material | T.Material[] = mesh.material;
    const trim = (plane: T.Plane): T.Material | T.Material[] =>
      Array.isArray(material)
        ? material.map((item) => clipped(item, plane))
        : clipped(material, plane);
    const outer = new T.Mesh(mesh.geometry, trim(pieceCut));
    outer.castShadow = mesh.castShadow;
    outer.receiveShadow = mesh.receiveShadow;
    outer.matrix.copy(mesh.matrixWorld);
    outer.matrixAutoUpdate = false;
    piece.add(outer);
    mesh.material = trim(bodyCut);
  }
  wing.add(piece);
  aircraft.add(wing);
  const pivot = bounds.getCenter(new T.Vector3());
  piece.position.copy(pivot).negate();
  const size = bounds.getSize(new T.Vector3());
  const face = tornFace(pivot, size);
  const matchingFace = face.clone();
  face.position.x -= side * 0.018;
  matchingFace.position.x += side * 0.018;
  aircraft.add(face);
  piece.add(matchingFace);
  const normal = new T.Vector3(side, 0, 0);
  const bodyNormal = normal.clone().negate();
  return {
    tip,
    dispose() {
      materials.forEach((material) => material.dispose());
      face.geometry.dispose();
      (face.material as T.Material).dispose();
    },
    update(age) {
      const broken = age >= 0;
      wing.visible = face.visible = broken;
      aircraft.updateMatrixWorld(true);
      bodyCut.set(bodyNormal, broken ? Math.abs(cut) : 10000).applyMatrix4(aircraft.matrixWorld);
      if (!broken) return;
      const free = Math.max(0, age - 0.18);
      const bend = Math.min(age / 0.18, 1);
      wing.position.set(
        pivot.x + side * (0.28 * bend + 5.2 * free),
        pivot.y - 0.3 * bend - 6.4 * free ** 2,
        pivot.z + 1.4 * free,
      );
      wing.rotation.set(-0.23 * free, side * 1.5 * free, -side * (0.29 * bend + 2.3 * free));
      wing.updateMatrixWorld(true);
      pieceCut.set(normal, -Math.abs(cut)).applyMatrix4(piece.matrixWorld);
    },
  };
}
