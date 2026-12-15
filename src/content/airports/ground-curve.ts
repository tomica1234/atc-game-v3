import type { XY } from './types';

const distance = (a: XY, b: XY): number => Math.hypot(a[0] - b[0], a[1] - b[1]);
const mix = (a: number, b: number, t: number): number => a + (b - a) * t;
const lerp = (a: XY, b: XY, t: number): XY => [mix(a[0], b[0], t), mix(a[1], b[1], t)];
const heading = (a: XY, b: XY): number => Math.atan2(a[0] - b[0], a[1] - b[1]);
const clamp = (t: number): number => Math.min(1, Math.max(0, t));

// Piecewise quadratic fillets leave the endpoints (hold lines) exactly fixed.
export function roundCorners(points: XY[], radius = 31): XY[] {
  const samples: XY[] = [points[0]!];
  for (let i = 1; i < points.length - 1; i++) {
    const a = points[i - 1]!,
      b = points[i]!,
      c = points[i + 1]!;
    const before = distance(a, b),
      after = distance(b, c);
    if (before < 0.01 || after < 0.01) continue;
    const r = Math.min(radius, before * 0.49, after * 0.49),
      p = lerp(b, a, r / before),
      q = lerp(b, c, r / after);
    for (let j = 0; j <= 6; j++) {
      const t = j / 6;
      samples.push(lerp(lerp(p, b, t), lerp(b, q, t), t));
    }
  }
  samples.push(points[points.length - 1]!);
  return samples;
}
export interface Curve {
  p: XY[];
  s: number[];
  length: number;
  effort: number[];
}
export function fromPoints(points: XY[]): Curve {
  if (points.length < 2) throw new Error('A ground curve requires two points');
  const p = roundCorners(points),
    s = [0];
  for (let i = 1; i < p.length; i++) s.push(s[i - 1]! + distance(p[i - 1]!, p[i]!));
  const length = s.at(-1)!,
    effort = [0];
  const curve = { p, s, length, effort };
  const steps = Math.ceil(length / 2);
  if (length === 0) return curve;
  // Spend a larger share of taxi time in bends. Accumulate turn angle over a
  // finite wheelbase, then invert the monotone table when sampling a frame.
  let prev = heading(point(curve, 0), point(curve, 12 / length));
  for (let i = 1; i <= steps; i++) {
    const f = i / steps;
    const yaw = heading(point(curve, f - 12 / length), point(curve, f + 12 / length));
    const turn = Math.abs(Math.atan2(Math.sin(yaw - prev), Math.cos(yaw - prev)));
    effort.push(effort[i - 1]! + length / steps + Math.min(64, length * 0.16) * turn);
    prev = yaw;
  }
  return curve;
}
export function taxiProgress(c: Curve, u: number): number {
  if (c.length === 0) return 0;
  const costs = c.effort,
    n = costs.length - 1,
    target = u * costs[n]!;
  let a = 0,
    b = n;
  while (a + 1 < b) {
    const k = (a + b) >> 1;
    if (costs[k]! < target) a = k;
    else b = k;
  }
  return (a + (target - costs[a]!) / (costs[b]! - costs[a]!)) / n;
}
export function point(curve: Curve, r: number): XY {
  const { p, s, length } = curve,
    d = clamp(r) * length;
  let lo = 0,
    hi = s.length - 1;
  while (lo + 1 < hi) {
    const m = (lo + hi) >> 1;
    if (s[m]! < d) lo = m;
    else hi = m;
  }
  return lerp(p[lo]!, p[hi]!, clamp((d - s[lo]!) / Math.max(0.00001, s[hi]! - s[lo]!)));
}
