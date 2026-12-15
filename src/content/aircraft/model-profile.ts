import type { Section } from './fuselage';
import type { Station } from './wing';
import type { Aircraft } from './catalog';

export type Point = [number, number];
export type Point3 = [number, number, number];
export interface Surface {
  half: number;
  sections: Station[];
  start: number;
  winglets: boolean;
}
export interface GearDefinition {
  name: string;
  x: number;
  z: number;
  pivotY: number;
  radius: number;
  axles: number[];
  offset: number;
  braceX: number;
  braceTilt: number;
  foldAxis: 'x' | 'z';
  foldSign: number;
}
export interface EngineDefinition {
  x: number;
  y: number;
  inlet: number;
  diameterScale: number;
  axial: number;
  chevrons: boolean;
  flatten: boolean;
  pylonScale: number;
  pylonPath?: Point[];
  fan: 'B738' | 'B788' | 'E170' | 'A388';
}
export interface WindowRow {
  first: number;
  last: number;
  pitch: number;
  y: number;
  width: number;
  height: number;
  doors: number[];
  doorGap: number;
}
export interface ModelProfile {
  id: string;
  name: string;
  length: number;
  span: number;
  height: number;
  ground: number;
  wingFlex: number;
  stations: Section[];
  crossSectionExponent?: number;
  wing: Surface;
  tail: Surface;
  fin: Point[];
  finAccent: Point[];
  finThickness: number;
  crown: number;
  light: Point3;
  beaconZ: number;
  radome: boolean;
  fairing: Point3 | null;
  gears: GearDefinition[];
  engines: EngineDefinition[];
  propeller: boolean;
  flapFairings: { x: number; y: number; z: number; length: number }[];
  panes: Point[][];
  windowRows: WindowRow[];
  artwork?: Aircraft;
  blueWingTip?: boolean;
  finMark?: {
    jal: [number, number, number, number, number];
    ana: [number, number, number, number, number];
  };
  tipFence?: { path: Point[]; thickness: number; x: number; y: number };
}
