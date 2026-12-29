import { onAirportChange, kix, fuk, kixRunways } from '../content/airports/kansai';
import { fukRunways } from '../content/airports/fukuoka';
import { physicalStrip, type Plane } from './operations';
import {
  approachSpeed,
  circuitDuration,
  normalSpeed,
  finalSeconds,
  miles,
  orbitSeconds,
} from './engine';
export {
  normalSpeed,
  finalSeconds,
  returnSeconds,
  circuitSeconds,
  orbitSeconds,
  miles,
} from './engine';
import { runways as itmRunways } from '../content/airports/rjoo';
export let runways = kix ? kixRunways : fuk ? fukRunways : itmRunways;
onAirportChange(() => {
  runways = kix ? kixRunways : fuk ? fukRunways : itmRunways;
});

export const mix = (a: number, b: number, t: number): number => a + (b - a) * t;
export const clamp = (t: number): number => Math.min(1, Math.max(0, t));
export function smooth(t: number): number {
  const f = clamp(t);
  return f * f * (3 - 2 * f);
}
export interface Pose {
  x: number;
  z: number;
  alt: number;
  yaw: number;
  pitch: number;
  bank: number;
  speed: number;
  gear: number;
  flaps: number;
  spoilers: number;
}
export const level = (x: number, z: number, yaw: number): Pose => ({
  x,
  z,
  yaw,
  alt: 0,
  pitch: 0,
  bank: 0,
  speed: 0,
  gear: 1,
  flaps: 0,
  spoilers: 0,
});

const slope = Math.tan(Math.PI / 60);
const finalDistance = finalSeconds * normalSpeed;

export function approach(p: Plane, t: number): Pose {
  const target = runways[p.strip],
    previous = runways[physicalStrip(p.strip) === '32L' ? '32R' : '32L'],
    direction = target.direction;
  // Quintic side-step with zero lateral velocity and bank at both ends.
  const duration = kix ? 125 : 52,
    u = clamp((t - p.shiftedAt) / duration);
  const blend = u ** 3 * (10 - 15 * u + 6 * u * u);
  const dz = target.z - previous.z;
  const vz = (dz * 30 * u * u * (1 - u) ** 2) / duration;
  const az = (dz * 60 * u * (1 - u) * (1 - 2 * u)) / duration ** 2;
  const vx = normalSpeed * approachSpeed(p, t) * direction;
  const d = miles(p, t) * 1852;
  const a = level(
    target.touchdown - d * direction,
    mix(previous.z, target.z, blend),
    (direction === 1 ? -Math.PI / 2 : Math.PI / 2) + direction * Math.atan2(vz, Math.abs(vx)),
  );
  const remainingHeight = d + direction * (previous.touchdown - target.touchdown) * (1 - blend);
  // Round out before touchdown. Preserve the glide slope at the entry to the flare.
  a.alt = slope * remainingHeight * (1 - 0.72 * (1 - clamp(d / 240)) ** 2);
  a.speed = Math.hypot(vx, vz);
  a.bank = -Math.atan2(az, 9.81);
  a.gear = 1 - smooth((d - 5000) / 600);
  a.flaps = 1 - 0.64 * smooth((d - 2800) / 5100);
  a.pitch = 0.04 + 0.026 * (1 - smooth(d / 250));
  return a;
}

// Unit-length 180-degree turn with a short roll-in and roll-out. Integrating
// heading with respect to distance keeps speed continuous through both turns.
const steps = 200,
  ramp = 0.09;
