import * as T from 'three';
import { jetways } from './jetbridge';
import type { Tower } from './operations';
import { kixSpots } from '../content/airports/kansai';
import { Instances, Signage, Surface, texture } from './geometry';
import { tower, type Airport, type XY } from './itami';

interface KansaiLayout extends Airport {
  buildings: [number, XY[]][];
  roads: [number, XY[]][];
}
export async function loadLayout(): Promise<Airport> {
  const response = await fetch('./kix/airport.json');
  if (!response.ok) throw new Error('Kansai airport geometry unavailable');
  const data = (await response.json()) as KansaiLayout;
  data.edges = [];
  data.hold = [[[887, 2210]], [[4355, 2210]]];
  data.bridge = Object.values(kixSpots).map(([, [x, z]]) => [
    [x - 23, 1763],
    [x - 23, 1781],
    [x - 6, z],
  ]);
  data.apron.push([
    [2210, 1770],
    [4140, 1770],
    [4140, 1936],
    [2210, 1936],
  ]);
  return data;
}

// Apply the same runway-aligned projection as the OSM importer to each GSI atlas.
async function imagery(
  scene: T.Scene,
  zoom: number,
  islands: XY[][],
  refresh: () => void,
): Promise<void> {
  const res = await fetch('./kix/photo' + zoom + '.bin');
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
    if (length)
      tasks.push(
        createImageBitmap(
          new Blob([buffer.slice(offset, offset + length)], { type: 'image/jpeg' }),
        ).then((image) => {
          ctx.drawImage(image, (i % w) * 256, Math.floor(i / w) * 256);
          image.close();
        }),
      );
    offset += length;
  }
  await Promise.all(tasks);
  const surface = new Surface();
  if (zoom === 16) for (const polygon of islands) surface.polygon(polygon, -0.216);
  else surface.rect(0, 0, 44000, 44000, -8);
  const map = texture(canvas);
  const mesh = surface.place(
    scene,
    new T.MeshStandardMaterial({ map, roughness: 0.95, alphaTest: 0.5, side: T.DoubleSide }),
    false,
  );
  if (!mesh) return;
  const pos = mesh.geometry.getAttribute('position'),
    uv = mesh.geometry.getAttribute('uv');
  const scale = 2 ** (zoom - 16);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i),
      z = pos.getZ(i);
    const u = 57381.5287 + (0.7769 * x + 0.6296 * z) / 505;
    const v = 26085.2281 + (0.7769 * z - 0.6296 * x) / 502.6;
    uv.setXY(i, (u * scale - left) / w, 1 - (v * scale - top) / h);
  }
  if (zoom === 16) scene.getObjectByName('kix-turf')?.removeFromParent();
  refresh();
}
export function kansaiScene(
  scene: T.Scene,
  evening: boolean,
  game: Tower,
  data: Airport,
  refresh: () => void,
): (t: number) => void {
  const layout = data as KansaiLayout;
  const bridges = jetways(scene, game),
    b = new Instances(),
    signs = new Signage(),
    roof = new Surface(),
    roads = new Surface();
  const sea = new T.Mesh(
    new T.PlaneGeometry(80000, 80000),
    new T.MeshStandardMaterial({ color: 0x20536b, roughness: 0.53 }),
  );
  sea.rotation.x = -Math.PI / 2;
  sea.position.y = -9;
  scene.add(sea);
  for (const zoom of [12, 16])
    void imagery(scene, zoom, layout.islands!, refresh).catch((e: unknown) =>
      console.warn('GSI atlas', e),
    );
  for (const island of layout.islands!) {
    for (let i = 0; i < island.length; i++)
      b.segment(island[i]!, island[(i + 1) % island.length]!, -4.7, 6, 9.3, '#737774');
  }
  for (const [width, path] of layout.roads) roads.ribbon(path, width, -0.17);
  roads.place(scene, new T.MeshStandardMaterial({ color: '#646563' }));
  const glass = evening ? '#edc88e' : '#365368';
  for (const [height, poly] of [
    ...layout.buildings,
    ...layout.terminal.map((p, i): [number, XY[]] => [i === 0 ? 15 : i === 1 ? 28 : 11, p]),
  ]) {
    roof.polygon(poly, height);
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i]!,
        c = poly[(i + 1) % poly.length]!;
      b.segment(a, c, height / 2, 0.55, height, '#b3b6b7');
      b.segment(a, c, height * 0.67, 0.65, 2.7, glass);
      b.segment(a, c, height, 0.86, 0.65, '#e3e6e6');
    }
  }
  roof.place(scene, new T.MeshStandardMaterial({ color: '#c6ced3', side: T.DoubleSide }));
  // Continuous curved roof and transverse ribs above the T1 concourse.
  const canopy = new Surface();
  for (let i = 0; i < 144; i++) {
    const x = 2310 + i * 12,
      center = Math.abs(x - 3176) < 170;
    const z0 = center ? 1601 : 1726,
      span = center ? 170 : 44;
    const height = (t: number): number =>
      15.2 +
      (center ? 21 : 3 + 7 * Math.cos((x - 3176) / 620)) * Math.sin(Math.PI * t) +
      (center ? 4 : 0);
    for (let j = 0; j < 16; j++) {
      const z = z0 + (span * j) / 16,
        z2 = z0 + (span * (j + 1)) / 16,
        y = height(j / 16),
        y2 = height((j + 1) / 16);
      canopy.ribbon(
        [
          [x - 6, (z + z2) / 2],
          [x + 6, (z + z2) / 2],
        ],
        z2 - z,
        y,
        0,
        false,
        y2 - y,
      );
      const rib = (y + y2) / 2;
      b.box(x - 5.9, rib + 0.35, (z + z2) / 2, 0.32, 0.65, z2 - z + 0.1, '#777e86');
    }
    if (center) b.box(x, 10, 1680, 12, 20, 160, glass);
    b.box(x, 8, 1767, 12, 16, 2, glass);
    b.box(x, 8, 1768, 0.42, 16, 0.75, '#e0e5e6');
    b.box(x, 6, 1768, 12, 0.45, 1, '#e1e6e7');
  }
  canopy.place(scene, new T.MeshStandardMaterial({ color: '#d6dee0', side: T.DoubleSide }));
  for (const [id, [, [x, z]]] of Object.entries(kixSpots)) {
    const ox = x - 23;
    b.box(ox, 5.5, 1772, 4, 3.3, 19, '#c4cbd1');
    b.box(ox, 5.5, 1772, 4.1, 1.3, 19, glass);
    b.box(ox, 2, 1781, 1.7, 4, 1.7, '#737c84');
    b.box(ox, 5.5, 1781, 5.3, 3.7, 5.3, '#d9dcdf');
    if (game.planes.some((p) => p.spot === +id))
      bridges.connect(
        [
          [ox, 1781],
          [x - 6, z],
        ],
        +id,
      );
    else b.box(ox + 5, 5.5, 1788, 3.6, 3.2, 16, '#b2bdc2', 0.68);
    signs.text(id, [ox, 11, 1769], [7, 0, 0], [0, 5, 0], '#ffce53', '#16212c');
    b.box(x + 31, 12, 1786, 0.4, 24, 0.4, '#758187');
    b.box(x + 31, 24, 1786, 5, 1.5, 1, '#fff0c5');
    for (let j = 0; j < 4; j++) {
      b.box(x + 14 + j * 4, 1.1, 1788, 3.5, 1.7, 2, '#e4e6e4');
      b.box(x + 14 + j * 4, 0.27, 1788, 3, 0.54, 2, '#272b30');
    }
  }
  signs.text('KANSAI INTERNATIONAL AIRPORT', [3176, 14, 1769], [120, 0, 0], [0, 7, 0]);
  const [tx, tz] = tower;
  b.box(tx, 35, tz, 19, 70, 19, '#d3d6da');
  b.box(tx, 74, tz, 36, 9, 36, '#27404a');
  b.box(tx, 80, tz, 39, 3, 39, '#e2e3df');
  const a: XY = [4781, 2547],
    c: XY = [5235, 5630];
  b.segment(a, c, 18, 33, 2, '#515966');
  b.segment(a, c, 10, 26, 3, '#758497');
  for (let j = 0; j < 40; j++) {
    const x = a[0] + (454 * j) / 40,
      z = a[1] + (3083 * j) / 40;
    b.box(x, 0, z, 26, 20, 8, '#969da5', 0.146);
    for (const side of [-1, 1]) b.box(x + side * 13, 14, z, 2, 8, 4, '#9eabb2');
  }
  b.place(scene);
  signs.place(scene);
  return bridges.animate;
}
