import * as T from 'three';
import { curtainWall, galleryRoof } from './materials';
import { jetways } from './jetbridge';
import { streetLights } from './illumination';
import type { Tower } from './operations';
import { kixSpots } from '../content/airports/kansai';
import { Instances, seeded, Signage, Surface, texture } from './geometry';
import { distance, lerp, tower, type Airport, type XY } from './itami';

interface KansaiLayout extends Airport {
  buildings: [number, XY[]][];
  roads: [number, XY[]][];
}

export async function loadLayout(): Promise<Airport> {
  const response = await fetch('./kix/airport.json');
  if (!response.ok) throw new Error('Kansai airport geometry unavailable');
  const data = (await response.json()) as KansaiLayout;
  data.edges ??= [];
  if (!data.hold?.length) data.hold = [[[887, 2210]], [[4355, 2210]]];
  data.bridge = Object.values(kixSpots).map(([, [x, z]]) => [
    [x - 23, 1763],
    [x - 23, 1781],
    [x - 6, z],
  ]);
  // Concrete apron pads along Terminal 1, International Cargo, and Terminal 2.
  data.apron.push(
    [
      [2210, 1770],
      [4140, 1770],
      [4140, 1936],
      [2210, 1936],
    ],
    [
      [840, 1785],
      [1860, 1785],
      [1860, 1936],
      [840, 1936],
    ],
  );
  return data;
}

function oceanMaterial(
  evening: boolean,
  rainy: boolean,
  seaTime: { value: number },
): T.MeshStandardMaterial {
  const mat = new T.MeshStandardMaterial({
    color: rainy ? '#274353' : evening ? '#1d445c' : '#1b5572',
    roughness: rainy ? 0.36 : 0.22,
    metalness: 0.18,
    envMapIntensity: evening ? 1.45 : 1.22,
  });
  mat.customProgramCacheKey = () =>
    'kix-ocean-' + (evening ? 'eve' : 'day') + (rainy ? '-rain' : '');
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, { seaTime });
    const vary = 'varying vec3 seaWorld; varying vec3 viewEast; varying vec3 viewSouth;\n';
    shader.vertexShader =
      vary +
      shader.vertexShader.replace(
        '#include <project_vertex>',
        `
        #include <project_vertex>
        seaWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;
        viewEast = normalize((viewMatrix * vec4(1.0, 0.0, 0.0, 0.0)).xyz);
        viewSouth = normalize((viewMatrix * vec4(0.0, 0.0, 1.0, 0.0)).xyz);
      `,
      );
    shader.fragmentShader =
      vary +
      'uniform float seaTime;\n' +
      shader.fragmentShader
        .replace(
          '#include <map_fragment>',
          `
          #include <map_fragment>
          vec2 p = seaWorld.xz;
          float d1 = length(max(abs(p - vec2(2650.0, 1950.0)) - vec2(2350.0, 680.0), 0.0));
          float d2 = length(max(abs(p - vec2(2150.0, 380.0)) - vec2(2520.0, 640.0), 0.0));
          float coastDist = min(d1, d2);
          float shallow = 1.0 - smoothstep(0.0, 620.0, coastDist);
          float swell = sin(p.x * 0.013 + p.y * 0.009 + seaTime * 0.55)
                      + 0.6 * sin(p.x * -0.021 + p.y * 0.027 - seaTime * 0.72);
          diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.92, 1.22, 1.18), shallow * 0.42);
          diffuseColor.rgb *= 0.96 + 0.04 * swell;
        `,
        )
        .replace(
          '#include <roughnessmap_fragment>',
          `
          #include <roughnessmap_fragment>
          float farFade = smoothstep(900.0, 18000.0, length(vViewPosition));
          roughnessFactor = mix(roughnessFactor, 0.54, farFade);
        `,
        )
        .replace(
          '#include <normal_fragment_maps>',
          `
          #include <normal_fragment_maps>
          float nearWave = 1.0 - smoothstep(600.0, 14000.0, length(vViewPosition));
          vec2 wp = seaWorld.xz;
          float wx = cos(wp.x * 0.075 + wp.y * 0.041 + seaTime * 1.35) * 0.032
                   + cos(wp.x * -0.16 + wp.y * 0.13 - seaTime * 1.85) * 0.018;
          float wz = sin(wp.x * 0.048 - wp.y * 0.083 + seaTime * 1.15) * 0.032
                   + sin(wp.x * 0.14 + wp.y * 0.19 - seaTime * 1.65) * 0.018;
          normal = normalize(normal + (viewEast * wx + viewSouth * wz) * nearWave);
        `,
        );
  };
  return mat;
}