const turnRate = Math.PI / (1 - ramp);
function angle(f: number): number {
  if (f < ramp) return (turnRate * f * f) / (2 * ramp);
  if (f > 1 - ramp) return Math.PI - (turnRate * (1 - f) ** 2) / (2 * ramp);
  return turnRate * (f - ramp * 0.5);
}
const turns = [{ x: 0, z: 0 }];
for (let i = 0; i < steps; i++) {
  const a = angle((i + 0.5) / steps),
    prev = turns[i]!;
  turns.push({ x: prev.x + Math.cos(a) / steps, z: prev.z + Math.sin(a) / steps });
}
const lateral = turns[steps]!.z;
function turn(a: Pose, x: number, z: number, length: number, d: number, sign: 1 | -1): void {
  const f = clamp(d / length),
    u = f * steps,
    i = Math.min(steps - 1, Math.floor(u));
  const r = turns[i]!,
    s = turns[i + 1]!;
  a.x = x + sign * length * mix(r.x, s.x, u - i);
  a.z = z - sign * length * mix(r.z, s.z, u - i);
  // Match the aircraft nose to the tangent of the sampled turn path. The position
  // advances through `angle(f)` in the positive direction for both mirrored turns.
  a.yaw = -Math.PI / 2 + angle(f) + (sign === 1 ? 0 : Math.PI);
  const curvature = (turnRate / length) * clamp(Math.min(f, 1 - f) / ramp);
  a.bank = Math.atan((a.speed ** 2 * curvature) / 9.81);
}
// The circuit is a game path, not the published missed approach route.
export function flying(p: Plane, t: number): Pose {
  if (
    p.orbitStart !== undefined &&
    p.orbitPose &&
    t >= p.orbitStart &&
    t < p.orbitStart + orbitSeconds
  ) {
    const dt = t - p.orbitStart;
    const u = clamp(dt / orbitSeconds);
    const theta = 2 * Math.PI * u;
    const s = p.orbitPose;
    const v = s.speed || normalSpeed;
    const radius = (v * orbitSeconds) / (2 * Math.PI);
    const a = level(
      s.x + radius * (Math.cos(s.yaw) - Math.cos(s.yaw - theta)),
      s.z + radius * (-Math.sin(s.yaw) + Math.sin(s.yaw - theta)),
      s.yaw - theta,
    );
    a.alt = s.alt;
    a.speed = v;
    a.pitch = 0.045;
    a.gear = s.gear;
    a.flaps = Math.max(0.36, s.flaps);
    a.bank =
      -Math.atan((v * ((2 * Math.PI) / orbitSeconds)) / 9.81) * smooth(Math.min(u, 1 - u) / 0.08);
    return a;
  }
  const direction = runways[p.strip].direction;
  const duration = circuitDuration(p);
  const original = p.circuitStart;
  const runwayZ = runways[p.strip].z;
  const start =
    original && direction === -1
      ? { ...original, x: -original.x, z: 2 * runwayZ - original.z, yaw: -Math.PI / 2 }
      : original;
  const dt = t - p.missed;
  if (!start || dt >= duration) return approach(p, t);
  if (dt <= 0) return { ...original! };
  const goal = runways[p.strip],
    xEnd = direction * goal.touchdown - finalDistance;
  const lateralOffset = start.z - goal.z;
  const out = (3820 + lateralOffset / 2) / lateral;
  const back = (3820 - lateralOffset / 2) / lateral;
  const dx = start.x - xEnd;
  const climbLeg = Math.max(1150, (23000 - out - back - dx) / 2);
  const downwind = dx + climbLeg;
  const length = climbLeg + out + downwind + back;
  const accel = 22;
  const initial = start.speed * Math.cos(start.yaw + Math.PI / 2);
  const cruise = (length - 0.5 * accel * (initial + normalSpeed)) / (duration - accel);
  const timeLeft = duration - dt;
  const easing = (v: number, time: number): number => {
    const f = clamp(time / accel);
    return accel * (v * f + (cruise - v) * f ** 3 * (1 - 0.5 * f));
  };
  const d =
    dt < accel
      ? easing(initial, dt)
      : timeLeft < accel
        ? length - easing(normalSpeed, timeLeft)
        : easing(initial, accel) + (dt - accel) * cruise;
  const a = level(start.x, start.z, start.yaw);
  a.speed =
    dt < accel
      ? mix(initial, cruise, smooth(dt / accel))
      : mix(normalSpeed, cruise, smooth(timeLeft / accel));
  const xTurn = start.x + climbLeg,
    offsetZ = start.z - out * lateral;
  if (d < climbLeg) {
    const f = d / climbLeg;
    const tangent = Math.tan(start.yaw + Math.PI / 2);
    a.x += d;
    a.z += tangent * d * (1 - f) ** 2;
    a.yaw = -Math.PI / 2 + Math.atan(tangent * (1 - f) * (1 - 3 * f));
    a.speed /= Math.cos(a.yaw + Math.PI / 2);
    a.bank = start.bank * (1 - smooth(f * 2));
  } else if (d < climbLeg + out) {
    turn(a, xTurn, start.z, out, d - climbLeg, 1);
  } else if (d < length - back) {
    a.x = xTurn - (d - climbLeg - out);
    a.z = offsetZ;
    a.yaw = -1.5 * Math.PI;
  } else {
    turn(a, xEnd, offsetZ, back, d - length + back, -1);
  }
  const altTop = Math.max(945, start.alt + 150);
  const climb = smooth(dt / 145),
    descend = clamp(timeLeft / 90);
  const intercept = finalDistance * slope;
  a.alt =
    mix(start.alt, altTop, climb) -
    (altTop - intercept) * (1 - smooth(descend)) +
    slope * normalSpeed * timeLeft * (1 - descend) ** 2;
  a.pitch = mix(start.pitch, 0.14, smooth(dt / 7)) - 0.1 * smooth((dt - 62) / 78);
  a.gear = start.gear * (1 - smooth((dt - 4) / 8));
  a.flaps = mix(start.flaps, 0.36, smooth((dt - 5) / 45));
  if (direction === -1) {
    a.x = -a.x;
    a.z = 2 * runwayZ - a.z;
    a.yaw += Math.PI;
    a.bank *= -1;
    if (original && dt < 10) {
      const delta = Math.atan2(Math.sin(a.yaw - original.yaw), Math.cos(a.yaw - original.yaw));
      a.yaw = original.yaw + delta * smooth(dt / 10);
    }
  }
  return a;
}
