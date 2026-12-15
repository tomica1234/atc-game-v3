import * as T from 'three';
export type Section = [number, number, number, number];

// Longitudinal station arcs become the two halves of the fuselage. A monotone
// cubic through each measurement rounds the radome without overshooting the
// cylindrical cabin or introducing a negative radius at the tip.
export function fairSections(samples: Section[]): Section[] {
  const points: Section[] = [];
  const slope = (a: Section, b: Section, k: number): number => (b[k]! - a[k]!) / (b[0] - a[0]);
  function tangent(i: number, k: number): number {
    if (!i) return slope(samples[0]!, samples[1]!, k);
    if (i === samples.length - 1) return slope(samples[i - 1]!, samples[i]!, k);
    const a = slope(samples[i - 1]!, samples[i]!, k),
      b = slope(samples[i]!, samples[i + 1]!, k);
    return a * b > 0 ? (2 * a * b) / (a + b) : 0;
  }
  for (let i = 1; i < samples.length; i++) {
    const a = samples[i - 1]!,
      b = samples[i]!,
      width = b[0] - a[0];
    const steps = a[0] < -12 ? 5 : a[0] > 6 ? 3 : 1;
    points.push(a);
    for (let j = 1; j < steps; j++) {
      const t = j / steps,
        f = t * t * (3 - 2 * t);
      const values = [a[0] + width * t];
      for (let k = 1; k < 4; k++) {
        const derivative = t * (1 - t) * ((1 - t) * tangent(i - 1, k) - t * tangent(i, k));
        values.push(a[k]! + (b[k]! - a[k]!) * f + width * derivative);
      }
      points.push(values as Section);
    }
  }
  points.push(samples.at(-1)!);
  return points;
}

/** Generate the same UV-mapped hull from arbitrary longitudinal cross sections. */
export function fuselageGeometry(stations: Section[], exponent = 2): T.BufferGeometry {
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
  if (!Number.isFinite(exponent) || exponent < 1.5 || exponent > 3) {
    throw new Error('Invalid cross-section exponent');
  }
  const power = 2 / exponent;
  const contours = fairSections(stations);
  const points: number[] = [],
    uv: number[] = [],
    indices: number[] = [];
  for (const side of [-1, 1]) {
    const first = points.length / 3;
    contours.forEach(([z, r, cy, ry], i) => {
      for (let j = 0; j <= 40; j++) {
        const a = (j * Math.PI) / 40;
        const sin = Math.sin(a);
        const cos = Math.cos(a);
        points.push(
          side * r * (exponent === 2 ? sin : Math.abs(sin) ** power),
          cy + ry * (exponent === 2 ? cos : Math.sign(cos) * Math.abs(cos) ** power),
          z,
        );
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
