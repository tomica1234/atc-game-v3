import * as T from 'three';
import { fukSpots, fukTower } from '../content/airports/fukuoka';
import { Instances, seeded, Signage, Surface, texture } from './geometry';
import { streetLights } from './illumination';
import { distance, lerp, type Airport, type XY } from './itami';
import { jetways } from './jetbridge';
import { curtainWall, galleryRoof } from './materials';
import type { Tower } from './operations';

interface FukuokaLayout extends Airport {
  buildings: [number, XY[]][];
  roads: [number, XY[]][];
}

export async function loadFukuokaLayout(): Promise<Airport> {
  const response = await fetch('./fuk/airport.json');
  if (!response.ok) throw new Error('Fukuoka airport geometry unavailable');
  const data = (await response.json()) as FukuokaLayout;
  data.edges ??= [];
  if (!data.hold?.length) {
    data.hold = [[[57, 278]], [[304, -68]]];
  }
  data.bridge = Object.entries(fukSpots)
    .filter(([id]) => Number(id) <= 12 || Number(id) >= 50)
    .map(([id, [, [x, z]]]) => {
      const intl = Number(id) >= 50;
      return intl
        ? ([
            [x - 18, -304],
            [x - 18, -288],
            [x - 5, z],
          ] as XY[])
        : ([
            [x + 18, 614],
            [x + 18, 598],
            [x + 5, z],
          ] as XY[]);
    });
  // Concrete apron slabs along Domestic North/South and International West concourses
  data.apron.push(
    [
      [1560, 380],
      [2960, 380],
      [2960, 615],
      [1560, 615],
    ],
    [
      [1290, -305],
      [2130, -305],
      [2130, -145],
      [1290, -145],
    ],
  );
  return data;
}

async function imagery(
  scene: T.Scene,
  zoom: number,
  islands: XY[][],
  evening: boolean,
  rainy: boolean,
  refresh: () => void,
): Promise<void> {
  const res = await fetch('./fuk/photo' + zoom + '.bin');
  if (!res.ok) return;
  const buffer = await res.arrayBuffer(),
    header = new DataView(buffer);
  const left = header.getUint32(4, true),
    top = header.getUint32(8, true),
    w = header.getUint32(12, true),
    h = header.getUint32(16, true);
  const canvas = document.createElement('canvas');
  canvas.width = w * 256;
  canvas.height = h * 256;
  const ctx = canvas.getContext('2d')!;
  let offset = 20;
  const tasks: Promise<void>[] = [];
  for (let i = 0; i < w * h; i++) {
    const length = header.getUint32(offset, true);
    offset += 4;
    if (length) {
      tasks.push(
        createImageBitmap(
          new Blob([buffer.slice(offset, offset + length)], { type: 'image/jpeg' }),
        ).then((image) => {
          ctx.drawImage(image, (i % w) * 256, Math.floor(i / w) * 256);
          image.close();
        }),
      );
    }
    offset += length;
  }
  await Promise.all(tasks);
  const surface = new Surface();
  if (zoom === 16) {
    for (const polygon of islands) surface.polygon(polygon, -0.216);
  } else {
    surface.rect(1400, 120, 46000, 46000, -4.5);
  }
  const map = texture(canvas);
  const mat = new T.MeshStandardMaterial({
    map,
    color: rainy ? '#9aa9b8' : evening ? '#cbb7a6' : '#ffffff',
    roughness: 0.93,
    ...(zoom === 16
      ? { alphaTest: 0.5, side: T.DoubleSide }
      : { transparent: true, depthWrite: false, side: T.DoubleSide }),
  });
  if (zoom !== 16) {
    mat.customProgramCacheKey = () => 'fuk-region-atlas';
    mat.onBeforeCompile = (shader) => {
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <map_fragment>',
        `
        vec2 edge = min(vMapUv, 1.0 - vMapUv);
        float inside = smoothstep(0.0, 0.065, min(edge.x, edge.y));
        vec4 texel = texture2D(map, clamp(vMapUv, 0.001, 0.999));
        diffuseColor *= vec4(texel.rgb, texel.a * inside);
      `,
      );
    };
  }
  const mesh = surface.place(scene, mat, false);
  if (!mesh) return;
  if (zoom !== 16) mesh.renderOrder = -4;
  const pos = mesh.geometry.getAttribute('position'),
    uv = mesh.geometry.getAttribute('uv');
  const scale = 2 ** (zoom - 16);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i),
      z = pos.getZ(i);
    const u = 56516.8172 + (-0.496011 * x + 0.868316 * z) / 509.26;
    const v = 26272.852 - (0.868316 * x + 0.496011 * z) / 507.6;
    uv.setXY(i, (u * scale - left) / w, 1 - (v * scale - top) / h);
  }
  if (zoom === 16) scene.getObjectByName('fuk-turf')?.removeFromParent();
  refresh();
}

