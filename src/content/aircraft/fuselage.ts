import * as T from 'three';
import { fairSections } from '../../tower/windshield';
type Section = [number, number, number, number];

/** Generate the same UV-mapped hull from arbitrary longitudinal cross sections. */
export function fuselageGeometry(stations: Section[]): T.BufferGeometry {
  if (stations.length < 2) throw new Error('At least two fuselage stations required');
  for (let i = 0; i < stations.length; i++) {
    const section = stations[i]!;
    if (
      !section.every(Number.isFinite) ||
      section[1] < 0 ||
      section[3] < 0 ||
      (i > 0 && section[0] <= stations[i - 1]![0])
    ) {
      throw new Error('Invalid fuselage station at ' + i);
    }
  }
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
  return hull;
}
