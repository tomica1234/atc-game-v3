import type { Aircraft } from './operations';

export { fairSections } from '../content/aircraft/fuselage';

// The first coordinate is the longitudinal station. The other is arc length
// in the fuselage UV, -4 at the crown and 0 at the widest point.
import { modelProfile } from '../content/aircraft/model-registry';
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
  for (const pane of modelProfile(type).panes) {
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
  const [first, second] = modelProfile(type).panes[0]!;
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
