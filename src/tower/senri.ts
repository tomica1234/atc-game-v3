import * as T from 'three';
import { Instances, seeded, Surface, texture } from './geometry';
import { streets, observationPark } from './streets';
import { surroundings } from './geography';
import { turfDetail } from './materials';
import type { Quality } from './interface';

function meshPanel(): T.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 384;
  const g = c.getContext('2d')!;
  // Vertical wires and four horizontal rails, one three-metre bay per repeat.
  for (let x = 4; x < 384; x += 11) {
    g.fillStyle = '#667276';
    g.fillRect(x, 0, 2.6, 384);
    g.fillStyle = '#a6b4b5';
    g.fillRect(x, 0, 1.3, 384);
  }
  for (const y of [2, 79, 145, 202, 276, 370]) {
    g.fillStyle = '#637073';
    g.fillRect(0, y, 384, 4);
    g.fillStyle = '#a3b4be';
    g.fillRect(0, y, 384, 2);
  }
  const t = texture(c);
  t.wrapS = T.RepeatWrapping;
  t.repeat.x = 92;
  return t;
}
export async function bank(scene: T.Scene, quality: Quality): Promise<void> {
  const data = await surroundings();
  streets(scene, data, quality);
  const hard = new Instances(350),
    edge = new Surface(),
    water = new Surface(8),
    grass = new Surface(12);
  const rand = seeded(432);
  const X = -156;
  hard.box(X, 0.26, 0, 0.32, 1.18, 278, '#737e83');
  for (let i = -46; i <= 46; i++) {
    const z = i * 3;
    hard.box(X, 2.07, z, 0.084, 2.99, 0.096, '#a6afb1');
    hard.box(X, 3.49, z, 0.151, 0.101, 0.151, '#677075');
    if (i % 7 === 1 || i % 7 === -1) hard.box(X - 0.06, 0.35, z, 0.45, 1.43, 0.49, '#989e96');
  }
  for (let i = 0; i < 3; i++) hard.box(X, 3.44 + i * 0.16, 0, 0.023, 0.025, 276, '#5e6869');
  observationPark(scene, grass, data.park, hard);
  hard.place(scene, new T.MeshStandardMaterial({ roughness: 0.61 }), true);
  const net = new T.Mesh(
    new T.PlaneGeometry(276, 2.45),
    new T.MeshBasicMaterial({
      map: meshPanel(),
      side: T.DoubleSide,
      transparent: true,
      opacity: 0.86,
      depthWrite: false,
    }),
  );
  net.rotation.y = -Math.PI / 2;
  net.position.set(X, 2.07, 0);
  scene.add(net);
  const path = data.river;
  water.ribbon(path, 19.6, -0.155);
  for (const side of [-1, 1]) {
    edge.ribbon(path, 2.5, -0.126, 9.89 * side);
    edge.ribbon(path, 5.3, side > 0 ? -0.139 : 0.21, 13.55 * side, false, side * 0.35);
    grass.ribbon(path, 5.9, side > 0 ? 0.085 : -0.326, 18.61 * side, false, -side * 0.402);
    edge.ribbon(path, 3.1, 0.216, 16.25 * side);
    edge.ribbon(path, 0.31, 0.241, 14.64 * side);
  }
  grass.polygon(
    [
      [-42, -111],
      [-142, -119],
      [-164, -49],
      [-155, 74],
      [-140, 166],
      [-70, 207],
      [-36, 163],
    ],
    -0.284,
  );
  const loader = new T.TextureLoader(),
    t = loader.load('./environment/aerial_grass_rock_diff.jpg');
  t.colorSpace = T.SRGBColorSpace;
  t.wrapS = t.wrapT = T.RepeatWrapping;
  t.anisotropy = 4;
  const turf = new T.MeshStandardMaterial({ color: '#acd099', map: t, roughness: 1 });
  if (quality !== 'lite') turfDetail(turf);
  grass.place(scene, turf);
  const masonry = loader.load('./environment/concrete_floor_02_diff.jpg');
  masonry.wrapS = masonry.wrapT = T.RepeatWrapping;
  masonry.colorSpace = T.SRGBColorSpace;
  edge.place(
    scene,
    new T.MeshStandardMaterial({ color: '#c5c5b9', map: masonry, roughness: 0.93 }),
  );
  const river = new T.MeshStandardMaterial({
    roughness: 0.32,
    metalness: 0.15,
    color: '#365252',
    envMapIntensity: 1.43,
  });
  river.normalMap = loader.load('./environment/concrete_floor_02_nor_gl.jpg');
  river.normalMap.wrapS = river.normalMap.wrapT = T.RepeatWrapping;
  river.normalScale.set(1.74, 0.93);
  water.place(scene, river);
  if (quality === 'lite') return;
  const blades: number[] = [],
    colors: number[] = [];
  const yellow = new T.Color('#b49955'),
    green = new T.Color('#6b7a41');
  for (let i = 0; i < 12600; i++) {
    const z = (rand() - 0.5) * 123 + 21;
    const x =
      -185 + 0.071 * z + (rand() < 0.33 ? -18 : rand() < 0.6 ? 18 : 22) + (rand() - 0.5) * 2.3;
    const height = (0.36 + 0.29 * Math.sin(z * 0.39)) * rand() + 0.14;
    const width = 0.033 + 0.074 * rand();
    const col = green
      .clone()
      .lerp(yellow, rand())
      .multiplyScalar(0.64 + 0.39 * rand());
    blades.push(
      x,
      -0.09,
      z - width,
      x - 0.22 * rand(),
      height,
      z + rand() * 0.14,
      x,
      -0.09,
      z + width,
    );
    for (const f of [0.38, 1, 0.49]) colors.push(col.r * f, col.g * f, col.b * f);
  }
  const geo = new T.BufferGeometry();
  geo.setAttribute('position', new T.Float32BufferAttribute(blades, 3));
  geo.setAttribute('color', new T.Float32BufferAttribute(colors, 3));
  scene.add(new T.Mesh(geo, new T.MeshBasicMaterial({ vertexColors: true, side: T.DoubleSide })));
}
