/// <reference types="vite/client" />
import * as T from 'three';
import { windshield } from './windshield';
import type { Aircraft } from './operations';

export type Airline = 'JAL' | 'ANA';
// The repository is private. Bundle the supplied airline marks into its builds.
const marks = import.meta.glob<string>('./local-marks/*.svg', {
  eager: true,
  query: '?raw',
  import: 'default',
});
let refreshPending = false;
function mark(name: string, draw: (img: HTMLImageElement) => void): boolean {
  const svg = marks['./local-marks/' + name + '.svg'];
  if (!svg) return false;
  const img = new Image();
  img.onload = () => {
    draw(img);
    if (refreshPending) return;
    refreshPending = true;
    requestAnimationFrame(() => {
      refreshPending = false;
      document.querySelector('canvas')?.dispatchEvent(new Event('scenechange'));
    });
  };
  img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
  return true;
}
// Scale the ink bounds, rather than the font em square. This also keeps
// system-font titles aligned to the paint layout on a clean production build.
function title(c: CanvasRenderingContext2D, text: string, w: number, h: number, ink: string): void {
  c.save();
  c.font = 'italic 900 186px Arial, sans-serif';
  c.textAlign = 'center';
  const m = c.measureText(text);
  const a = m.actualBoundingBoxLeft,
    b = m.actualBoundingBoxRight;
  c.scale(w / (a + b), h / (m.actualBoundingBoxAscent + m.actualBoundingBoxDescent));
  c.fillStyle = ink;
  c.strokeStyle = ink;
  c.lineWidth = 6;
  c.lineJoin = 'round';
  c.fillText(text, (a - b) / 2, m.actualBoundingBoxAscent);
  c.strokeText(text, (a - b) / 2, m.actualBoundingBoxAscent);
  c.restore();
}
export function finMark(airline: Airline): T.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 512;
  const c = canvas.getContext('2d')!;
  const tex = new T.CanvasTexture(canvas);
  tex.colorSpace = T.SRGBColorSpace;
  const jal = airline === 'JAL';
  if (
    !mark(jal ? 'jal' : 'ana', (img) => {
      if (jal) c.drawImage(img, 0, 0, 90, 90, 0, 0, 512, 512);
      else {
        c.drawImage(img, 0, 0, 194, 78, 0, 0, 512, 512);
        c.globalCompositeOperation = 'source-in';
        c.fillStyle = 'white';
        c.fillRect(0, 0, 512, 512);
      }
      tex.needsUpdate = true;
    })
  ) {
    if (jal) {
      // Original roundel and lettering for builds without the local artwork.
      c.fillStyle = '#c7102e';
      c.beginPath();
      c.arc(256, 256, 244, 0, Math.PI * 2);
      c.fill();
      c.translate(256, 185);
      title(c, airline, 363, 133, 'white');
    } else {
      c.translate(256, 26);
      title(c, airline, 490, 458, 'white');
    }
  }
  return tex;
}
// The two sides share a paint layout measured in metres along the fuselage.
// Keep the lettering readable on both sides of the UV seam.
export function paintScheme(airline: Airline, type: Aircraft, compact = false): T.CanvasTexture {
  const wide = type === 'B788' || type === 'B77W',
    e = type === 'E170',
    prop = type === 'DH8D';
  const canvas = document.createElement('canvas');
  canvas.width = compact ? 2048 : 4096;
  canvas.height = compact ? 512 : 1024;
  const c = canvas.getContext('2d')!;
  if (compact) c.scale(0.5, 0.5);
  const tex = new T.CanvasTexture(canvas);
  const ana = airline === 'ANA';
  const color = '#153b91';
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
    if (ana) {
      // The two ribbons taper into the underside of the nose and rise together aft.
      for (const [dy, ink] of [
        [0.37, '#00a9e3'],
        [0, color],
      ] as const) {
        c.fillStyle = ink;
        c.beginPath();
        c.moveTo(-17.56, 2.2);
        c.bezierCurveTo(-13, 2.35, -5, 1.03, 1, 0.13);
        c.bezierCurveTo(5, -0.68, 8, -1.43, 10.9, -1.76);
        c.bezierCurveTo(12.1, -1.97, 13.15, -2.53, 13.65, -4);
        c.lineTo(17, -4);
        c.lineTo(19, -4);
        c.lineTo(19, 1.19 + dy);
        c.bezierCurveTo(10, -0.16 + dy, 6, 0.33 + dy, 1, 1.08 + dy);
        c.bezierCurveTo(-6, 1.88 + dy, -12, 2.67 + dy, -17.56, 2.2);
        c.fill();
      }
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
    windshield(c, type);
    const doors = prop
      ? [-14.62, 6.91]
      : e
        ? [-13.89, 10.85]
        : wide
          ? [-14.78, -8.82, 5.45, 10.24]
          : [-14.1, 11.75, -2.8, -1.74];
    for (const x of doors) {
      const overwing = !wide && !prop && !e && Math.abs(x) < 4;
      const width = wide ? 0.69 : overwing ? 0.56 : 0.87;
      const h = wide ? 1.78 : overwing ? 1.27 : 2.44;
      rect(
        x,
        -0.25,
        width,
        h,
        0.14,
        'transparent',
        prop ? '#203f83' : '#677584',
        prop ? 0.048 : 0.026,
      );
      rect(x, -0.68, 0.167, 0.21, 0.075, '#192c41', '#90a5b1');
      rect(x - 0.12, -0.18, 0.17, 0.06, 0.02, '#85919c', '#49586b');
      rect(x, 0.04, 0.09, 0.06, 0.012, '#bd2e31', '#fff');
      label('EXIT', x, -0.27 - h / 2, 0.081, '#ae1a1c');
    }
    if (e) {
      c.save();
      c.translate(-7.23, -1.22);
      c.scale(-side, 1);
      title(c, 'J-AIR', 7.51, 1.47, '#171a1d');
      c.restore();
    }
    const pitch = wide ? 0.459 : e ? 0.963 : prop ? 0.954 : 0.642;
    for (
      let x = wide ? -13.76 : -12.85;
      x < (prop ? 6.44 : e ? 9.93 : wide ? 9.44 : 10.73);
      x += pitch
    ) {
      if (doors.some((d) => Math.abs(x - d) < (wide ? 0.56 : 0.62))) continue;
      const shade = Math.round((x + 15) / pitch) % 13 === 5;
      rect(x, -0.51, wide ? 0.245 : 0.287, wide ? 0.414 : 0.474, 0.107, '#aab5c0', '#8b9dae');
      rect(
        x,
        -0.51,
        wide ? 0.205 : 0.237,
        wide ? 0.369 : 0.416,
        0.097,
        shade ? '#a8b8c6' : '#162837',
        '#fefefe',
      );
      rect(x, -0.61, 0.156, 0.084, 0.04, '#7992ae50', 'transparent');
    }
    const matrix = c.getTransform();
    const cx = prop ? -11.86 : ana ? (wide ? -11.12 : -10.93) : wide ? -7.22 : -7.15;
    const w = ana ? (wide ? 3.01 : 3.24) : wide ? 11.17 : 10.62;
    if (
      !e &&
      !mark(ana ? 'ana' : 'japan', (img) => {
        c.save();
        c.setTransform(matrix);
        c.translate(cx, ana ? -1.93 : -1.88);
        c.scale(-side, 1);
        c.drawImage(img, -w / 2, 0, w, ana ? 0.86 : 0.831);
        c.restore();
        tex.needsUpdate = true;
      })
    ) {
      c.save();
      c.translate(cx, ana ? -1.93 : -1.88);
      c.scale(-side, 1);
      title(c, ana ? 'ANA' : 'JAPAN AIRLINES', w, ana ? 0.86 : 0.831, ana ? color : '#15181e');
      c.restore();
    }
    if (ana && !prop) {
      c.save();
      c.translate(wide ? -4.82 : -6.15, -1.16);
      c.scale(-side / 100, 0.01);
      c.font = '600 48px Arial';
      c.textAlign = 'center';
      c.fillStyle = '#162b5c';
      c.fillText('Inspiration of JAPAN', 0, 0, wide ? 531 : 568);
      c.restore();
    }
    if (prop) {
      label('Q400', 7.28, 1.6, 0.39, '#11212c');
      label('ANA WINGS', 7.94, 2.04, 0.37, '#11212c');
    } else
      label(
        e
          ? 'EMBRAER 170'
          : type === 'B77W'
            ? 'BOEING 777-300ER'
            : wide
              ? 'BOEING 787'
              : type === 'A320'
                ? 'AIRBUS A320'
                : 'BOEING 737-800',
        wide ? 11.92 : 9.12,
        ana ? 1.63 : 0.71,
        0.236,
        '#293642',
      );
    if (!ana && !e) label('unicef', wide ? 8.87 : 9.89, -1.02, 0.32, '#343c47');
    const registration = tailNumber(airline, type);
    label(registration, prop ? 11.75 : wide ? 11.69 : 13.21, ana ? 1.54 : -0.7, 0.398, '#202631');
    if (side === 1)
      for (const x of wide ? [-9.86, 6.01] : [-10.5, 7.75])
        rect(x, 1.79, wide ? 2.02 : 1.42, 1.41, 0.14, '#d3dbe211', '#45536580');
    const flag = prop ? 5.43 : e ? -12.26 : ana ? (wide ? -13.35 : -13.12) : wide ? -0.9 : -0.91;
    rect(flag, prop ? 1.76 : -1.48, 0.49, 0.4, 0.003, '#fff', '#c2c8cd');
    rect(flag, prop ? 1.76 : -1.48, 0.191, 0.243, 0.095, '#bc002d', 'transparent');
    c.restore();
  }

  tex.colorSpace = T.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

function tailNumber(airline: Airline, type: Aircraft): string {
  if (type === 'DH8D') return 'JA855A';
  if (type === 'E170') return 'JA216J';
  if (type === 'A320') return airline === 'ANA' ? 'JA8396' : 'JA01JJ';
  if (type === 'B77W') return airline === 'ANA' ? 'JA795A' : 'JA738J';
  if (airline === 'ANA') return type === 'B788' ? 'JA838A' : 'JA80AN';
  return type === 'B788' ? 'JA826J' : 'JA310J';
}

/** Chord-space linework on the existing skinned wing. The registration,
 * walkway boundary and access panels bend with the structure in flight. */
export function wingPaint(airline: Airline, type: Aircraft, compact: boolean): T.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = compact ? 1024 : 2048;
  canvas.height = compact ? 128 : 256;
  const c = canvas.getContext('2d')!;
  if (compact) c.scale(0.5, 0.5);
  c.fillStyle = 'white';
  c.fillRect(0, 0, 2048, 256);
  c.fillStyle = '#e6e7ea';
  c.fillRect(0, 26, 2048, 9);
  c.fillStyle = '#eeeff1';
  c.fillRect(0, 42, 2048, 94);
  c.fillStyle = '#e7e8eb';
  c.fillRect(0, 196, 2048, 6);
  c.translate(1024, 0);
  for (const side of [-1, 1]) {
    c.save();
    c.scale(side, 1);
    c.lineWidth = 1.2;
    c.strokeStyle = '#717983a0';
    for (let tile = 0; tile < 10; tile++) {
      const x = 113 + tile * 76.8;
      c.strokeRect(x, 146, 76.8, 38);
      c.strokeRect(x, 189, 76.8, 60);
      if (tile % 2 === 0) c.strokeRect(x, 18, 153.6, 20);
      c.fillStyle = '#48505c63';
      c.fillRect(x + 0.8, 160, 3.8, 9.6);
      c.fillRect(x + 71.1, 160, 3.8, 9.6);
      c.beginPath();
      c.ellipse(x + 36, 132, 8.3, 4.3, 0, 0, Math.PI * 2);
      c.stroke();
    }
    c.strokeStyle = '#333840ce';
    c.lineWidth = 1.85;
    c.beginPath();
    c.moveTo(93, 52);
    c.lineTo(371, 53);
    c.lineTo(411, 135);
    c.lineTo(98, 135);
    c.stroke();
    c.fillStyle = '#454b529e';
    c.font = '700 9px Arial, sans-serif';
    c.scale(side, 1);
    c.textAlign = 'center';
    for (const x of [157, 245, 338]) c.fillText('NO STEP', (x + 22) * side, 177);
    c.restore();
  }
  const registration = tailNumber(airline, type);
  const width =
    type === 'B788' || type === 'B77W' ? 172 : type === 'B738' || type === 'A320' ? 219 : 241;
  const height = type === 'DH8D' ? 47 : 64;
  c.save();
  c.translate(type === 'DH8D' ? 716 : 690, 95);
  c.font = '600 96px Arial, sans-serif';
  const m = c.measureText(registration);
  c.scale(width / m.width, height / m.actualBoundingBoxAscent);
  c.textAlign = 'center';
  c.fillStyle = '#111c29';
  c.fillText(registration, 0, m.actualBoundingBoxAscent * 0.5);
  c.restore();
  return Object.assign(new T.CanvasTexture(canvas), {
    colorSpace: T.SRGBColorSpace,
    anisotropy: 8,
  });
}