// Apply the same runway-aligned projection as the OSM importer to each GSI atlas.
async function imagery(
  scene: T.Scene,
  zoom: number,
  islands: XY[][],
  evening: boolean,
  rainy: boolean,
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
  else surface.rect(2500, 4000, 48000, 48000, -7.6);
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
    mat.customProgramCacheKey = () => 'kix-region-atlas';
    mat.onBeforeCompile = (shader) => {
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <map_fragment>',
        `
        vec2 edge = min(vMapUv, 1.0 - vMapUv);
        float inside = smoothstep(0.0, 0.065, min(edge.x, edge.y));
        vec4 texel = texture2D(map, clamp(vMapUv, 0.001, 0.999));
        float luma = dot(texel.rgb, vec3(0.299, 0.587, 0.114));
        float blueness = texel.b - max(texel.r, texel.g * 0.88);
        // Let the 3D specular ocean show through open-bay water pixels while preserving mainland shores.
        float landMask = smoothstep(0.035, -0.015, blueness) * smoothstep(0.035, 0.115, luma);
        diffuseColor *= vec4(texel.rgb, texel.a * inside * landMask);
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
  const rainy = !!game.day.rain;
  const bridges = jetways(scene, game),
    structure = new Instances(),
    detail = new Instances(),
    glass = new Instances(),
    round = new Instances(),
    glow = new Instances(),
    signs = new Signage(),
    roof = new Surface(12),
    roads = new Surface();
  const random = seeded(918);
  const ivory = '#d9dcd9',
    fascia = '#cfd6db',
    steel = '#87919a',
    dark = '#39444e',
    ink = '#212d38';
  const warmLight = evening ? '#ffe09a' : '#d6e3ea';

  const seaTime = { value: 0 };
  const sea = new T.Mesh(
    new T.PlaneGeometry(96000, 96000, 1, 1),
    oceanMaterial(evening, rainy, seaTime),
  );
  sea.rotation.x = -Math.PI / 2;
  sea.position.y = -9;
  scene.add(sea);

  for (const zoom of [12, 16])
    void imagery(scene, zoom, layout.islands!, evening, rainy, refresh).catch((e: unknown) =>
      console.warn('GSI atlas', e),
    );

  // Island seawall coping, wave-dissipating rock berm, and corner marine beacons.
  for (const island of layout.islands!) {
    for (let i = 0; i < island.length; i++) {
      const a = island[i]!,
        c = island[(i + 1) % island.length]!;
      structure.segment(a, c, -3.2, 6.2, 6.3, '#898e8c');
      detail.segment(a, c, 0.12, 4.2, 0.52, '#c8cdca');
      detail.segment(a, c, -7.2, 13.5, 3.8, '#555b5a');
      if (distance(a, c) > 180)
        glow.box(a[0], 1.6, a[1], 0.65, 0.65, 0.65, evening ? '#ff9b3d' : '#d98a3c');
    }
  }

  for (const [width, path] of layout.roads) roads.ribbon(path, width, -0.17);
  roads.place(scene, new T.MeshStandardMaterial({ color: '#616466', roughness: 0.9 }));

  const acUnit = (x: number, h: number, z: number, w: number, d: number): void => {
    structure.box(x, h + 0.22, z, w + 0.5, 0.44, d + 0.5, dark);
    detail.box(x, h + 0.98, z, w, 1.45, d, fascia);
    for (let k = -w * 0.36; k <= w * 0.38; k += 1.45)
      round.box(x + k, h + 1.76, z, 1.04, 0.12, 1.04, ink);
  };

  function facadeWall(poly: XY[], height: number, prominent = false): void {
    roof.polygon(poly, height);
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i]!,
        c = poly[(i + 1) % poly.length]!,
        l = distance(a, c);
      if (l < 0.5) continue;
      const angle = Math.atan2(a[1] - c[1], a[0] - c[0]);
      structure.segment(a, c, 2.2, 0.65, 4.6, '#a5abaf', 0.3);
      glass.segment(a, c, (height + 3.8) / 2, 0.48, Math.max(2.4, height - 4.4), '#577382', 0.18);
      structure.segment(a, c, 4.6, 1.45, 1.15, ivory, 0.7);
      structure.segment(a, c, height - 0.75, 1.5, 1.5, fascia, 0.85);
      detail.segment(a, c, height + 0.08, 1.85, 0.24, '#ecefed', 0.95);
      if (prominent && l > 6) {
        const n = Math.ceil(l / 4.2);
        for (let j = 0; j < n; j++) {
          const [mx, mz] = lerp(a, c, j / n);
          detail.box(mx, height * 0.52, mz, 0.24, height - 4.5, 1.1, steel, angle);
          if (evening && random() < 0.46) {
            const [lx, lz] = lerp(a, c, (j + 0.5) / n);
            glow.box(
              lx,
              5.8 + random() * Math.max(2, height - 9),
              lz,
              Math.min(3.2, l / n - 0.5),
              0.22,
              0.5,
              warmLight,
              angle,
            );
          }
        }
      }
    }
  }

  for (const [height, poly] of layout.buildings) facadeWall(poly, height, height >= 16);
  layout.terminal.forEach((poly, i) =>
    facadeWall(poly, i === 0 ? 15.2 : i === 1 ? 31 : 12.4, true),
  );
  roof.place(scene, galleryRoof());

  // Renzo Piano Terminal 1: 1.7 km stainless-titanium airfoil wing roof and structural ribs.
  const canopy = new Surface();
  for (let i = 0; i < 144; i++) {
    const x = 2310 + i * 12,
      center = Math.abs(x - 3176) < 174;
    const z0 = center ? 1598 : 1724,
      span = center ? 174 : 48;
    const height = (t: number): number =>
      15.4 +
      (center ? 21.5 : 3.4 + 7.2 * Math.cos((x - 3176) / 620)) * Math.sin(Math.PI * t) +
      (center ? 4.2 : 0);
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
      detail.box(x - 5.9, rib + 0.36, (z + z2) / 2, 0.34, 0.68, z2 - z + 0.12, '#8b959e');
    }
    if (center) {
      glass.box(x, 11.5, 1682, 12, 22, 162, '#5a7584');
      if (evening && i % 2 === 0) glow.box(x, 14.5, 1766, 9.8, 0.38, 1.4, '#ffe5a8');
    }
    glass.box(x, 8.2, 1767.5, 12, 16.2, 2.2, '#5a7584');
    detail.box(x, 8.2, 1768.8, 0.44, 16.2, 0.85, '#e2e7e9');
    structure.box(x, 6.1, 1768.6, 12, 0.48, 1.2, '#e1e6e7');
    if (evening && i % 3 === 0) glow.box(x, 9.8, 1766.4, 8.5, 0.28, 0.8, '#ffdf98');
  }
  canopy.place(
    scene,
    new T.MeshStandardMaterial({
      color: '#dce4e9',
      metalness: 0.36,
      roughness: 0.42,
      side: T.DoubleSide,
    }),
  );

  // Landside elevated departure viaduct & drop-off canopy along T1 central block, plus station skywalks.
  structure.box(3176, 8.8, 1584, 380, 1.25, 16, ivory);
  detail.box(3176, 13.6, 1591, 348, 0.55, 9.5, fascia);
  for (let x = 2996; x <= 3356; x += 24) {
    round.box(x, 4.1, 1584, 1.45, 8.2, 1.45, steel);
    detail.box(x, 11.2, 1593, 0.35, 4.8, 0.35, steel);
  }
  // Kansai-Airport Station concourse roof & twin enclosed pedestrian skybridges to T1 and Aeroplaza.
  structure.box(3185, 15.8, 1516, 236, 2.2, 34, fascia);
  glass.box(3185, 11.2, 1516, 230, 7.6, 31, '#587483');
  for (const sx of [3128, 3238]) {
    structure.box(sx, 11.4, 1558, 11.5, 4.4, 72, ivory);
    glass.box(sx, 11.6, 1558, 11.8, 2.4, 70, '#5a7584');
    structure.box(sx, 11.4, 1472, 11.5, 4.4, 62, ivory);
    glass.box(sx, 11.6, 1472, 11.8, 2.4, 60, '#5a7584');
  }
  for (let j = 0; j < 7; j++) acUnit(3115 + j * 22, 31.1, 1408, 11, 4.5);

  // Wing Mover (automated people-mover trams inside T1 North & South airside wings).
  const wingShuttles = [-1, 1].map((side) => {
    const tram = new T.Group(),
      cars = new Instances();
    for (let c = -1; c <= 1; c++) {
      cars.box(c * 8.8, 0, 0, 8.1, 2.65, 2.5, '#eef2f3');
      cars.box(c * 8.8, 0.25, 0, 8.18, 1.05, 2.56, '#23384a');
      cars.box(c * 8.8, -0.78, 0, 8.2, 0.34, 2.58, side < 0 ? '#1e74c5' : '#0f9b8e');
    }
    cars.place(tram);
    tram.position.set(3176 + side * 480, 10.6, 1756);
    scene.add(tram);
    return { tram, base: side < 0 ? 2365 : 3375, span: 615, phase: side < 0 ? 0 : 1.7 };
  });

  // T1 Boarding Bridges, rotundas, gate numbers, and parked stand fixtures.
  for (const [id, [, [x, z]]] of Object.entries(kixSpots)) {
    const ox = x - 23;
    structure.box(ox, 5.55, 1772, 3.85, 3.35, 19, ivory);
    glass.box(ox, 5.65, 1772, 3.95, 1.28, 18.6, '#587483');
    round.box(ox, 2.0, 1781, 1.65, 4.2, 1.65, steel);
    round.box(ox, 5.6, 1781, 5.4, 3.85, 5.4, fascia);
    round.box(ox, 7.65, 1781, 5.7, 0.28, 5.7, dark);
    if (game.planes.some((p) => p.spot === +id))
      bridges.connect(
        [
          [ox, 1781],
          [x - 6, z],
        ],
        +id,
      );
    else {
      structure.box(ox + 5.2, 5.48, 1788.5, 3.55, 3.2, 16.2, '#c8d0d5', 0.68);
      glass.box(ox + 5.2, 5.62, 1788.5, 3.64, 1.18, 15.6, '#53707e', 0.68);
      round.box(ox + 10.1, 5.44, 1794.6, 4.3, 3.5, 4.3, '#aeb5ba');
      detail.box(ox + 8.6, 2.3, 1792.8, 1.2, 3.9, 1.3, steel, 0.68);
    }
    signs.text(id, [ox, 11.2, 1769.4], [6.8, 0, 0], [0, 4.8, 0], '#ffce53', '#16212c', true);
  }
  signs.text(
    'KANSAI INTERNATIONAL AIRPORT',
    [3176, 28.4, 1769.6],
    [136, 0, 0],
    [0, 7.4, 0],
    '#f8fafc',
    '#1b2a3a',
  );

  // Terminal 2 (Island 2 LCC Terminal) covered boarding walkways & signage.
  for (let k = 0; k < 5; k++) {
    const wx = 2335 + k * 74;
    structure.box(wx, 4.6, 562, 6.2, 4.2, 36, ivory);
    detail.box(wx, 6.9, 562, 7.4, 0.45, 38, steel);
    if (evening) glow.box(wx, 5.2, 544, 4.6, 0.3, 0.8, warmLight);
  }
  signs.text('TERMINAL 2', [2520, 14.6, 577], [-46, 0, 0], [0, 4.6, 0], '#f8fafc', '#183247');

  // Widebody Maintenance Hangars & Coast Guard Air Station hangar on Island 1.
  function hangar(
    x: number,
    z: number,
    width: number,
    depth: number,
    height: number,
    open: boolean,
    facingNorth = true,
  ): void {
    const dir = facingNorth ? 1 : -1;
    structure.box(x, height + 0.4, z, width + 3, 1.6, depth + 3, steel);
    structure.box(x, height * 0.5, z - dir * depth * 0.22, width, height, depth * 0.56, ivory);
    for (const f of [-1, 1])
      structure.box(x + f * (width * 0.5 - 1.4), height * 0.5, z, 2.8, height, depth, ivory);
    const doorZ = z + dir * depth * 0.5;
    structure.box(
      x,
      height * 0.5,
      doorZ - (open ? dir * 9 : 0),
      width - 4,
      height - 0.6,
      0.55,
      open ? '#1f2a33' : '#96a1a8',
    );
    glass.box(x, height - 3.2, doorZ + dir * 0.35, width - 6, 2.6, 0.32, '#4a6270');
    if (open && evening)
      glow.box(x, height - 2.4, doorZ - dir * 5, width - 12, 0.45, 3.2, '#fff0c2');
    for (let j = -width * 0.44; j <= width * 0.44; j += 6)
      detail.box(x + j, height + 1.35, z, 0.38, 0.95, depth + 1.5, fascia);
  }
  hangar(1815, 1795, 118, 92, 29, true, true);
  hangar(1965, 1795, 108, 88, 27, false, true);
  hangar(4532, 2028, 56, 44, 15, true, true);

  // Kansai Airport Observation Hall "Sky View" (at [4555, 1943], overlooking Runway 06R/24L).
  structure.box(4555, 9.5, 1943, 88, 19, 34, ivory);
  glass.box(4555, 11.2, 1959.8, 84, 13.5, 1.4, '#547384');
  structure.box(4545, 21.2, 1952, 64, 4.4, 24, fascia);
  detail.box(4545, 23.6, 1956, 68, 0.45, 28, '#c6b199');
  // Glass skybridge between Sky View Main Hall and Entrance Hall, plus rooftop glass railings.
  structure.box(4555, 13.5, 1906, 11, 4.2, 44, fascia);
  glass.box(4555, 13.7, 1906, 11.4, 2.3, 42, '#5a7685');
  detail.box(4545, 24.4, 1970, 68, 1.15, 0.25, '#8fa6b5');
  for (let k = -30; k <= 30; k += 6) {
    detail.box(4545 + k, 24.4, 1970, 0.18, 1.2, 0.28, dark);
    if (evening && Math.abs(k) % 12 === 0)
      glow.box(4545 + k, 23.9, 1966, 2.8, 0.22, 0.6, warmLight);
  }
  signs.text('SKY VIEW', [4545, 21.6, 1964.4], [28, 0, 0], [0, 3.8, 0], '#fff3c4', '#1a2c3d');

  // Kansai International Airport Control Tower (86m twin-shaft braced mega-frame + 360° VCR cab).
  const [tx, tz] = tower;
  structure.box(tx, 5.5, tz + 14, 44, 11, 28, ivory);
  glass.box(tx, 6.4, tz + 14, 44.4, 6.2, 28.4, '#526d7c');
  // Central elevator/equipment core and twin external white support columns.
  structure.box(tx, 36, tz, 9.6, 72, 10.4, '#cfd5da');
  glass.box(tx, 36, tz + 5.3, 3.6, 62, 0.4, '#3c5563');
  for (const side of [-1, 1]) {
    structure.box(tx + side * 11.8, 37.5, tz, 4.6, 75, 5.4, '#eaeeef');
    for (const f of [-1, 1]) detail.box(tx + side * 8.4, 36, tz + f * 2.1, 6.8, 0.65, 0.65, steel);
  }
  for (let levelY = 12; levelY <= 66; levelY += 9) {
    structure.box(tx, levelY, tz, 27.6, 1.45, 6.2, '#e2e7e9');
    detail.box(tx, levelY - 4.2, tz, 22, 0.48, 4.2, steel, 0.24);
  }
  // Technical sub-cab levels and flared octagonal control cab.
  structure.box(tx, 70.5, tz, 22.5, 5.4, 18.5, '#5b6670');
  structure.box(tx, 74.0, tz, 27.5, 1.6, 23.5, ivory);
  const towerCab = (
    y: number,
    rTop: number,
    rBottom: number,
    h: number,
    color: string,
    metal = 0.34,
    rough = 0.2,
  ): void => {
    const mesh = new T.Mesh(
      new T.CylinderGeometry(rTop, rBottom, h, 12),
      new T.MeshStandardMaterial({ color, metalness: metal, roughness: rough }),
    );
    mesh.position.set(tx, y, tz);
    mesh.rotation.y = Math.PI / 12;
    mesh.castShadow = true;
    scene.add(mesh);
  };
  towerCab(77.4, 13.8, 11.4, 5.2, evening ? '#253d4c' : '#1b313f', 0.45, 0.16);
  towerCab(80.4, 14.8, 14.2, 0.95, '#dde2e5', 0.2, 0.55);
  towerCab(81.5, 10.6, 13.4, 1.25, '#8b959d', 0.25, 0.5);
  for (let j = 0; j < 12; j++) {
    const ang = ((j + 0.5) * Math.PI) / 6,
      dx = Math.cos(ang),
      dz = Math.sin(ang);
    const mullion = new T.Mesh(
      new T.CylinderGeometry(0.11, 0.11, 5.5, 6),
      new T.MeshStandardMaterial({ color: dark }),
    );
    mullion.position.set(tx + 12.55 * dx, 77.4, tz + 12.55 * dz);
    mullion.quaternion.setFromUnitVectors(
      new T.Vector3(0, 1, 0),
      new T.Vector3(2.3 * dx, 5.2, 2.3 * dz).normalize(),
    );
    scene.add(mullion);
    if (j % 3 === 0) round.box(tx + 5.2 * dx, 84.8, tz + 5.2 * dz, 0.12, 5.8, 0.12, '#aeb5ba');
  }
  // Rooftop ASDE radar pedestal, rotating scanner bar, and red obstruction beacons.
  round.box(tx, 83.2, tz, 3.6, 2.4, 3.6, ivory);
  const radarScanner = new T.Mesh(
    new T.BoxGeometry(5.2, 0.55, 0.68),
    new T.MeshStandardMaterial({ color: '#f2f5f7', roughness: 0.35 }),
  );
  radarScanner.position.set(tx, 85.0, tz);
  scene.add(radarScanner);
  for (const side of [-1, 1]) glow.box(tx + side * 12.2, 81.2, tz, 0.58, 0.58, 0.58, '#ff381c');
  glow.box(tx, 88.0, tz, 0.62, 0.62, 0.62, '#ff381c');

  // Sky Gate Bridge R (full 3.75 km double-deck steel truss bridge to Rinku Town shore).
  const bridgeStart: XY = [4781, 2547],
    bridgeEnd: XY = [5358, 6479];
  const bridgeAngle = Math.atan2(bridgeStart[1] - bridgeEnd[1], bridgeStart[0] - bridgeEnd[0]);
  const pierYaw = Math.atan2(bridgeEnd[0] - bridgeStart[0], bridgeEnd[1] - bridgeStart[1]);
  structure.segment(bridgeStart, bridgeEnd, 21.6, 29, 1.5, '#59626e');
  detail.segment(bridgeStart, bridgeEnd, 22.6, 29.8, 0.65, '#99a3ad');
  structure.segment(bridgeStart, bridgeEnd, 14.8, 17, 1.4, '#6d7b8c');
  for (const side of [-1, 1]) {
    const off: XY = [side * 10.5, -side * 1.5];
    detail.segment(
      [bridgeStart[0] + off[0], bridgeStart[1] + off[1]],
      [bridgeEnd[0] + off[0], bridgeEnd[1] + off[1]],
      18.2,
      0.85,
      6.6,
      '#8d9ba6',
    );
  }
  const spansCount = 46;
  for (let j = 0; j <= spansCount; j++) {
    const f = j / spansCount;
    const [bx, bz] = lerp(bridgeStart, bridgeEnd, f);
    if (j < spansCount) {
      structure.box(bx, 4.2, bz, 26, 22, 5.8, '#9aa2aa', pierYaw);
      structure.box(bx, -5.2, bz, 30, 8.2, 9.2, '#7a828a', pierYaw);
      for (const side of [-1, 1]) {
        detail.box(bx + side * 14.2, 26.5, bz, 0.28, 7.8, 0.28, steel);
        if (evening && j % 2 === 0)
          glow.box(bx + side * 13.5, 30.2, bz, 1.2, 0.35, 0.8, '#ffe0a3', bridgeAngle);
      }
    }
  }

  // Animated 6-car Airport Limited Express train along the OSM rail viaduct & Sky Gate Bridge R.
  const railWaypoints: [number, number, number][] = [
    [3080, 11.6, 1512],
    [3275, 11.6, 1510],
    [3530, 11.8, 1462],
    [3888, 12.6, 1352],
    [4195, 13.6, 1495],
    [4495, 14.6, 1895],
    [4781, 15.6, 2547],
    [4973, 15.6, 3855],
    [5166, 15.6, 5170],
    [5358, 15.6, 6479],
  ];
  for (let j = 1; j < 7; j++) {
    const a: XY = [railWaypoints[j - 1]![0], railWaypoints[j - 1]![2]],
      c: XY = [railWaypoints[j]![0], railWaypoints[j]![2]],
      ym = (railWaypoints[j - 1]![1] + railWaypoints[j]![1]) * 0.5;
    structure.segment(a, c, ym - 1.3, 9.2, 1.6, '#9da4aa', 0.8);
    const piers = Math.max(2, Math.ceil(distance(a, c) / 48));
    for (let k = 0; k < piers; k++) {
      const [px, pz] = lerp(a, c, k / piers);
      round.box(px, (ym - 1.8) * 0.5, pz, 1.8, ym - 1.2, 1.8, fascia);
    }
  }
  const railCurve = new T.CatmullRomCurve3(
    railWaypoints.map(([rx, ry, rz]) => new T.Vector3(rx, ry, rz)),
  );
  const railLength = railCurve.getLength();
  const expressCars = Array.from({ length: 6 }, (_, i) => {
    const car = new Instances(),
      group = new T.Group();
    car.box(0, 1.55, 0, 19.6, 3.25, 2.92, '#f1f4f6');
    car.box(0, 1.85, 0, 18.8, 1.15, 2.98, '#1e3042');
    car.box(0, 0.72, 0, 19.68, 0.42, 2.96, '#1a5fb4');
    car.box(0, 1.02, 0, 19.66, 0.16, 2.96, '#e5a50a');
    car.box(0, 3.32, 0, 13.5, 0.42, 1.75, steel);
    if (i === 0 || i === 5) car.box(i === 0 ? 9.85 : -9.85, 1.48, 0, 0.45, 2.4, 2.82, '#22364a');
    if (evening) car.box(0, 1.85, 0, 17.6, 0.72, 3.01, '#ffe7a8');
    car.place(group);
    scene.add(group);
    return group;
  });

  // Rinku Town Mainland Skyline: 256m Rinku Gate Tower Building, 85m Ferris Wheel, and coastal city.
  const [gx, gz] = [5475, 6855];
  for (const [h0, h1, w] of [
    [0, 108, 54],
    [108, 188, 44],
    [188, 246, 34],
    [246, 256, 22],
  ] as const) {
    const cy = (h0 + h1) * 0.5,
      ch = h1 - h0;
    structure.box(gx, cy, gz, w, ch, w * 0.78, '#8fa4b8', 0.2);
    glass.box(gx, cy, gz, w + 0.6, ch - 2, w * 0.78 + 0.6, '#4b6c82', 0.2);
    detail.box(gx, h1, gz, w + 1.4, 1.2, w * 0.78 + 1.4, '#cfd8e0', 0.2);
  }
  for (const side of [-1, 1]) glow.box(gx + side * 9, 258, gz, 1.4, 1.4, 1.4, '#ff3518');

  // Rinku Ferris Wheel ("Rinku no Hoshi", 85m diameter).
  const [wx, wz] = [4853, 6879];
  for (const side of [-1, 1]) {
    detail.box(wx + side * 14, 23, wz - 5, 2.2, 48, 2.2, ivory, 0.15);
    detail.box(wx + side * 14, 23, wz + 5, 2.2, 48, 2.2, ivory, 0.15);
  }
  const wheelRing = new T.Mesh(
    new T.TorusGeometry(37, 1.35, 8, 28),
    new T.MeshStandardMaterial({
      color: evening ? '#7ce8ff' : '#d8e3e8',
      emissive: evening ? '#2aa8c8' : '#000000',
      roughness: 0.4,
    }),
  );
  wheelRing.position.set(wx, 46, wz);
  wheelRing.rotation.y = 0.22;
  scene.add(wheelRing);

  const mainlandBlocks: [number, number, number, number, number][] = [];
  for (let i = 0; i < 68; i++) {
    const mx = 2200 + random() * 6400,
      mz = 6560 + random() * 1650;
    const mw = 28 + random() * 58,
      md = 24 + random() * 52,
      mh = Math.abs(mx - 5350) < 900 && mz < 7300 ? 28 + random() * 76 : 12 + random() * 34;
    structure.box(mx, mh * 0.5 - 4, mz, mw, mh, md, i % 3 === 0 ? '#9aa5b1' : '#b7bec4', 0.2);
    if (mh > 26) glass.box(mx, mh * 0.52 - 4, mz, mw + 0.4, mh - 5, md + 0.4, '#4e687a', 0.2);
    mainlandBlocks.push([mx, mz, mw, md, mh]);
  }
  if (evening) streetLights(scene, mainlandBlocks);

  // Osaka Bay cargo container ships & tanker cruising offshore.
  function cargoShip(sx: number, sz: number, yaw: number, length: number, tanker = false): void {
    const c = Math.cos(yaw),
      s = Math.sin(yaw);
    const put = (
      lx: number,
      y: number,
      lz: number,
      w: number,
      h: number,
      d: number,
      col: string,
    ): void => structure.box(sx + lx * c + lz * s, y, sz - lx * s + lz * c, w, h, d, col, yaw);
    put(0, -5.2, 0, length * 0.16, 7.8, length, '#283644');
    put(0, -7.8, 0, length * 0.155, 2.6, length * 0.98, '#8d2d28');
    put(0, 3.6, length * 0.34, length * 0.13, 10.5, length * 0.13, '#eaeeef');
    put(0, 9.6, length * 0.34, length * 0.14, 2.4, length * 0.08, '#203240');
    put(0, 12.2, length * 0.37, length * 0.04, 5.2, length * 0.05, '#d14a28');
    const stackPalette = ['#c0392b', '#1f618d', '#117a65', '#b9770e', '#7d8a94'];
    if (tanker) {
      put(0, -0.4, -length * 0.08, length * 0.13, 3.2, length * 0.68, '#73828c');
    } else {
      for (let row = -3; row <= 2; row++)
        put(
          0,
          1.4,
          row * length * 0.11 - length * 0.08,
          length * 0.135,
          5.6,
          length * 0.095,
          stackPalette[(row + 4) % stackPalette.length]!,
        );
    }
    if (evening) {
      glow.box(sx + length * 0.34 * s, 11.2, sz + length * 0.34 * c, 2.4, 1.2, 2.4, '#ffe59e', yaw);
      glow.box(sx - length * 0.46 * s, 1.5, sz - length * 0.46 * c, 1.4, 1.4, 1.4, '#ff3b22', yaw);
    }
  }
  cargoShip(-2150, -1680, 0.42, 235, false);
  cargoShip(1950, -2850, -1.12, 195, true);
  cargoShip(6650, 1150, 2.65, 168, false);

  structure.place(scene);
  detail.place(scene, new T.MeshStandardMaterial({ roughness: 0.58 }), false);
  glass.place(scene, curtainWall(evening));
  round.place(
    scene,
    new T.MeshStandardMaterial({ roughness: 0.62 }),
    true,
    new T.CylinderGeometry(0.5, 0.5, 1, 10),
  );
  glow.place(scene, new T.MeshBasicMaterial({ toneMapped: false }), false);
  signs.place(scene);

  return (t: number) => {
    seaTime.value = t;
    bridges.animate(t);
    radarScanner.rotation.y = t * 1.45;
    for (const s of wingShuttles) {
      const f = 0.5 - 0.5 * Math.cos(t / 22 + s.phase);
      s.tram.position.x = s.base + s.span * f;
    }
    const u = 0.07 + 0.84 * (0.5 - 0.5 * Math.cos(t / 48));
    expressCars.forEach((car, i) => {
      const at = Math.max(0.002, Math.min(0.998, u - (i * 20.4) / railLength));
      car.position.copy(railCurve.getPointAt(at));
      const dir = railCurve.getTangentAt(at);
      car.rotation.set(0, Math.atan2(-dir.z, dir.x), 0);
    });
  };
}
