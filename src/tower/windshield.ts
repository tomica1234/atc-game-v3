import type { Aircraft } from './operations';
import type { Section } from './regional';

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

// The first coordinate is the longitudinal station. The other is arc length
// in the fuselage UV, -4 at the crown and 0 at the widest point.
type Pane = [number, number][];
const panes: Record<Aircraft, Pane[]> = {
  B788: [
    [
      [-17.78, -3.91],
      [-17.56, -2.33],
      [-17.43, -1.92],
      [-16.96, -2.05],
      [-17.18, -3.91],
    ],
    [
      [-17.38, -1.78],
      [-16.95, -1.11],
      [-16.63, -1.03],
      [-16.52, -1.18],
      [-16.73, -1.81],
      [-16.93, -1.94],
    ],
  ],
  B738: [
    [
      [-17.75, -3.92],
      [-17.38, -1.62],
      [-17.04, -1.95],
      [-17.27, -3.92],
    ],
    [
      [-17.32, -1.54],
      [-16.81, -0.91],
      [-16.63, -1.42],
      [-17, -1.86],
    ],
    [
      [-16.76, -0.87],
      [-16.25, -0.74],
      [-16.21, -1.27],
      [-16.58, -1.35],
    ],
  ],
  E170: [
    [
      [-17.48, -3.92],
      [-17.16, -1.77],
      [-16.72, -1.96],
      [-16.92, -3.92],
    ],
    [
      [-17.1, -1.68],
      [-16.36, -0.79],
      [-16.02, -0.66],
      [-16.08, -1.53],
      [-16.68, -1.88],
    ],
  ],
  DH8D: [
    [
      [-17.3, -3.9],
      [-17.1, -2.29],
      [-16.81, -1.67],
      [-16.38, -1.91],
      [-16.78, -3.9],
    ],
    [
      [-16.73, -1.55],
      [-16.09, -0.99],
      [-15.67, -0.88],
      [-15.9, -1.62],
      [-16.32, -1.82],
    ],
  ],
};
export function windshield(c: CanvasRenderingContext2D, type: Aircraft): void {
  const wide = type === 'B788',
    prop = type === 'DH8D';
  const glass = c.createLinearGradient(0, -3.05, 0, -0.68);
  glass.addColorStop(0, '#12202e');
  glass.addColorStop(0.37, '#1d3245');
  glass.addColorStop(0.53, '#314356');
  glass.addColorStop(0.6, '#111c29');
  glass.addColorStop(1, '#0b141e');
  c.save();
  c.lineJoin = 'round';
  for (const pane of panes[type]) {
    const start = pane[0]!,
      last = pane.at(-1)!;
    c.beginPath();
    c.moveTo((start[0] + last[0]) / 2, (start[1] + last[1]) / 2);
    for (let i = 0; i < pane.length; i++) {
      const p = pane[i]!,
        q = pane[(i + 1) % pane.length]!;
      const round = wide ? 0.14 : 0.06;
      c.lineTo(
        p[0] * (1 - round) + pane[(i + pane.length - 1) % pane.length]![0] * round,
        p[1] * (1 - round) + pane[(i + pane.length - 1) % pane.length]![1] * round,
      );
      c.quadraticCurveTo(
        p[0],
        p[1],
        p[0] * (1 - round) + q[0] * round,
        p[1] * (1 - round) + q[1] * round,
      );
    }
    c.closePath();
    c.lineWidth = wide ? 0.074 : 0.093;
    c.strokeStyle = '#98a2a8';
    c.stroke();
    c.lineWidth = 0.048;
    c.strokeStyle = '#252d36';
    c.stroke();
    c.fillStyle = glass;
    c.fill();
    c.save();
    c.clip();
    c.fillStyle = '#8cafcd22';
    c.rotate(-0.39);
    c.fillRect(-15, -12, 0.25, 12);
    c.restore();
  }
  const seam = wide ? -17.96 : prop ? -18.21 : -18.06;
  c.lineWidth = 0.016;
  c.strokeStyle = '#4b576660';
  c.beginPath();
  c.moveTo(seam + 0.067, -4);
  c.bezierCurveTo(seam - 0.14, -2.16, seam - 0.12, 0.89, seam + 0.18, 4);
  c.stroke();
  // Wipers, pitot bases and service access markings on the nose.
  const [first, second] = panes[type][0]!;
  c.lineCap = 'round';
  c.lineWidth = 0.022;
  c.strokeStyle = '#373e45';
  c.beginPath();
  c.moveTo(first![0] - 0.086, -3.82);
  c.lineTo(second![0] + 0.025, second![1] - 0.29);
  c.stroke();
  for (const [z, v] of [
    [-16.48, 0.21],
    [-16.94, 0.73],
    [-16.56, 1.1],
  ] as const) {
    c.fillStyle = '#616a71';
    c.fillRect(z, v, 0.085, 0.066);
    c.fillStyle = '#364048';
    c.fillRect(z - 0.096, v + 0.033, 0.14, 0.025);
  }
  c.strokeStyle = '#6170807a';
  c.lineWidth = 0.019;
  c.strokeRect(-15.98, -3.24, 0.5, 0.56);
  c.restore();
}
