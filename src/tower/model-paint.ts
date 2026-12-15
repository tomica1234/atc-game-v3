import * as T from 'three';
import type { ModelProfile } from '../content/aircraft/model-profile';

/** Shared UV paint for any profile, including multiple passenger decks. */
export function modelPaint(data: ModelProfile, compact = false): T.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = compact ? 2048 : 4096;
  canvas.height = compact ? 512 : 1024;
  const c = canvas.getContext('2d')!;
  const scale = compact ? 0.5 : 1;
  c.scale(scale, scale);
  for (const side of [-1, 1]) {
    c.save();
    c.translate(1024 + side * 1024, 0);
    c.scale(1024 / 19, 128);
    c.translate(19, 4);
    const paint = c.createLinearGradient(0, -4, 0, 4);
    paint.addColorStop(0, '#fcfdff');
    paint.addColorStop(0.65, '#f3f5f7');
    paint.addColorStop(1, '#b1bac5');
    c.fillStyle = paint;
    c.fillRect(-19, -4, 38, 8);
    const rect = (
      x: number,
      y: number,
      w: number,
      h: number,
      fill: string,
      stroke: string,
    ): void => {
      c.beginPath();
      c.roundRect(x - w / 2, y - h / 2, w, h, Math.min(w, h) * 0.27);
      c.fillStyle = fill;
      c.fill();
      c.lineWidth = 0.015;
      c.strokeStyle = stroke;
      c.stroke();
    };
    for (const row of data.windowRows) {
      for (const x of row.doors) {
        rect(x, row.y + 0.28, 0.46, 1.1, '#ffffff00', '#8d99a5');
        rect(x, row.y - 0.13, 0.105, 0.17, '#253b50', '#e9eef3');
        rect(x - 0.10, row.y + 0.24, 0.15, 0.045, '#8995a0', '#48505b');
      }
      for (let x = row.first; x < row.last; x += row.pitch) {
        if (row.doors.some((door) => Math.abs(x - door) < row.doorGap)) continue;
        rect(x, row.y, row.width, row.height, '#152b40', '#a5b2bf');
        rect(x, row.y - 0.07, row.width * 0.64, row.height * 0.15, '#8299ae', 'transparent');
      }
    }
    for (const pane of data.panes) {
      c.beginPath();
      pane.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y)));
      c.closePath();
      c.strokeStyle = '#4b5662';
      c.lineWidth = 0.075;
      c.stroke();
      c.fillStyle = '#152b40';
      c.fill();
    }
    c.strokeStyle = '#66778a55';
    c.lineWidth = 0.022;
    c.beginPath();
    c.moveTo(-18.25, -4);
    c.quadraticCurveTo(-18.5, 0, -18.05, 4);
    c.stroke();
    c.restore();
  }
  const texture = new T.CanvasTexture(canvas);
  texture.colorSpace = T.SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}
