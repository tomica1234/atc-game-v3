import * as T from 'three';

// Semi-span fraction, leading and trailing edges, rise and airfoil half-depth.
export type Station = [number, number, number, number, number];

export function airfoil(
  half: number,
  sections: Station[],
  start: number,
  winglets: boolean,
  blueTip: boolean,
  tail: boolean,
  flexAt: (fraction: number) => number,
): T.BufferGeometry {
  if (!(half > 0) || sections.length < 2 || !Number.isFinite(start)) {
    throw new Error('Invalid wing geometry');
  }
  for (let i = 0; i < sections.length; i++) {
    const section = sections[i]!;
    if (
      !section.every(Number.isFinite) ||
      section[2] < section[1] ||
      section[4] < 0 ||
      (i > 0 && section[0] <= sections[i - 1]![0])
    ) {
      throw new Error('Invalid wing section ' + i);
    }
  }
  const v: number[] = [],
    faces: number[] = [],
    colors: number[] = [],
    uv: number[] = [],
    flap: number[] = [],
    spoiler: number[] = [],
    flex: number[] = [];
  const chords = [
    0, 0.009, 0.027, 0.062, 0.065, 0.073, 0.15, 0.31, 0.51, 0.56, 0.565, 0.64, 0.72, 0.727, 0.728,
    0.74, 0.9, 0.987, 1,
  ];
  const stride = 2 * chords.length - 2;
  // Interpolate between sparse stations to keep flex and deployed surfaces smooth.
  const ribs = sections.flatMap((a, i) => {
    if (!i || tail) return [a];
    const b = sections[i - 1]!;
    const steps = Math.ceil((a[0] - b[0]) / 0.078);
    return Array.from({ length: steps }, (_, n) =>
      n === steps - 1 ? a : (b.map((v, j) => v + ((a[j]! - v) * (n + 1)) / steps) as Station),
    );
  });
  const path = ribs
    .slice(1)
    .reverse()
    .map(([a, b, c, d, e]) => [-a, b, c, d, e] as Station)
    .concat(ribs);
  for (let i = 0; i < path.length; i++) {
    const [t, front, rear, rise, depth] = path[i]!;
    // Orient the airfoil thickness perpendicular to the local span, also at the upright tip.
    const prev = path[Math.max(0, i - 1)]!,
      next = path[Math.min(path.length - 1, i + 1)]!;
    const angle = !winglets ? 0 : Math.atan2(next[3] - prev[3], half * (next[0] - prev[0]));
    const tip = winglets && Math.abs(t) >= 0.944;
    for (let j = 0; j < stride; j++) {
      const q = chords[j < chords.length ? j : stride - j]!;
      const camber =
        Math.sqrt(q) * (1 - q) * (2.9 - 1.15 * q) * depth * (j < chords.length ? 1 : -0.72);
      // Same paint on the upper right and lower left. The chordwise
      // coordinate still points aft on both sides. Keep the extreme leading
      // and trailing edges unprinted, where the two surfaces share vertices.
      uv.push(0.5 + 0.5 * (j < chords.length ? t : -t), 1 - q);
      const x = half * t;
      v.push(
        x - camber * Math.sin(angle),
        start + rise + camber * Math.cos(angle),
        front + q * (rear - front),
      );
      const inner = Math.abs(t) > 0.105 && Math.abs(t) < 0.865 && !tail;
      const chord = rear - front;
      const hinge = inner ? Math.max(0, q - 0.727) * chord : 0;
      flex.push(0, flexAt(t), 0);
      flap.push(0, -hinge * 0.6, hinge * 0.21);
      // Top skin spoiler panels lift during roll-out, leaving the lower skin intact.
      const raise = inner && j < chords.length && q > 0.565 && q <= 0.727 ? (q - 0.565) * chord : 0;
      spoiler.push(0, raise * 0.94, -raise * 0.35);
      const shade =
        q === 0.565 || q === 0.727 || q === 0.065 ? 0.2 : q < 0.065 ? 0.69 : q > 0.72 ? 0.61 : 0.74;
      if (tip && q > 0.065) {
        if (blueTip) colors.push(0.008, 0.039, 0.32);
        else colors.push(0.9, 0.924, 0.95);
      } else colors.push(shade, shade + 0.015, shade + 0.03);
      if (i) {
        const a = i * stride + j,
          b = i * stride + ((j + 1) % stride);
        faces.push(a - stride, b - stride, a, a, b - stride, b);
      }
    }
  }
  const geo = new T.BufferGeometry();
  geo.setAttribute('position', new T.Float32BufferAttribute(v, 3));
  geo.setAttribute('color', new T.Float32BufferAttribute(colors, 3));
  geo.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
  geo.setIndex(faces);
  geo.computeVertexNormals();
  if (!tail) {
    geo.morphTargetsRelative = true;
    geo.morphAttributes.position = [
      new T.Float32BufferAttribute(flap, 3),
      new T.Float32BufferAttribute(spoiler, 3),
      new T.Float32BufferAttribute(flex, 3),
    ];
    // Rebuild normals at full travel for each independent relative morph.
    const original = geo.getAttribute('normal');
    geo.morphAttributes.normal = geo.morphAttributes.position.map((delta) => {
      const moved = new T.BufferGeometry();
      const displaced = v.map((f, i) => f + delta.array[i]!);
      moved.setIndex(faces);
      moved.setAttribute('position', new T.Float32BufferAttribute(displaced, 3));
      moved.computeVertexNormals();
      const normal = moved.getAttribute('normal') as T.BufferAttribute;
      for (let i = 0; i < normal.array.length; i++)
        normal.array[i] = normal.array[i]! - original.array[i]!;
      return normal;
    });
  }
  return geo;
}
