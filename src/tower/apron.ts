import { kix, fuk, designator } from '../content/airports/kansai';
import * as T from 'three';
import { verge, turfDetail } from './materials';
import { Instances, seeded, Signage, Surface, texture } from './geometry';

import { distance, lerp, runways, signs, spots, strips, type Airport, type XY } from './itami';
import type { WetField } from './rain';
import type { Quality } from './interface';

// Soft contact darkening for objects below the resolution of the sun's shadow map.
export function groundShade(): T.Mesh<T.PlaneGeometry, T.MeshBasicMaterial> {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d')!;
  const fade = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  fade.addColorStop(0, '#fff');
  fade.addColorStop(0.45, '#ffffff88');
  fade.addColorStop(1, '#ffffff00');
  g.fillStyle = fade;
  g.fillRect(0, 0, 128, 128);
  const m = new T.Mesh(
    new T.PlaneGeometry(1, 1),
    new T.MeshBasicMaterial({
      map: new T.CanvasTexture(c),
      color: '#161c29',
      transparent: true,
      depthWrite: false,
      opacity: 0.45,
    }),
  );
  m.rotation.x = -Math.PI / 2;
  return m;
}

// Roughness and scratches are sampled at physical scale. The larger panels and tar
// seams remain registered to the same slab as the camera moves along the apron.
function pavement(
  name: string,
  color: string,
  quality: Quality,
  slabs = false,
): T.MeshStandardMaterial {
  const loader = new T.TextureLoader();
  function load(ext: string): T.Texture {
    const t = loader.load('./environment/' + name + '_' + ext + '.jpg');
    t.wrapS = t.wrapT = T.RepeatWrapping;
    t.anisotropy = quality === 'lite' ? 2 : 8;
    if (ext === 'diff') t.colorSpace = T.SRGBColorSpace;
    return t;
  }
  const m = new T.MeshStandardMaterial({ map: load('diff'), color, roughness: 0.9 });
  if (quality !== 'lite') {
    m.normalMap = load('nor_gl');
    m.normalScale.setScalar(slabs ? 0.085 : 0.19);
  }
  if (name === 'worn_asphalt') {
    m.onBeforeCompile = (shader) => {
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <map_fragment>',
        `
      #include <map_fragment>
      float tone=dot(diffuseColor.rgb,vec3(.196,.726,.078));
      // Successive asphalt lifts, aggregate and weathering. Keep the macro variation
      // in metre space so there is no visible row of identical texture tiles.
      float washes=texture2D(map,vMapUv*.176+vec2(.42,.55)).r;
      float age=texture2D(map,mat2(.57,.39,-.39,.57)*vMapUv).g;
      float seams=fract(vMapUv.x*0.51+.002*sin(vMapUv.y*1.7));
      float joint=1.-smoothstep(.0009,.002+min(.006,fwidth(vMapUv.x)),min(seams,1.-seams));
      vec3 road=vec3(.044,.049,.056)+.90*tone;
      diffuseColor.rgb=road*clamp(.73+1.34*washes+.98*age-.24*joint,.66,1.34);
     `,
      );
    };
  }
  if (slabs) {
    m.onBeforeCompile = (shader) => {
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <map_fragment>',
        `
    #include <map_fragment>
    float luminance=dot(diffuseColor.rgb,vec3(.2126,.7152,.0722));
    diffuseColor.rgb=vec3(.268,.261,.251)+luminance*.43;
    vec2 q = vMapUv*4.;
    vec2 dist = abs(fract(q + 0.5) - 0.5);
    float seam = min(dist.x,dist.y);
    float panel = fract(sin(dot(floor(q),vec2(12.9898,78.233))) * 4375.3);
    float filler=1.-smoothstep(.002,.005+min(fwidth(seam),.04),seam);
    float stain=1.-smoothstep(0.,.067,seam);
    diffuseColor.rgb*=1.0+.065*panel-.08*stain-.38*filler;
   `,
      );
    };
  }
  return m;
}

/** Irregular overlapping bands left by different main gear tracks. Both
 * directions use the identical atlas, with U spanning the wheel tracks. */
