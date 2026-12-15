import type * as T from 'three';
import { airfoil, type Station } from '../content/aircraft/wing';
import type { Aircraft } from './operations';
import {
  getAircraftDefinition,
  modelDimensions,
  type ModelDimensions,
} from '../content/aircraft/catalog';

// Preserve the legacy model's 38-unit nose-to-tail frame.
export function dimensions(wide: boolean): ModelDimensions {
  return airframe(wide ? 'B788' : 'B738');
}

export function airframe(type: Aircraft): ModelDimensions {
  return modelDimensions(getAircraftDefinition(type));
}

export function wingRise(type: Aircraft, fraction: number): number {
  const definition = getAircraftDefinition(type);
  const f = Math.min(1, Math.max(0, (Math.abs(fraction) - 0.14) / 0.86));
  return ((definition.wingFlex * 38) / definition.length) * f * f * (1.38 - 0.38 * f);
}

export function lightStation(type: Aircraft): [number, number, number] {
  const [fraction, y, z] = getAircraftDefinition(type).light;
  return [(airframe(type).span / 2) * fraction, y, z];
}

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
  return airfoil(half, sections, start, !wide && !tail, blueTip, tail, (t) =>
    wingRise(wide ? 'B788' : 'B738', t),
  );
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
  return airfoil(half, sections, start, !prop && !tail, false, tail, (t) =>
    wingRise(prop ? 'DH8D' : 'E170', t),
  );
}
