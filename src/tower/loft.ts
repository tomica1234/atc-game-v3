import * as T from 'three';
import type { Aircraft } from './operations';
import { lengths, spans } from './itami';

// Boeing D6-58325-7 §2.2.6 and D6-58333 §2.2.1. Dimensions in metres.
// The renderer uses 38 local units nose to tail, with the centre at z=0.
type Dimensions = Record<
  'length' | 'unit' | 'span' | 'ground' | 'height' | 'track' | 'nose' | 'main' | 'engine' | 'inlet',
  number
>;
export function dimensions(wide: boolean): Dimensions {
  const length = wide ? 56.72 : 39.47;
  const unit = 38 / length;
  return {
    length,
    unit,
    span: (wide ? 60.12 : 35.79) * unit,
    ground: (wide ? 5.04 : 3.01) * unit,
    height: (wide ? 16.92 : 12.55) * unit,
    track: (wide ? 9.8 : 5.72) * unit,
    nose: (wide ? 5.41 : 4.09) * unit - 19,
    main: (wide ? 28.19 : 19.69) * unit - 19,
    engine: (wide ? 9.73 : 4.83) * unit,
    inlet: (wide ? 17.76 : 13.36) * unit - 19,
  };
}

// The regional aircraft keep their own gear, centreline, engines and planforms.
export function airframe(type: Aircraft): Dimensions {
  if (type === 'B738' || type === 'B788') return dimensions(type === 'B788');
  const prop = type === 'DH8D',
    length = lengths[type],
    unit = 38 / length;
  const nose = (prop ? 1.84 : 4.12) * unit - 19;
  return {
    length,
    unit,
    span: spans[type] * unit,
    ground: (prop ? 2.42 : 2.75) * unit,
    height: (prop ? 8.34 : 9.85) * unit,
    track: (prop ? 8.8 : 5.44) * unit,
    nose,
    main: nose + (prop ? 13.94 : 10.6) * unit,
    engine: (prop ? 4.4 : 4.55) * unit,
    inlet: (prop ? 9.21 : 9.95) * unit - 19,
  };
}

// Approximate elastic deflection in local units, anchored through the carry-through box.
export function wingRise(type: Aircraft, fraction: number): number {
  const metres = { B738: 0.82, B788: 2.88, DH8D: 0.36, E170: 0.56 }[type];
  const f = Math.min(1, Math.max(0, (Math.abs(fraction) - 0.14) / 0.86));
  return ((metres * 38) / lengths[type]) * f * f * (1.38 - 0.38 * f);
}
export function lightStation(type: Aircraft): [number, number, number] {
  const half = airframe(type).span / 2;
  switch (type) {
    case 'B788':
      return [half * 0.975, 1.01, 7.22];
    case 'B738':
      return [half * 0.939, 0.52, 3.34];
    case 'E170':
      return [half * 0.935, 0.51, 2.66];
    case 'DH8D':
      return [half * 0.994, 1.86, -2.12];
  }
}