function tyrePaths(paths: Surface, scene: T.Scene): void {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 1024;
  const c = canvas.getContext('2d')!;
  const r = seeded(317);
  for (let i = 0; i < 790; i++) {
    const x = 128 + (r() > 0.5 ? 1 : -1) * (29 + 38 * (r() + r()) * 0.5);
    const width = 1.2 + r() * 6;
    const y = r() * 1024;
    const length = 54 + 640 * r();
    for (const v of [y, y - 1024]) {
      const streak = c.createLinearGradient(0, v, 0, v + length);
      streak.addColorStop(0, '#18161900');
      streak.addColorStop(0.24, '#1a192218');
      streak.addColorStop(1, '#18161900');
      c.fillStyle = streak;
      c.fillRect(x, v, width, length);
    }
  }
  const map = texture(canvas);
  map.wrapT = T.RepeatWrapping;
  paths.place(
    scene,
    new T.MeshBasicMaterial({
      map,
      transparent: true,
      opacity: 0.25,
      depthWrite: false,
    }),
    false,
  );
}

function rubber(): T.MeshBasicMaterial {
  const canvas = document.createElement('canvas');
  canvas.width = 2048;
  canvas.height = 256;
  const c = canvas.getContext('2d')!,
    r = seeded(401);
  for (let i = 0; i < 3700; i++) {
    const x = r() * r() * 740,
      y = 128 + (r() < 0.5 ? -1 : 1) * (11 + 16 * r() + 10 * (r() - 0.5));
    const w = 44 + r() * 800;
    const g = c.createLinearGradient(x, y, x + w, y);
    g.addColorStop(0, '#12131400');
    g.addColorStop(0.07, '#16161773');
    g.addColorStop(1, '#16171900');
    c.fillStyle = g;
    c.globalAlpha = 0.25 * r();
    c.fillRect(x, y, w, r() * 2 + 0.35);
  }
  return new T.MeshBasicMaterial({
    map: texture(canvas),
    transparent: true,
    opacity: 0.74,
    depthWrite: false,
  });
}
// Optional last two fields describe a PAPI projector's direction and slope.
type LightStation = [number, number, number, string, number?, number?];
function lights(scene: T.Scene, stations: LightStation[], evening: boolean, wet: boolean): void {
  const p: number[] = [],
    rgb: number[] = [],
    sector: number[] = [];
  const color = new T.Color();
  for (const [x, y, z, c, side = 0, angle = 0] of stations) {
    p.push(x, y, z);
    sector.push(side, Math.tan(T.MathUtils.degToRad(angle)));
    color.set(c).multiplyScalar(evening ? 3 : wet ? 1.68 : 1.5);
    rgb.push(color.r, color.g, color.b);
  }
  const geo = new T.BufferGeometry();
  geo.setAttribute('position', new T.Float32BufferAttribute(p, 3));
  geo.setAttribute('color', new T.Float32BufferAttribute(rgb, 3));
  geo.setAttribute('sector', new T.Float32BufferAttribute(sector, 2));
  const mat = new T.PointsMaterial({
    size: evening ? 7.6 : wet ? 4.2 : 1.95,
    toneMapped: false,
    sizeAttenuation: false,
    vertexColors: true,
    transparent: true,
    opacity: evening ? 0.93 : 0.76,
    depthWrite: false,
    blending: T.AdditiveBlending,
  });
  mat.onBeforeCompile = (shader) => {
    // The four indicators change independently with the actual camera, including
    // during replay. Don't show the beam from the back or from the control tower.
    shader.vertexShader =
      'attribute vec2 sector;\n' +
      shader.vertexShader.replace(
        'gl_PointSize = size;',
        `
      gl_PointSize = size;
      if (sector.x!=0.) {
        vec3 ray=cameraPosition-position;
        float d=-ray.x*sector.x;
        float visible=1.-smoothstep(.23,.34,abs(ray.z)/max(d,.001));
        float slope=ray.y/max(d,.001);
        float white=smoothstep(sector.y-.00045,sector.y+.00045,slope);
        if (d<1. || visible<.01) gl_Position=vec4(-2.,2.,2.,1.);
        vColor.rgb=visible*mix(vec3(3.,.005,.001),vec3(3.,2.77,2.35),white);
        gl_PointSize=max(size,6.)*clamp(1.63-d*.00024,.51,1.6);
      }
    `,
      );
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <opaque_fragment>',
      `
   float radius=length(gl_PointCoord-.5);
   diffuseColor.a*=.76*(1.-smoothstep(.035,.154,radius))+.3*(1.-smoothstep(.015,.485,radius));
   #include <opaque_fragment>
  `,
    );
  };
  scene.add(new T.Points(geo, mat));
}

