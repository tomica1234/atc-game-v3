import type { XY } from './types';

export interface RunwayFrame {
  threshold: XY;
  end: XY;
  width: number;
}

/** Arbitrary runway headings in one airport-local metric frame (x, z). */
export function runwayPoint(frame: RunwayFrame, along: number, lateral = 0): XY {
  const dx = frame.end[0] - frame.threshold[0];
  const dz = frame.end[1] - frame.threshold[1];
  const length = Math.hypot(dx, dz);
  if (!Number.isFinite(length) || length <= 0 || !(frame.width > 0)) {
    throw new Error('Invalid runway frame');
  }
  return [
    frame.threshold[0] + (dx * along - dz * lateral) / length,
    frame.threshold[1] + (dz * along + dx * lateral) / length,
  ];
}

export function runwayYaw(frame: RunwayFrame): number {
  const [x, z] = runwayPoint(frame, 1);
  return Math.atan2(frame.threshold[0] - x, frame.threshold[1] - z);
}

export function finalPosition(
  frame: RunwayFrame,
  distance: number,
  glideDegrees = 3,
): { x: number; z: number; alt: number; yaw: number } {
  const [x, z] = runwayPoint(frame, -distance);
  return { x, z, alt: distance * Math.tan((glideDegrees * Math.PI) / 180), yaw: runwayYaw(frame) };
}
