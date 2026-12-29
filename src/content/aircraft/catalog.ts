/** Dimensions in metres; stations for lights use the existing 38-unit model frame. */
export interface AircraftDefinition {
  name: string;
  length: number;
  span: number;
  ground: number;
  height: number;
  track: number;
  nose: number;
  main: number;
  /** Existing regional gear calculation uses a distance from the nose gear. */
  mainRelative?: boolean;
  engine: number;
  inlet: number;
  wingFlex: number;
  light: [number, number, number];
  family: 'narrow' | 'wide' | 'regional' | 'turboprop';
}

export const aircraftDefinitions = {
  A320: {
    name: 'A320-200',
    length: 37.57,
    span: 34.1,
    ground: 3.18,
    height: 11.76,
    track: 7.59,
    nose: 5.07,
    main: 17.71,
    engine: 5.72,
    inlet: 12.85,
    wingFlex: 0.72,
    light: [0.955, 0.48, 3.12],
    family: 'narrow',
  },
  B738: {
    name: 'B737-800',
    length: 39.47,
    span: 35.79,
    ground: 3.01,
    height: 12.55,
    track: 5.72,
    nose: 4.09,
    main: 19.69,
    engine: 4.83,
    inlet: 13.36,
    wingFlex: 0.82,
    light: [0.939, 0.52, 3.34],
    family: 'narrow',
  },
  B788: {
    name: 'B787-8',
    length: 56.72,
    span: 60.12,
    ground: 5.04,
    height: 16.92,
    track: 9.8,
    nose: 5.41,
    main: 28.19,
    engine: 9.73,
    inlet: 17.76,
    wingFlex: 2.88,
    light: [0.975, 1.01, 7.22],
    family: 'wide',
  },
  B77W: {
    name: 'B777-300ER',
    length: 73.86,
    span: 64.8,
    ground: 5.45,
    height: 18.52,
    track: 10.97,
    nose: 6.72,
    main: 37.95,
    engine: 10.65,
    inlet: 23.4,
    wingFlex: 2.35,
    light: [0.985, 1.05, 6.2],
    family: 'wide',
  },
  E170: {
    name: 'E170',
    length: 29.9,
    span: 26,
    ground: 2.75,
    height: 9.85,
    track: 5.44,
    nose: 4.12,
    main: 10.6,
    mainRelative: true,
    engine: 4.55,
    inlet: 9.95,
    wingFlex: 0.56,
    light: [0.935, 0.51, 2.66],
    family: 'regional',
  },
  DH8D: {
    name: 'DHC-8-Q400',
    length: 32.83,
    span: 28.42,
    ground: 2.42,
    height: 8.34,
    track: 8.8,
    nose: 1.84,
    main: 13.94,
    mainRelative: true,
    engine: 4.4,
    inlet: 9.21,
    wingFlex: 0.36,
    light: [0.994, 1.86, -2.12],
    family: 'turboprop',
  },
} satisfies Record<string, AircraftDefinition>;

export type Aircraft = keyof typeof aircraftDefinitions;
const ids = Object.keys(aircraftDefinitions) as Aircraft[];

function mapDefinitions<T>(read: (definition: AircraftDefinition) => T): Record<Aircraft, T> {
  return Object.fromEntries(ids.map((id) => [id, read(aircraftDefinitions[id])])) as Record<
    Aircraft,
    T
  >;
}

export const aircraft = mapDefinitions((definition) => definition.name);
export const lengths = mapDefinitions((definition) => definition.length);
export const spans = mapDefinitions((definition) => definition.span);

export function getAircraftDefinition(type: Aircraft): AircraftDefinition {
  return aircraftDefinitions[type];
}

export type ModelDimensions = Record<
  'length' | 'unit' | 'span' | 'ground' | 'height' | 'track' | 'nose' | 'main' | 'engine' | 'inlet',
  number
>;

export function modelDimensions(definition: AircraftDefinition): ModelDimensions {
  const unit = 38 / definition.length;
  const nose = definition.nose * unit - 19;
  return {
    length: definition.length,
    unit,
    span: definition.span * unit,
    ground: definition.ground * unit,
    height: definition.height * unit,
    track: definition.track * unit,
    nose,
    main: definition.mainRelative ? nose + definition.main * unit : definition.main * unit - 19,
    engine: definition.engine * unit,
    inlet: definition.inlet * unit - 19,
  };
}