// Semi-span fraction, leading and trailing edges, vertical rise, airfoil half-depth.
type Station = [number, number, number, number, number];
export function surfaceLoft(wide: boolean, tail = false, blueTip = false): T.BufferGeometry {
  const { span, unit } = dimensions(wide);
  const half = tail ? ((wide ? 19.81 : 14.35) * unit) / 2 : span / 2;
  const sections: Station[] = tail
    ? [
        [0, wide ? 9.6 : 12.1, wide ? 16.6 : 16.9, 0, 0.24],
        [0.88, wide ? 16.1 : 16.7, 18.6, 0.78, 0.095],
        [0.96, 17.15, 18.9, 0.85, 0.075],
        [1, 17.95, 19, 0.88, 0.02],
      ]
    : wide
      ? [
          [0, -8.6, 1.61, 0, 0.86],
          [0.1, -6.55, 1.58, 0.08, 0.72],
          [0.32, -3.16, 1.64, 0.67, 0.49],
          [0.43, -1.45, 1.92, 0.91, 0.36],
          [0.62, 1.37, 3.65, 1.28, 0.24],
          [0.84, 4.58, 6.2, 1.77, 0.15],
          [0.93, 6.04, 7.27, 2.03, 0.095],
          [0.975, 7.06, 7.76, 2.23, 0.055],
          [1, 7.86, 8, 2.37, 0.015],
        ]
      : [
          [0, -5.6, 1.68, 0, 0.6],
          [0.105, -4.6, 1.64, 0.12, 0.48],
          [0.31, -2.04, 1.64, 0.48, 0.36],
          // The blended tip retains its chord through the curved transition.
          [0.865, 2.59, 4.15, 1.43, 0.13],
          [0.91, 2.94, 4.32, 1.51, 0.115],
          [0.928, 3.115, 4.41, 1.57, 0.106],
          [0.94, 3.26, 4.495, 1.68, 0.1],
          [0.949, 3.38, 4.565, 1.84, 0.094],
          [0.956, 3.51, 4.64, 2.045, 0.089],
          [0.965, 3.73, 4.8, 2.44, 0.079],
          [0.98, 4.22, 5.23, 3.24, 0.063],
          [0.996, 4.91, 5.76, 4.14, 0.042],
          [1, 5.06, 5.835, 4.25, 0],
        ];
  const start = tail ? (wide ? 1.05 : 1.36) : wide ? -1.26 : -1.19;
  return airfoil(half, sections, start, !wide && !tail, blueTip, tail, wide ? 'B788' : 'B738');
}

export function regionalSurface(prop: boolean, tail = false): T.BufferGeometry {
  const spec = airframe(prop ? 'DH8D' : 'E170');
  const half = tail ? ((prop ? 9.27 : 10) * spec.unit) / 2 : spec.span / 2;
  const sections: Station[] = tail
    ? prop
      ? [
          [0, 14.4, 18.37, 0, 0.21],
          [0.86, 15.84, 18.96, 0, 0.11],
          [0.97, 16.19, 19, 0, 0.066],
          [1, 16.41, 18.97, 0.01, 0.027],
        ]
      : [
          [0, 11.6, 16.68, 0, 0.19],
          [0.82, 15.48, 18.43, 0.73, 0.097],
          [0.975, 16.36, 18.98, 0.86, 0.071],
          [1, 16.7, 19, 0.89, 0.018],
        ]
    : prop
      ? [
          [0, -4.66, 0.48, 0, 0.57],
          [0.22, -4.5, 0.35, 0, 0.38],
          [0.31, -4.41, 0.28, 0.04, 0.29],
          [0.43, -4.23, 0.21, 0.13, 0.26],
          [0.64, -3.63, 0.14, 0.26, 0.2],
          [0.865, -2.92, 0.02, 0.43, 0.097],
          [0.98, -2.56, -0.1, 0.55, 0.076],
          [1, -2.41, -0.29, 0.58, 0.021],
        ]
      : [
          [0, -5.26, 2.8, 0, 0.68],
          [0.11, -4.41, 2.6, 0.12, 0.56],
          [0.32, -2.83, 2.31, 0.46, 0.39],
          [0.44, -1.95, 2.14, 0.69, 0.31],
          [0.79, 1.27, 3.47, 1.38, 0.16],
          [0.92, 2.39, 4.09, 1.61, 0.125],
          [0.934, 2.53, 4.16, 1.69, 0.11],
          [0.945, 2.64, 4.23, 1.86, 0.095],
          [0.993, 3.97, 4.89, 3.72, 0.036],
          [1, 4.17, 4.97, 3.83, 0],
        ];
  const start = tail ? (prop ? spec.height - spec.ground - 0.24 : 1.04) : prop ? 1.25 : -1.22;
  return airfoil(half, sections, start, !prop && !tail, false, tail, prop ? 'DH8D' : 'E170');
}

function airfoil(
  half: number,
  sections: Station[],
  start: number,
  winglets: boolean,
  blueTip: boolean,
  tail: boolean,
  type: Aircraft,
): T.BufferGeometry {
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
      flex.push(0, wingRise(type, t), 0);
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
