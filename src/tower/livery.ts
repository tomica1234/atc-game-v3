import * as T from 'three';

// The two sides share a paint layout measured in metres along the fuselage.
// Keep the lettering readable on both sides of the UV seam.
export function paintScheme(color: string): T.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 4096;
  canvas.height = 1024;
  const c = canvas.getContext('2d')!;
  const base = new T.Color(color).multiplyScalar(0.67).getStyle();
  const highlight = new T.Color(color).lerp(new T.Color('#dcfaff'), 0.46).getStyle();
  for (const side of [-1, 1]) {
    c.save();
    c.translate(1024 + side * 1024, 0);
    c.scale(1024 / 19, 128);
    c.translate(19, 4);
    const paint = c.createLinearGradient(0, -4, 0, 4);
    paint.addColorStop(0, '#fafbff');
    paint.addColorStop(0.46, '#f5f7f9');
    paint.addColorStop(0.68, '#e6ebef');
    paint.addColorStop(0.72, '#bbc5ce');
    paint.addColorStop(1, '#8594a3');
    c.fillStyle = paint;
    c.fillRect(-19, -4, 38, 8);
    c.lineWidth = 0.012;
    c.strokeStyle = '#42536430';
    for (let i = -17; i < 18; i += 1.75) {
      c.beginPath();
      c.moveTo(i, -4);
      c.lineTo(i, 4);
      c.stroke();
    }
    for (const [dy, fill] of [
      [0.24, highlight],
      [0.13, '#f5f9ff'],
      [0, color],
      [-0.32, base],
    ] as const) {
      c.fillStyle = fill;
      c.beginPath();
      c.moveTo(-16, 1.6);
      c.bezierCurveTo(6, 2.4 + dy, 9, 0.9 + dy, 15, -4);
      c.lineTo(19, -4);
      c.lineTo(19, 4);
      c.lineTo(13, 4);
      c.bezierCurveTo(8, 1.5 + dy, 3, 2.83 + dy, -16, 1.6);
      c.fill();
    }
    const rect = (
      x: number,
      y: number,
      w: number,
      h: number,
      r: number,
      fill: string,
      stroke: string,
      line = 0.018,
    ): void => {
      c.beginPath();
      c.roundRect(x - w / 2, y - h / 2, w, h, r);
      c.fillStyle = fill;
      c.fill();
      c.lineWidth = line;
      c.strokeStyle = stroke;
      c.stroke();
    };
    const label = (s: string, x: number, y: number, h: number, ink: string): void => {
      c.save();
      c.translate(x, y);
      c.scale(-side / 100, 1 / 100);
      c.font = 'italic 800 ' + h * 100 + 'px Arial';
      c.textAlign = 'center';
      c.fillStyle = ink;
      c.fillText(s, 0, 0);
      c.restore();
    };
    for (const x of [-12.8, 11.7, -0.35, 1.25]) {
      const tall = Math.abs(x) > 2;
      rect(x, -0.12, 1.04, tall ? 2.25 : 1.37, 0.22, '#e7edf1', '#566270', 0.032);
      rect(x, -0.58, 0.2, 0.26, 0.09, '#1e3543', '#84909e');
      rect(x - 0.22, -0.02, 0.22, 0.076, 0.026, '#858e90', '#48505c');
      rect(x, 0.22, 0.12, 0.082, 0.015, '#e3584a', '#fff');
      label('EXIT', x, tall ? -1.33 : -0.91, 0.09, '#a12e2c');
    }
    for (let i = 0; i < 34; i++) {
      const x = -11.64 + i * 0.68;
      if (Math.abs(x + 0.35) < 0.75 || Math.abs(x - 1.25) < 0.75 || x > 10.9) continue;
      rect(x, -0.48, 0.356, 0.53, 0.16, '#b5c3ca', '#84929b');
      rect(x, -0.48, 0.29, 0.435, 0.13, i % 11 === 5 ? '#a0b1bc' : '#142634', '#fefefe');
      rect(x, -0.59, 0.236, 0.115, 0.05, '#5c788b55', 'transparent');
    }
    label('SKYPORT', -7.45, -1.04, 1.23, base);
    label('AIRWAYS', -7.4, -1.99, 0.29, color);
    label('SP – 381', 9.7, -1, 0.28, '#293642');
    for (const x of [-8, 7]) rect(x, 1.43, 2.32, 1.12, 0.16, '#d3dbe222', '#666e786e');
    c.restore();
  }
  const tex = new T.CanvasTexture(canvas);
  tex.colorSpace = T.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}
