import type * as T from 'three';
import { airfoil } from '../content/aircraft/wing';
import type { Aircraft } from './operations';
import { modelProfile } from '../content/aircraft/model-registry';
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

function surface(type: Aircraft, tail: boolean, blueTip: boolean): T.BufferGeometry {
  const data = modelProfile(type);
  const part = tail ? data.tail : data.wing;
  return airfoil(part.half, part.sections, part.start, part.winglets, blueTip, tail, (t) =>
    wingRise(type, t),
  );
}

export function surfaceLoft(wide: boolean, tail = false, blueTip = false): T.BufferGeometry {
  return surface(wide ? 'B788' : 'B738', tail, blueTip);
}

export function regionalSurface(prop: boolean, tail = false): T.BufferGeometry {
  return surface(prop ? 'DH8D' : 'E170', tail, false);
}