export function airfield(
  scene: T.Scene,
  data: Airport,
  quality: Quality,
  evening: boolean,
  wet?: WetField,
): void {
  const asphalt = pavement('worn_asphalt', '#bfc1c7', quality);
  const concrete = pavement('concrete_floor_02', '#e4e2dd', quality, true);
  wet?.surface(asphalt);
  wet?.surface(concrete, true);
  const shoulder = new Surface(20),
    taxi = new Surface(14),
    slabs = new Surface(26),
    strip = new Surface(17),
    grass = new Surface(37);
  const white = new Surface(),
    black = new Surface(),
    yellow = new Surface(),
    red = new Surface();
  const posts = new Instances(),
    prints = new Signage();
  const bulbs: LightStation[] = [];
  const rng = seeded(503);
  const scorch = rubber();
  const marks = new Surface(46);
  // At aerodrome elevation, graded strips cover stale paint and parked aircraft in the orthophoto.
  const outline: XY[] = [
    [-37, -97],
    [3030, -97],
    [3145, -71],
    [3194, 130],
    [3432, 208],
    [3462, 387],
    [3395, 467],
    [3317, 487],
    [1454, 491],
    [1260, 315],
    [934, 247],
    [-19, 246],
    [-94, 155],
    [-96, -60],
  ];
  if (kix || fuk) for (const island of data.islands!) grass.polygon(island, -0.26);
  else grass.polygon(outline, -0.26);
  const turf = pavement('aerial_grass_rock', '#a6c38e', quality);
  if (quality !== 'lite') turfDetail(turf);
  const turfMesh = grass.place(scene, turf);
  if ((kix || fuk) && turfMesh) turfMesh.name = kix ? 'kix-turf' : 'fuk-turf';
  if (!kix && !fuk) verge(scene, outline, turf, 37);
  // Service lanes continue underneath the piers, beyond the edge of the parking polygon.
  if (!kix && !fuk) slabs.rect(2133, 683, 888, 228, -0.145);
  if (!kix && !fuk) slabs.rect(2686, 692, 345, 318, -0.145);
  for (const p of data.apron) slabs.polygon(p, -0.12);
  for (const path of data.edges) {
    for (const stripe of [-0.165, 0.165]) yellow.ribbon(path, 0.155, -0.043, stripe);
  }
  for (const [ref, p] of data.taxi) {
    const width =
      ref.startsWith('R') || ref.startsWith('S') ? 17 : ref === 'A1' || ref === 'A2' ? 26 : 24;
    shoulder.ribbon(p, width + 9, -0.2);
    taxi.ribbon(p, width, -0.136);
    if (quality !== 'lite') marks.ribbon(p, Math.min(width - 1, 18), -0.096, 0, true);
    black.ribbon(p, 0.39, -0.046);
    yellow.ribbon(p, 0.205, -0.032);
    for (let j = 1; j < p.length; j++) {
      const a = p[j - 1]!,
        b = p[j]!,
        l = distance(a, b);
      if (l < 8 || (!ref && l < 50)) continue;
      for (let k = 0; k < l; k += 29) {
        const [x, z] = lerp(a, b, k / l);
        if (
          kix
            ? Math.abs(z) < 34 || Math.abs(z - 2300) < 34
            : fuk
              ? Math.abs(z) < 34 || Math.abs(z - 210.3) < 34
              : Math.abs(z) < 34 || (x >= 1485 && Math.abs(z - 308) < 26) || z > 473
        )
          continue;
        bulbs.push([x, 0.05, z, '#45ff9a']);
        if (l < 45 && k === 0) continue;
        for (const side of [-1, 1]) {
          const xx = x + ((b[1] - a[1]) / l) * (width * 0.5 + 1.2) * side,
            zz = z - ((b[0] - a[0]) / l) * (width * 0.5 + 1.2) * side;
          if (
            kix
              ? Math.abs(zz - 2300) < 32 || Math.abs(zz) < 32
              : fuk
                ? Math.abs(zz - 210.3) < 32 || Math.abs(zz) < 32
                : zz > 430 || Math.abs(zz) < 32
          )
            continue;
          posts.box(xx, 0.16, zz, 0.15, 0.4, 0.15, '#e5b741');
          bulbs.push([xx, 0.4, zz, '#2189ff']);
        }
      }
    }
  }
  for (const [, p] of data.parking) {
    black.ribbon(p, 0.4, -0.04);
    yellow.ribbon(p, 0.2, -0.021);
  }
  for (const [id, [lead, end]] of Object.entries(spots)) {
    const d = distance(lead, end),
      ux = (end[0] - lead[0]) / d,
      uz = (end[1] - lead[1]) / d;
    const anchor = (a: number, b: number): XY => [
      end[0] - a * ux - b * uz,
      end[1] - a * uz + b * ux,
    ];
    for (const f of [-1, 1]) {
      red.ribbon(
        [
          anchor(-8, 4 * f),
          anchor(-8, 10 * f),
          anchor(13, 10 * f),
          anchor(25, 25 * f),
          anchor(49, 25 * f),
        ],
        0.2,
        -0.012,
      );
      for (let j = 1; j < 6; j++)
        white.ribbon([anchor(50 + j * 3, 25 * f), anchor(51.5 + j * 3, 25 * f)], 0.18, -0.007);
    }
    for (const a of [-3, 0, 3.2, 7.3, 10.5])
      yellow.ribbon([anchor(a, -1.7), anchor(a, 1.7)], 0.23, -0.006);
    const [x, z] = anchor(Math.min(d - 1, 71), 0);
    prints.text(
      id,
      [x, 0.014, z],
      [-uz * 6, 0, ux * 6],
      [ux * 5.5, 0, uz * 5.5],
      '#171914',
      '#ffc71e',
      true,
    );
    const [sx, sz] = anchor(-13.8, -4.8);
    if (kix || fuk || +id < 23) {
      posts.box(sx, 2.9, sz, 0.22, 6, 0.22, '#6b6b6a');
      posts.box(sx, 5.4, sz, 2.68, 1.68, 0.19, '#303337', Math.atan2(-ux, -uz));
      for (const f of [1, -1])
        prints.text(
          id,
          [sx - ux * 0.11 * f, 5.4, sz - uz * 0.11 * f],
          [-uz * 2.6 * f, 0, ux * 2.6 * f],
          [0, 1.6, 0],
          '#161715',
          '#ffcd2d',
          true,
        );
    }
  }
  for (const [name, x, z] of signs) {
    // Keep direction signs off the hold short lines and out of wingtip sweep.
    const connector = kix
      ? /^[ABEJT]\d*$/.test(name)
      : fuk
        ? /^[EW]\d+$/.test(name)
        : !(name.startsWith('A') || name.startsWith('B'));
    const dx = connector ? (kix || fuk ? 17.5 : 20) : 0;
    const dz = !dx
      ? kix
        ? name === 'Y'
          ? -15.5
          : 15.5
        : fuk
          ? name.startsWith('B')
            ? -15.5
            : 15.5
          : 17
      : 0;
    const a = x + dx,
      b = z + dz;
    const angle = dx ? 0 : Math.PI / 2;
    for (const f of [-1, 1])
      posts.box(
        a + 0.8 * Math.cos(angle) * f,
        0.25,
        b - 0.8 * Math.sin(angle) * f,
        0.11,
        0.54,
        0.11,
        '#58605d',
      );
    posts.box(a, 0.79, b, 2.44, 1.1, 0.22, '#161e23', angle);
    for (const f of [-1, 1]) {
      prints.text(
        name,
        [a + 0.12 * Math.sin(angle) * f, 0.79, b + 0.12 * Math.cos(angle) * f],
        [2.35 * Math.cos(angle) * f, 0, -2.35 * Math.sin(angle) * f],
        [0, 1.02, 0],
        '#ffda3a',
        '#191c1e',
        true,
      );
    }
    const rwyLabel = fuk
      ? /^E\d+$/.test(name)
        ? '34R-16L'
        : /^W\d+$/.test(name)
          ? '34L-16R'
          : ''
      : !kix
        ? name.startsWith('W')
          ? '32L-14R'
          : ''
        : /^A\d+$/.test(name)
          ? '06R-24L'
          : /^B\d+$/.test(name)
            ? '06L-24R'
            : '';
    if (rwyLabel) {
      posts.box(a + 2.72, 0.79, b, 2.97, 1.08, 0.22, '#ba3022');
      for (const f of kix || fuk ? [-1, 1] : [1])
        prints.text(
          rwyLabel,
          [a + 2.72, 0.79, b + 0.12 * f],
          [2.94 * f, 0, 0],
          [0, 1.04, 0],
          '#fff',
          '#b82420',
        );
    }
  }
  for (const p of data.hold) {
    const [x, z] = p[0]!;
    let angle = 0,
      best = Infinity;
    for (const [, path] of data.taxi)
      for (let i = 1; i < path.length; i++) {
        const a = path[i - 1]!,
          b = path[i]!;
        const v = distance([x, z], a) + distance([x, z], b) - distance(a, b);
        if (v < best) {
          best = v;
          angle = Math.atan2(b[1] - a[1], b[0] - a[0]);
        }
      }
    const cs = Math.cos(angle),
      sn = Math.sin(angle);
    const hold = (u: number, k: number): XY => [x + cs * u - sn * k, z + sn * u + cs * k];
    for (const u of [-0.8, -0.29, 0.29, 0.8]) {
      if (u < 0) yellow.ribbon([hold(u, -11), hold(u, 11)], 0.25, -0.007);
      else
        for (let j = -11; j < 11; j += 1.75)
          yellow.ribbon([hold(u, j), hold(u, j + 0.88)], 0.25, -0.007);
    }
  }
  for (const id of strips) {
    const { start, length, width, z, endName } = runways[id],
      half = width / 2;
    const centre = start + length / 2;
    shoulder.rect(centre, z, length + 105, width + 14, -0.18);
    strip.rect(centre, z, length, width, -0.071);
    for (const side of [-1, 1]) {
      white.rect(centre, z + side * (half - 1.1), length, 0.91, 0.002);
      for (let i = 0; i < length; i += 60) {
        const a = start + i,
          b = z + side * (half + 1.2);
        bulbs.push([a, 0.29, b, i > length - 600 ? '#ffcd28' : '#fff9cf']);
        posts.box(a, 0.085, b, 0.22, 0.33, 0.22, '#ffe59e');
      }
      const pos = side === 1 ? (n: number) => start + n : (n: number) => start + length - n;
      const code = side === 1 ? designator(id) : endName;
      const threshold = width === 60 ? 16 : 12;
      for (let i = 0; i < threshold; i++) {
        const f = i - threshold / 2 + 0.5;
        white.rect(pos(23), z + 3.43 * f + Math.sign(f) * 0.72, 30, 1.76, 0.012);
        bulbs.push([pos(1), 0.16, z + 3.4 * f, '#78ff95']);
      }
      white.rect(pos(3), z, 1.6, width - 2, 0.012);
      prints.text(code.slice(0, 2), [pos(62), 0.022, z], [0, 0, side * 19], [side * 32, 0, 0]);
      prints.text(code.slice(-1), [pos(97), 0.022, z], [0, 0, side * 12], [side * 28, 0, 0]);
      for (const f of [-1, 1]) {
        const aim = width === 60 ? 400 : 300;
        white.rect(pos(aim), z + f * 12, 48, 8, 0.012);
        for (let d = 150; d < Math.min(900, length / 2 - 100); d += 150) {
          if (Math.abs(d - aim) < 70) continue;
          for (let j = 0; j < Math.max(1, 4 - Math.ceil(d / 250)); j++)
            white.rect(pos(d), z + f * (11 + j * 3.2), 23, 1.6, 0.012);
        }
      }
      const rubber = new T.Mesh(new T.PlaneGeometry(800, width), scorch);
      rubber.position.set(pos(530), 0.031, z);
      rubber.rotation.order = 'YXZ';
      rubber.rotation.x = -Math.PI / 2;
      rubber.rotation.y = side === 1 ? 0 : Math.PI;
      scene.add(rubber);
      const alsCount = kix ? (id === '32L' ? 14 : 10) : side === 1 && id === '32L' ? 5 : 3;
      for (let j = 1; j <= alsCount; j++) {
        const ax = pos(-j * 30);
        const overSea = kix && (id === '32L' ? ax < -350 || ax > 4380 : ax < 495 || ax > 4820);
        const h = overSea ? 2.6 : side === 1 && id === '32L' && j > 4 ? (kix ? 1.8 : 3) : 0.6;
        for (let f = -2; f <= 2; f++) bulbs.push([ax, h, z + f * 1.24, '#fff8cc']);
        if (kix && j % 5 === 0) {
          for (const f of [-5, -4, -3, 3, 4, 5]) bulbs.push([ax, h, z + f * 1.24, '#fff8cc']);
          posts.box(ax, h - 0.12, z, 0.26, 0.2, 13.2, '#e35a30');
        }
        posts.box(
          ax,
          overSea ? (h - 9) / 2 : h / 2 - 0.08,
          z,
          overSea ? 0.55 : 0.22,
          overSea ? h + 9 : h,
          overSea ? 0.55 : 0.22,
          '#e37540',
        );
        if (overSea) {
          posts.box(ax - side * 15, h - 0.35, z, 30.2, 0.24, 1.35, '#d95b2b');
          for (const f of [-1, 1]) posts.box(ax, -4.5, z + f * 2.1, 0.42, 9.2, 0.42, '#8b9399');
        }
        posts.box(ax, h - 0.12, z, 0.24, 0.18, 5.3, '#eee7d9');
      }
      for (let k = 0; k < 4; k++) {
        const xx = pos(width === 60 ? (side === 1 ? 370 : 430) : side === 1 ? 300 : 350),
          zz = z - (half + 12 + k * 7) * side;
        posts.box(xx, 0.31, zz, 1.4, 0.72, 1.2, '#e8e2d9');
        bulbs.push([xx - side * 0.77, 0.57, zz, '#ffffff', side, 3.5 - k / 3]);
      }
    }
    for (let n = 140; n < length - 130; n += 60) white.rect(start + n, z, 30, 0.91, 0.016);
    for (let n = 10; n < length; n += 15)
      bulbs.push([start + n, 0.07, z, n > length - 300 ? '#ff3f34' : '#fff7cf']);
    // Dark inlaid drains just outside the paved shoulder.
    for (let i = 0; i < length; i += 20)
      for (const f of [-1, 1])
        posts.box(start + i, -0.194, z + f * (half + 9), 18 + rng(), 0.13, 0.55, '#707169');
  }
  const rim = new T.MeshStandardMaterial({ map: asphalt.map, roughness: 0.97 });
  rim.onBeforeCompile = (s) => {
    s.fragmentShader = s.fragmentShader.replace(
      '#include <map_fragment>',
      `
      #include <map_fragment>
      float grit = dot(diffuseColor.rgb,vec3(.2126,.7152,.0722));
      diffuseColor.rgb=vec3(.09,.082,.075)+grit*.61;
    `,
    );
  };
  wet?.surface(rim);
  shoulder.place(scene, rim);
  if (quality !== 'lite') tyrePaths(marks, scene);
  taxi.place(scene, asphalt);
  slabs.place(scene, concrete);
  strip.place(scene, asphalt);
  for (const [s, c] of [
    [black, '#252626'],
    [white, '#f4f2e7'],
    [red, '#c23b33'],
    [yellow, '#ffc638'],
  ] as const) {
    s.place(
      scene,
      new T.MeshStandardMaterial({
        color: c,
        roughness: wet ? 0.39 : 0.89,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
      }),
    );
  }
  posts.place(scene);
  prints.place(scene);
  lights(scene, bulbs, evening, !!wet);
}
