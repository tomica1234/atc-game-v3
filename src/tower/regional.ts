import * as T from 'three';
import { airframe } from './loft';
import { texture } from './geometry';
import { modelProfile } from '../content/aircraft/model-registry';

export type Section = [number, number, number, number];
// Station z, horizontal radius, centre height and vertical radius. Units: length / 38.
export function regionalSections(prop: boolean): Section[] {
  return modelProfile(prop ? 'DH8D' : 'E170').stations;
}

/** Q400 nacelles carry the main gear. Each propeller has six swept blades and its own hub. */
export function propeller(
  side: number,
  paint: T.Material,
  metal: T.Material,
  black: T.Material,
): T.Group {
  const spec = airframe('DH8D');
  const engine = new T.Group();
  engine.position.set(side * spec.engine, 3.16 * spec.unit - spec.ground, spec.inlet);
  const mesh = (g: T.BufferGeometry, m: T.Material, parent = engine): T.Mesh => {
    const obj = new T.Mesh(g, m);
    obj.castShadow = true;
    obj.receiveShadow = true;
    parent.add(obj);
    return obj;
  };
  function housing(segments: [number, number][], material: T.Material): T.Mesh {
    const skin = new T.LatheGeometry(
      segments.map(([z, r]) => new T.Vector2(r, z)),
      36,
    );
    skin.rotateX(Math.PI / 2);
    return mesh(skin, material);
  }
  housing(
    [
      [0.24, 0.38],
      [0.68, 0.65],
      [1.25, 0.78],
      [2.5, 0.84],
      [4.93, 0.89],
      [7.39, 0.74],
      [8.96, 0.59],
      [9.44, 0.18],
      [9.55, 0],
    ],
    paint,
  ).scale.y = 1.19;
  const cooler = mesh(new T.SphereGeometry(1, 16, 8), paint);
  cooler.position.set(0, -0.64, 2.94);
  cooler.scale.set(0.67, 0.49, 2.3);
  const intake = mesh(new T.CircleGeometry(0.44, 24), black);
  intake.position.set(0, -0.65, 0.79);
  intake.rotation.y = Math.PI;
  intake.scale.set(1.28, 0.78, 1);
  for (const i of [-1, 1]) {
    const exhaust = mesh(new T.CylinderGeometry(0.23, 0.27, 1.44, 16), metal);
    exhaust.position.set(i * 0.74, 0.19, 4.88);
    exhaust.rotation.x = Math.PI / 2;
    const dark = mesh(new T.CircleGeometry(0.21, 16), black);
    dark.position.set(i * 0.74, 0.19, 5.61);
  }
  const hub = new T.Group();
  hub.name = 'rotor';
  engine.add(hub);
  housing(
    [
      [-0.83, 0.01],
      [-0.72, 0.18],
      [-0.49, 0.311],
      [-0.21, 0.39],
      [0.2, 0.425],
      [0.34, 0.398],
    ],
    metal,
  );
  const aero = new T.Shape();
  const radius = (4.11 * spec.unit) / 2;
  aero.moveTo(-0.08, 0.25);
  aero.bezierCurveTo(-0.21, 0.87, -0.2, 1.45, 0.14, radius - 0.01);
  aero.lineTo(0.31, radius);
  aero.quadraticCurveTo(0.24, 1.47, 0.196, 1.26);
  aero.lineTo(0.103, 0.25);
  const blade = new T.ExtrudeGeometry(aero, {
    depth: 0.042,
    bevelEnabled: false,
    curveSegments: 8,
  });
  const tip = new T.BoxGeometry(0.188, 0.087, 0.048);
  for (let i = 0; i < 6; i++) {
    const angle = (i * Math.PI) / 3;
    const fan = mesh(blade, black, hub);
    fan.rotation.z = angle;
    const stripe = mesh(tip, paint, hub);
    stripe.rotation.z = angle;
    stripe.position.set(
      0.216 * Math.cos(angle) - (radius - 0.06) * Math.sin(angle),
      0.216 * Math.sin(angle) + (radius - 0.06) * Math.cos(angle),
      0.022,
    );
  }
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 128;
  const c = canvas.getContext('2d')!,
    gradient = c.createRadialGradient(64, 64, 0, 64, 64, 64);
  gradient.addColorStop(0, '#22283200');
  gradient.addColorStop(0.2, '#22283292');
  gradient.addColorStop(0.42, '#141c2542');
  gradient.addColorStop(0.94, '#23313c2b');
  gradient.addColorStop(0.97, '#dee1dc52');
  gradient.addColorStop(1, '#dfebf500');
  c.fillStyle = gradient;
  c.fillRect(0, 0, 128, 128);
  // Integrate the blade sweep over the camera exposure instead of showing
  // six apparently stationary paddles at some refresh rates.
  c.translate(64, 64);
  for (let i = 0; i < 6; i++) {
    c.rotate(Math.PI / 3);
    for (let j = -8; j <= 8; j++) {
      c.save();
      c.rotate(j * 0.041);
      c.fillStyle = 'rgba(12,20,30,' + (0.072 - 0.005 * Math.abs(j)) + ')';
      c.beginPath();
      c.moveTo(-4, 7);
      c.bezierCurveTo(-6, 22, -5, 42, 4, 62);
      c.lineTo(9, 62);
      c.lineTo(4, 23);
      c.lineTo(3, 7);
      c.fill();
      c.restore();
    }
  }
  const arc = mesh(
    new T.PlaneGeometry(2 * radius, 2 * radius),
    new T.MeshBasicMaterial({
      map: texture(canvas),
      transparent: true,
      depthWrite: false,
      side: T.DoubleSide,
    }),
  );
  arc.name = 'propwash';
  arc.position.z = -0.02;
  arc.castShadow = false;
  return engine;
}