export function fukuokaScene(
  scene: T.Scene,
  evening: boolean,
  game: Tower,
  data: Airport,
  refresh: () => void,
): (t: number) => void {
  const layout = data as FukuokaLayout;
  const rainy = !!game.day.rain;
  const bridges = jetways(scene, game),
    structure = new Instances(),
    detail = new Instances(),
    glass = new Instances(),
    glow = new Instances(),
    signs = new Signage(),
    roof = new Surface(12),
    roads = new Surface();
  const random = seeded(3416);
  const ivory = '#dcded9',
    fascia = '#cfd6dc',
    steel = '#848f99',
    dark = '#37424c';
  const warmLight = evening ? '#ffe19c' : '#d6e3ea';

  // Subtle Hakata Bay water plane beneath the regional orthophoto fade
  const bay = new T.Mesh(
    new T.PlaneGeometry(92000, 92000, 1, 1),
    new T.MeshStandardMaterial({
      color: rainy ? '#294555' : evening ? '#1f445c' : '#1e5874',
      roughness: rainy ? 0.34 : 0.24,
      metalness: 0.16,
    }),
  );
  bay.rotation.x = -Math.PI / 2;
  bay.position.y = -6;
  scene.add(bay);

  for (const zoom of [12, 16]) {
    void imagery(scene, zoom, layout.islands ?? [], evening, rainy, refresh).catch((e: unknown) =>
      console.warn('FUK GSI atlas', e),
    );
  }

  for (const [width, path] of layout.roads) roads.ribbon(path, width, -0.17);
  roads.place(scene, new T.MeshStandardMaterial({ color: '#5c6064', roughness: 0.9 }));

  function facadeWall(poly: XY[], height: number, prominent = false): void {
    roof.polygon(poly, height);
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i]!,
        c = poly[(i + 1) % poly.length]!,
        l = distance(a, c);
      if (l < 0.6) continue;
      const angle = Math.atan2(a[1] - c[1], a[0] - c[0]);
      structure.segment(a, c, 2.1, 0.6, 4.4, '#a4aaae', 0.3);
      glass.segment(a, c, (height + 3.6) / 2, 0.46, Math.max(2.2, height - 4.2), '#547182', 0.18);
      structure.segment(a, c, height - 0.7, 1.4, 1.4, fascia, 0.85);
      if (prominent && l > 6) {
        const n = Math.ceil(l / 4.5);
        for (let j = 0; j < n; j++) {
          const [mx, mz] = lerp(a, c, j / n);
          detail.box(mx, height * 0.52, mz, 0.24, height - 4.2, 1.05, steel, angle);
          if (evening && random() < 0.48) {
            const [lx, lz] = lerp(a, c, (j + 0.5) / n);
            glow.box(
              lx,
              5.4 + random() * Math.max(2, height - 8.5),
              lz,
              Math.min(3.1, l / n - 0.5),
              0.22,
              0.48,
              warmLight,
              angle,
            );
          }
        }
      }
    }
  }

  for (const [height, poly] of layout.buildings) {
    facadeWall(poly, height, height >= 18);
  }
  layout.terminal.forEach((poly, i) => facadeWall(poly, i === 0 ? 19.5 : 17.5, true));
  roof.place(scene, galleryRoof());

  // Domestic Terminal curved glass observation gallery & sweeping roofline (East side)
  const domCanopy = new Surface();
  for (let i = 0; i < 68; i++) {
    const x = 2041 + i * 12.2;
    for (let j = 0; j < 6; j++) {
      const z0 = 602 + j * 11,
        z1 = z0 + 11,
        y0 = 19.6 + 3.2 * Math.sin(((j / 6) * Math.PI) / 2),
        y1 = 19.6 + 3.2 * Math.sin((((j + 1) / 6) * Math.PI) / 2);
      domCanopy.ribbon(
        [
          [x - 6.1, (z0 + z1) / 2],
          [x + 6.1, (z0 + z1) / 2],
        ],
        z1 - z0,
        y0,
        0,
        false,
        y1 - y0,
      );
    }
  }
  domCanopy.place(
    scene,
    new T.MeshStandardMaterial({
      color: '#d7dfe5',
      metalness: 0.42,
      roughness: 0.34,
      side: T.DoubleSide,
    }),
  );
  // Domestic 4F open-air observation deck parapet & warm evening illumination
  structure.box(2490, 20.4, 598, 420, 1.5, 9, ivory);
  glass.box(2490, 21.6, 594, 418, 1.3, 0.25, '#88b9cf');
  glow.box(2490, 19.1, 597, 410, 0.35, 1.2, warmLight);
  signs.text('FUKUOKA', [2490, 23.6, 595], [-46, 0, 0], [0, 5.2, 0], '#f5fbff');

  // International Terminal sweeping silver wave roof (West side, z ≈ -340)
  const intlCanopy = new Surface();
  for (let i = 0; i < 60; i++) {
    const x = 1326 + i * 13;
    const arch = 2.6 * Math.sin((i / 60) * Math.PI);
    for (let j = 0; j < 8; j++) {
      const z0 = -408 + j * 14,
        z1 = z0 + 14,
        y0 = 18.2 + arch + 3.2 * Math.sin((j / 8) * Math.PI),
        y1 = 18.2 + arch + 3.2 * Math.sin(((j + 1) / 8) * Math.PI);
      intlCanopy.ribbon(
        [
          [x - 6.5, (z0 + z1) / 2],
          [x + 6.5, (z0 + z1) / 2],
        ],
        z1 - z0,
        y0,
        0,
        false,
        y1 - y0,
      );
    }
  }
  intlCanopy.place(
    scene,
    new T.MeshStandardMaterial({
      color: '#cfd9e2',
      metalness: 0.5,
      roughness: 0.28,
      side: T.DoubleSide,
    }),
  );
  glow.box(1710, 17.6, -295, 720, 0.35, 1.2, warmLight);
  signs.text('INTERNATIONAL', [1710, 22.8, -294], [64, 0, 0], [0, 4.4, 0], '#f5fbff');

  // Fukuoka Airport Control Tower (RJFF TWR at [2187.4, 582.7])
  const [tx, tz] = fukTower;
  structure.box(tx, 23, tz, 11.5, 46, 11.5, ivory);
  for (let y = 8; y <= 40; y += 6.5) {
    detail.box(tx, y, tz, 12.1, 0.55, 12.1, steel);
  }
  structure.box(tx, 47.4, tz, 16.4, 3.2, 16.4, dark);
  glass.box(tx, 50.8, tz, 15.2, 4.1, 15.2, '#6994ab');
  structure.box(tx, 53.5, tz, 17.4, 1.2, 17.4, ivory);
  detail.box(tx, 58.2, tz, 0.55, 8.4, 0.55, steel);
  const beacon = new T.Mesh(
    new T.SphereGeometry(0.65, 10, 8),
    new T.MeshBasicMaterial({ color: '#ff5242', toneMapped: false }),
  );
  beacon.position.set(tx, 62.6, tz);
  scene.add(beacon);

  const radarDish = new T.Group();
  const dishBar = new T.Mesh(
    new T.BoxGeometry(5.6, 1.05, 0.7),
    new T.MeshStandardMaterial({ color: '#eef3f7', roughness: 0.35 }),
  );
  radarDish.add(dishBar);
  radarDish.position.set(tx, 55.6, tz);
  scene.add(radarDish);

  // Connect passenger jetbridges on Domestic North & International West stands
  for (const [id, [, end]] of Object.entries(fukSpots)) {
    const num = Number(id);
    if (num > 12 && num < 50) continue;
    const match = layout.bridge.find((b) => distance(b.at(-1)!, end) < 12);
    if (match) bridges.connect(match, num);
  }

  // Distant Hakata & Momochihama skyline landmarks (Fukuoka Tower 234m glass prism & Hakata Station blocks)
  glass.box(4650, 117, -5620, 42, 234, 42, '#5e8fae');
  glow.box(4650, 215, -5620, 38, 12, 38, evening ? '#84dcff' : '#d5eefc');
  // Hakata Station JR Hakata City mega-block (~2.4 km west of International Terminal)
  structure.box(1950, 30, -2420, 260, 60, 110, fascia);
  glass.box(1950, 32, -2362, 252, 50, 4, '#5a7e96');
  if (evening) glow.box(1950, 56, -2360, 220, 3, 5, warmLight);

  // Apron high-mast floodlights & urban Hakata evening glow blocks
  const urbanBlocks: [number, number, number, number, number][] = [];
  for (let x = 1620; x <= 2880; x += 140) {
    detail.box(x, 12.5, 595, 0.55, 25, 0.55, steel);
    if (evening) glow.box(x, 25.1, 592, 3.2, 0.65, 1.2, '#ffe6b3');
    urbanBlocks.push([x, 660, 42, 36, 18]);
  }
  for (let x = 1360; x <= 2060; x += 140) {
    detail.box(x, 12.5, -292, 0.55, 25, 0.55, steel);
    if (evening) glow.box(x, 25.1, -288, 3.2, 0.65, 1.2, '#ffe6b3');
    urbanBlocks.push([x, -420, 42, 36, 18]);
  }
  for (let i = 0; i < 48; i++) {
    const ux = 600 + random() * 3400;
    const uz = -2600 + random() * 1800;
    urbanBlocks.push([ux, uz, 32 + random() * 45, 28 + random() * 40, 16 + random() * 38]);
  }
  if (evening) {
    streetLights(scene, urbanBlocks);
  }

  structure.place(scene, new T.MeshStandardMaterial({ roughness: 0.72 }));
  detail.place(scene, new T.MeshStandardMaterial({ metalness: 0.35, roughness: 0.48 }));
  glass.place(scene, curtainWall(evening));
  glow.place(scene, new T.MeshBasicMaterial({ color: '#ffffff', toneMapped: false }), false);
  signs.place(scene);

  return (t: number): void => {
    bridges.animate(t);
    radarDish.rotation.y = t * 1.35;
    beacon.visible = Math.floor(t * 1.6) % 2 === 0;
  };
}
