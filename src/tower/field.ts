import { apronDetails, groundShade } from './apron';
import { buildTerminal, stands } from './terminal';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';
import { timing, miles } from './operations';
import * as T from 'three';
import { airliner as buildAircraftModel, parkedSilhouette } from './airliner';
import { surface, surroundings } from './scenery';
import type { Plane, Tower, Phase } from './operations';
type Point = [number, number, number];
function pose(p: Plane, t: number): Point {
  const far = p.strip === '09L';
  const z = far ? -208 : -90,
    wait = far ? -149 : -12;
  const x = stands[p.index + (p.arriving ? 5 : 0)]!;
  const r = p.end > p.start ? Math.min(1, Math.max(0, (t - p.start) / (p.end - p.start))) : 0;
  const along = (path: Point[]): Point => {
    const f = r * (path.length - 1);
    const q = (i: number): Point => path[Math.min(Math.max(i, 0), path.length - 1)]!;
    const i = Math.round(f),
      k = T.MathUtils.clamp((f - i + 0.28) / 0.56, 0, 1);
    const prev = q(i - 1),
      at = q(i),
      next = q(i + 1);
    const axis = (j: 0 | 1): number => {
      if (Math.abs(f - i) > 0.28)
        return at[j] + Math.abs(f - i) * ((f < i ? prev : next)[j] - at[j]);
      return at[j] + 0.28 * ((1 - k) ** 2 * (prev[j] - at[j]) + k * k * (next[j] - at[j]));
    };
    return [axis(0), axis(1), 0];
  };
  switch (p.phase) {
    case 'gate':
      return [x, 185, 0];
    case 'push':
      return [x, 185 - 60 * T.MathUtils.smoothstep(r, 0, 1), 0];
    case 'ready':
      return [x, 125, 0];
    case 'taxi':
      return along([
        [x, 125, 0],
        [x, 60, 0],
        [(x - 330) / 2, 60, 0],
        [-330, 60, 0],
        [-330, -12, 0],
      ]);
    case 'crossWait':
      return [-330, -12, 0];
    case 'crossOut':
      return [-330, -12 - 137 * r, 0];
    case 'returnWait':
      return [330, -149, 0];
    case 'crossIn':
      return [330, -149 + 137 * r, 0];
    case 'hold':
      return [-330, wait, 0];
    case 'lineup':
      return [-330, wait + (z - wait) * r, 0];
    case 'lined':
      return [-330, z, 0];
    case 'depart': {
      const start = p.end - p.start === timing.roll ? 0 : timing.lineup / timing.depart;
      return r < start
        ? [-330, wait + ((z - wait) * r) / start, 0]
        : [-330 + 890 * ((r - start) / (1 - start)) ** 1.65, z, Math.max(0, r - 0.73) * 450];
    }
    case 'inbound':
    case 'final': {
      const elapsed = t - p.missed;
      if (elapsed < 180) {
        const u = elapsed / 180;
        return [
          -275 - 15 * 21.17 + (3800 * Math.sin(u * Math.PI * 2)) / (Math.PI * 2) - 6033 * u * u,
          z - 700 * Math.sin(Math.PI * u) ** 2,
          17 + 316 * u,
        ];
      }
      const d = (p.eta - t) * p.speed;
      return [-275 - d * 21.17, z, d * 1.11 * Math.min(1, d / 4 + 0.35)];
    }
    case 'land':
      return r < 0.8
        ? [-275 + 605 * (1 - (1 - r / 0.8) ** 1.54), z, 0]
        : [330, z + (r - 0.8) * 5 * (wait - z), 0];
    case 'exit':
      return [330, -12, 0];
    case 'park':
      return along([
        [330, -12, 0],
        [330, 60, 0],
        [x, 60, 0],
        [x, 125, 0],
        [x, 185, 0],
      ]);
    case 'done':
      return [x, 185, 0];
  }
}
export function field(
  canvas: HTMLCanvasElement,
  game: Tower,
): (selected: Plane | undefined) => void {
  const gl = new T.WebGLRenderer({ canvas, antialias: true });
  gl.setPixelRatio(Math.min(devicePixelRatio, 2));
  gl.shadowMap.enabled = true;
  gl.shadowMap.autoUpdate = false;
  let shadowState = '';
  gl.shadowMap.type = T.PCFShadowMap;
  gl.toneMapping = T.ACESFilmicToneMapping;
  gl.toneMappingExposure = 0.88;
  const scene = new T.Scene();
  const evening = game.day.hour >= 17;
  const { sky, water } = surroundings(scene, evening);
  const dir = new URL('./', document.baseURI).href + 'environment/';
  const hdri = evening ? 'kloppenheim_06_puresky' : 'kloofendal_48d_partly_cloudy_puresky';
  const refresh = (): void => {
    canvas.dispatchEvent(new Event('scenechange'));
  };
  new HDRLoader().load(dir + hdri + '.hdr', (map) => {
    map.mapping = T.EquirectangularReflectionMapping;
    scene.environment = map;
    scene.backgroundIntensity = evening ? 0.55 : 0.75;
    scene.environmentIntensity = evening ? 0.26 : 0.12;
    water.material.uniforms.skyMap!.value = map;
    water.material.uniforms.loaded!.value = true;
    sky.material = new T.MeshBasicMaterial({
      fog: false,
      map,
      side: T.BackSide,
      depthWrite: false,
      color: new T.Color().setScalar(scene.backgroundIntensity),
    });
    sky.renderOrder = 3;

    refresh();
  });

  scene.background = new T.Color('#398eaa');
  const camera = new T.OrthographicCamera(-500, 500, 275, -275, 1, 3000);
  camera.position.set(0, 900, 640);
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld();
  const sun = new T.DirectionalLight(game.day.hour >= 17 ? '#ffc78e' : '#fff4dc', 2.3);
  sun.position.set(-500, evening ? 310 : 690, -350);
  const lightOffset = sun.position.clone();
  scene.add(sun.target);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, {
    left: -550,
    right: 550,
    top: 520,
    bottom: -520,
    near: 5,
    far: 1800,
  });
  sun.shadow.camera.updateProjectionMatrix();
  sun.shadow.bias = -0.00016;
  sun.shadow.normalBias = 0.14;

  scene.add(sun, new T.HemisphereLight('#eaf7ff', '#7e8e90', 1.05));
  const cube = new T.BoxGeometry();
  const colors = new Map<string, T.MeshStandardMaterial>();
  function box(x: number, z: number, w: number, d: number, top: number, c: string, h = 1): void {
    if (!colors.has(c)) colors.set(c, new T.MeshStandardMaterial({ color: c }));
    const m = new T.Mesh(cube, colors.get(c));
    m.scale.set(w, h, d);
    m.position.set(x, top - h / 2, z);
    m.receiveShadow = true;
    m.castShadow = h > 3;
    scene.add(m);
  }
  const white = '#fff7db',
    yellow = '#ffc454',
    road = '#66737a';
  box(0, -10, 906, 515, -3, '#a1a894', 16);
  box(0, -10, 892, 500, -2, '#789457');
  // The world is 3.5 m per unit, shared by the approach model and the apron.
  const markings = 0.045;
  for (const z of game.day.dual ? [-208, -90] : [-90]) {
    const length = z === -90 ? 800 : 858;
    box(0, z, length, 16, -0.08, '#66737a');
    box(0, z, length, 13, 0, z === -90 ? '#364454' : '#333f50');
    for (const side of [-1, 1]) {
      box(0, z + side * 6.25, length, 0.24, markings, white);
      for (let i = 0; i < 12; i++)
        box(side * (length / 2 - 6), z - 5.5 + i, 9, 0.5, markings, white);
      box(side * 330, z + 29, 7, 0.55, markings, yellow);
    }
    for (let x = -350; x <= 350; x += 17) box(x, z, 9, 0.25, markings, white);
  }
  for (const side of [-1, 1]) {
    const start = game.day.dual ? -208 : -90;
    box(side * 330, (start + 60) / 2, 8, 60 - start, -0.105, road);
    box(side * 330, -13, 0.15, 145, 0.026, yellow);
    if (game.day.dual) box(side * 330, -149, 0.15, 101, 0.026, yellow);
  }
  box(0, 60, 668, 8, -0.09, road);
  box(0, 60, 660, 0.15, 0.03, yellow);
  box(32, 181, 760, 109, -0.06, '#97a19f');
  for (const x of stands) {
    box(x, 95, 8, 72, -0.1, road);
    box(x, 123, 0.14, 125, 0.04, yellow);
    box(x, 185, 3, 0.2, 0.05, yellow);
  }
  buildTerminal(scene, evening);
  apronDetails(scene);
  box(-373, 166, 5, 5, 22, '#c4d1cf', 24);
  box(-373, 166, 10, 10, 25, '#29485c', 3);
  box(-373, 166, 11, 11, 26, white, 1);
  box(-373, 166, 0.24, 0.24, 30, white, 5);
  const lights: number[] = [];
  for (const z of game.day.dual ? [-208, -90] : [-90]) {
    const paint = document.createElement('canvas');
    paint.width = 256;
    paint.height = 96;
    const context = paint.getContext('2d')!;
    context.fillStyle = 'white';
    context.font = 'bold 82px sans-serif';
    context.textAlign = 'center';
    context.fillText(z === -208 ? '09L' : game.near, 128, 78);
    const sign = new T.Mesh(
      new T.PlaneGeometry(10, 5),
      new T.MeshBasicMaterial({ map: new T.CanvasTexture(paint), transparent: true }),
    );
    sign.rotation.x = -Math.PI / 2;
    sign.rotateZ(-Math.PI / 2);
    sign.position.set(-371, 0.075, z);
    scene.add(sign);
    for (let x = -390; x <= 390; x += 15)
      for (const side of [-1, 1]) lights.push(x, 0.16, z + side * 6.8);
  }
  const points = new T.BufferGeometry();
  points.setAttribute('position', new T.Float32BufferAttribute(lights, 3));
  scene.add(
    new T.Points(
      points,
      new T.PointsMaterial({
        color: '#ffebbf',
        size: game.day.hour >= 17 ? 3 : 1.6,
        sizeAttenuation: false,
      }),
    ),
  );
  if (game.day.hour >= 17) {
    sun.intensity = 1.15;
    const glow = document.createElement('canvas');
    glow.width = glow.height = 64;
    const ctx = glow.getContext('2d')!;
    const halo = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
    halo.addColorStop(0, '#ffefc7dc');
    halo.addColorStop(0.22, '#ffb76644');
    halo.addColorStop(1, '#ffa04d00');
    ctx.fillStyle = halo;
    ctx.fillRect(0, 0, 64, 64);
    scene.add(
      new T.Points(
        points,
        new T.PointsMaterial({
          map: new T.CanvasTexture(glow),
          size: 13,
          sizeAttenuation: false,
          transparent: true,
          depthWrite: false,
          blending: T.AdditiveBlending,
        }),
      ),
    );
    scene.background = new T.Color('#225671');
    for (const m of colors.values()) m.color.multiplyScalar(0.68);
  }
  const path = new T.Line(
    new T.BufferGeometry(),
    new T.LineDashedMaterial({ color: '#a2ffec', dashSize: 10, gapSize: 6, depthTest: false }),
  );
  path.renderOrder = 5;
  scene.add(path);
  let signature = '';
  if (!game.day.dual) {
    box(0, -212, 793, 86, -0.045, '#97a19f');
    for (const [x, w, h] of [
      [-338, 55, 10],
      [-291, 32, 6],
      [-215, 73, 11],
      [-87, 65, 8],
      [-32, 43, 6],
      [60, 46, 8],
      [155, 84, 12],
      [242, 52, 8],
      [320, 67, 11],
    ] as const) {
      box(x, -222, w, 31, h, '#a9b2b0', h + 1);
      box(x, -206, w * 0.9, 1, h * 0.86, '#536672', h * 0.86);
      box(x, -222, w + 1, 33, h + 0.5, '#929b9e', 0.65);
      for (let i = -2; i <= 2; i++) {
        box(x + i * w * 0.17, -222, w * 0.07, 24, h + 0.61, '#516675', 0.12);
        box(x + i * w * 0.17, -205.4, 0.22, 0.18, h * 0.86, '#d8dedb', h * 0.86);
      }
    }
    for (const x of [-350, -147, 24, 346]) box(x, -137, 8, 79, -0.1, road);
  }
  for (const [key, kind, u, v] of [
    ['#789457', 'grass', 5, 4],
    ['#364454', 'asphalt', 7, 1],
    ['#333f50', 'asphalt', 7, 1],
    ['#97a19f', 'slab', 65, 10],
    ['#234658', 'glass', 2, 1],
    ['#536672', 'glass', 2, 1],
    ['#66737a', 'asphalt', 1, 1],
  ] as const) {
    const mat = colors.get(key);
    if (!mat) continue;
    const tex = surface(kind);
    tex.repeat.set(u, v);
    mat.map = tex;
    if (kind === 'glass') {
      mat.emissive.set(evening ? '#efb575' : '#86aec5');
      mat.emissiveMap = tex;
      mat.emissiveIntensity = evening ? 0.8 : 0.17;
    }
  }
  const loader = new T.TextureLoader();
  for (const [asset, keys] of [
    ['aerial_grass_rock', ['#789457']],
    ['worn_asphalt', ['#364454', '#333f50']],
    ['concrete_floor_02', ['#97a19f']],
  ] as const) {
    for (const channel of ['diff', 'nor_gl']) {
      loader.load(dir + asset + '_' + channel + '.jpg', (map) => {
        map.wrapS = map.wrapT = T.RepeatWrapping;
        map.anisotropy = 8;
        const grass = asset === 'aerial_grass_rock';
        const apron = asset === 'concrete_floor_02';
        map.repeat.set(apron ? 110 : grass ? 5 : 17, apron ? 16 : grass ? 3 : 1.2);
        if (channel === 'diff') map.colorSpace = T.SRGBColorSpace;
        for (const key of keys) {
          const mat = colors.get(key);
          if (!mat) continue;
          if (channel === 'diff' && apron) {
            const slab = mat.map as T.CanvasTexture;
            const ctx = slab.image.getContext('2d')!;
            ctx.save();
            ctx.globalAlpha = 0.24;
            ctx.drawImage(map.image, 0, 0, 512, 512);
            ctx.restore();
            slab.needsUpdate = true;
            map.dispose();
            mat.color.set('#b6bcbf');
          } else if (channel === 'diff') {
            mat.map?.dispose();
            mat.map = map;
            mat.color.set(grass ? '#bfe0a8' : '#abb4c4');
          } else {
            mat.normalMap = map;
            mat.normalScale.setScalar(apron ? 0.12 : 0.45);
          }
          mat.needsUpdate = true;
        }
        refresh();
      });
    }
  }
  // Rubber deposits on either side of the centerline and paired touchdown marks.
  const rubber = document.createElement('canvas');
  rubber.width = 1024;
  rubber.height = 128;
  const streak = rubber.getContext('2d')!;
  for (let i = 0; i < 300; i++) {
    const y = 64 + (i % 2 === 0 ? -1 : 1) * (9 + ((i * 17) % 29));
    const x = (i * 37) % 660;
    const gradient = streak.createLinearGradient(x, 0, x + 330, 0);
    gradient.addColorStop(0, '#15151b00');
    gradient.addColorStop(0.4, '#15151b60');
    gradient.addColorStop(1, '#15151b00');
    streak.fillStyle = gradient;
    streak.fillRect(x, y, 330, 1.4);
  }
  const tracks = new T.MeshBasicMaterial({
    map: new T.CanvasTexture(rubber),
    transparent: true,
    depthWrite: false,
  });
  for (const z of game.day.dual ? [-208, -90] : [-90]) {
    const trace = new T.Mesh(new T.PlaneGeometry(225, 9), tracks);
    trace.rotation.x = -Math.PI / 2;
    trace.position.set(-158, 0.065, z);
    scene.add(trace);
    for (const side of [-1, 1]) {
      box(-183, z + side * 3.5, 14, 1.8, 0.05, white);
      for (const offset of [-80, 25, 126]) box(offset, z + side * 3, 6, 0.8, 0.05, white);
    }
  }
  for (const [idx, x] of stands.entries()) {
    const canvas = document.createElement('canvas');
    canvas.width = 128;
    canvas.height = 64;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#263139';
    ctx.fillRect(0, 0, 128, 64);
    ctx.fillStyle = yellow;
    ctx.font = 'bold 52px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('G' + (idx + 1), 64, 51);
    const sign = new T.Mesh(
      new T.PlaneGeometry(5, 2.5),
      new T.MeshBasicMaterial({ map: new T.CanvasTexture(canvas) }),
    );
    sign.rotation.x = -Math.PI / 2;
    sign.rotateZ(-Math.PI / 2);
    sign.position.set(x, 0.055, 174);
    scene.add(sign);
  }
  for (const side of [-1, 1]) {
    box(436 * side, 9, 4, 445, -1, road);
    for (let i = -200; i < 210; i += 28) box(436 * side, i, 0.13, 4, -0.6, white);
  }
  const van = new T.Group();
  for (const [z, w, d, h, col] of [
    [0, 7, 15, 5, '#f2bd37'],
    [-6, 7.1, 3, 5.2, '#244451'],
    [2, 1, 2, 6, '#ffd677'],
  ] as const) {
    const part = new T.Mesh(cube, new T.MeshStandardMaterial({ color: col }));
    part.scale.set(w, h, d);
    part.position.set(0, h / 2, z);
    part.castShadow = true;
    van.add(part);
  }
  van.scale.setScalar(0.19);
  scene.add(van);
  const tugs = game.planes.map(() => {
    const tug = van.clone();
    tug.scale.set(0.19, 0.15, 0.16);
    scene.add(tug);
    return tug;
  });
  // Idle stands between the active gates, clear of the playable taxi lanes.
  const parked = buildAircraftModel('#1b5267');
  const spare = buildAircraftModel('#ac6929');
  const low = parkedSilhouette(parked),
    lowSpare = parkedSilhouette(spare);
  for (const [idx, x] of [-284, -219, -139, -67, 13, 84, 153, 228, 307, 369].entries()) {
    const resting = new T.LOD();
    resting.addLevel((idx % 3 ? parked : spare).clone(), 0);
    resting.addLevel((idx % 3 ? low : lowSpare).clone(), 85);
    resting.scale.setScalar(idx % 3 ? 0.31 : 0.27);
    resting.rotation.y = Math.PI;
    resting.position.set(x, 4.32 * resting.scale.x, 185);
    scene.add(resting);
    box(x, 174, 0.1, 24, 0.03, yellow);
    box(x + 4.5, 195, 1.5, 10, 2.45, '#a9b2b0', 1.1);
    box(x + 3, 190, 4.5, 1.7, 2.4, '#697b7c', 1.1);
  }
  const shade = groundShade();
  const jetShade = game.planes.map((p) => {
    const contact = shade.clone();
    contact.material = shade.material.clone();
    contact.scale.set(p.heavy ? 7 : 4.6, p.heavy ? 21 : 14, 1);
    scene.add(contact);
    return contact;
  });
  const jets = game.planes.map((p) => {
    const model = buildAircraftModel(p.arriving ? '#1464c8' : '#c93243');
    model.scale.setScalar(p.heavy ? 0.45 : 1 / 3.5);
    scene.add(model);
    return model;
  });
  const ring = new T.Mesh(
    new T.RingGeometry(10, 11.6, 48),
    new T.MeshBasicMaterial({ color: '#fff08a' }),
  );
  ring.rotation.x = -Math.PI / 2;
  scene.add(ring);
  const lens = new T.PerspectiveCamera(45, 1, 1, 16000);
  const hero = buildAircraftModel('#104191');
  hero.position.set(70, 15, -90);
  hero.rotation.set(0.03, -1.52, -0.07);
  hero.scale.setScalar(0.42);
  hero.getObjectByName('gear')!.visible = true;
  scene.add(hero);
  let zoom = 1,
    orbit = 0,
    drag: number | undefined;
  canvas.addEventListener(
    'wheel',
    (e) => {
      if (!canvas.className) return;
      e.preventDefault();
      zoom = T.MathUtils.clamp(zoom * Math.exp(-e.deltaY * 0.001), 0.8, 3.6);
    },
    { passive: false },
  );
  canvas.onpointerdown = (e) => {
    if (canvas.classList.contains('follow')) {
      drag = e.clientX;
      canvas.setPointerCapture(e.pointerId);
    }
  };
  canvas.onpointermove = (e) => {
    if (drag !== undefined) {
      orbit += (e.clientX - drag) * 0.009;
      drag = e.clientX;
    }
  };
  canvas.onlostpointercapture = () => {
    drag = undefined;
  };
  canvas.ondblclick = () => {
    zoom = 1;
    orbit = 0;
  };
  let previous = 0;
  let w = 0,
    h = 0;
  return (selected) => {
    if (w !== canvas.clientWidth || h !== canvas.clientHeight) {
      w = canvas.clientWidth;
      h = canvas.clientHeight;
      if (!w || !h) return;
      gl.setSize(w, h, false);
      const extent = Math.max(263, (480 * h) / w);
      camera.top = extent;
      camera.bottom = -extent;
      camera.right = (extent * w) / h;
      camera.left = -camera.right;
      camera.updateProjectionMatrix();
    }
    const delta = Math.max(0, game.time - previous);
    previous = game.time;
    water.material.uniforms.seconds!.value = game.time;
    van.position.set(436, -1, 200 * Math.cos(game.time * 0.018));
    ring.visible = false;
    game.planes.forEach((p, i) => {
      const jet = jets[i]!;
      jet.visible = game.time >= p.release && (p.phase !== 'done' || p.arriving);
      const label = canvas.parentElement!.querySelector<HTMLElement>('[data-tag="' + p.id + '"]');
      const [x, z, y] = pose(p, game.time);
      jet.position.set(x, 4.32 * jet.scale.x + y, z);
      const tug = tugs[i]!;
      tug.visible = jet.visible && p.phase === 'push';
      const [a, b] = pose(p, game.time + 0.05);
      const angle =
        p.phase === 'gate' || p.phase === 'push' || p.phase === 'ready' || p.phase === 'done'
          ? Math.PI
          : p.phase === 'lined'
            ? -Math.PI / 2
            : p.phase === 'exit' || p.phase === 'returnWait'
              ? Math.PI
              : Math.atan2(x - a, z - b);
      const yaw =
        p.phase === 'ready'
          ? 0
          : p.phase === 'push'
            ? Math.PI * (1 - T.MathUtils.smoothstep(game.time - p.start, 52, 89))
            : angle;
      const prior = jet.rotation.y;
      const turn = Math.atan2(Math.sin(yaw - prior), Math.cos(yaw - prior));
      const direction =
        jet.userData.seen === true ? prior + turn * (1 - Math.exp(-delta * 5)) : yaw;
      jet.userData.seen = jet.visible;
      const pitch =
        p.phase === 'depart'
          ? 0.16 * T.MathUtils.smoothstep((game.time - p.start) / (p.end - p.start), 0.63, 0.78)
          : p.phase === 'land'
            ? 0.055 * (1 - T.MathUtils.smoothstep(game.time - p.start, 0, 4))
            : p.phase === 'inbound' || p.phase === 'final'
              ? game.time - p.missed < 60
                ? 0.16
                : 0.055
              : 0;
      jet.rotation.set(pitch, direction, 0, 'YXZ');
      const contact = jetShade[i]!;
      contact.visible = jet.visible && y < 4;
      contact.material.opacity = 0.55 * (1 - y / 4);
      contact.position.set(x, 0.098, z);
      contact.rotation.set(-Math.PI / 2, direction, 0, 'YXZ');
      if (tug.visible) {
        tug.position
          .copy(jet.position)
          .add(new T.Vector3(0, 0, -15.5 * jet.scale.x).applyQuaternion(jet.quaternion));
        tug.position.y = 0;
        tug.rotation.y = direction;
      }
      jet.getObjectByName('gear')!.visible = y < 22;
      if (selected === p && jet.visible) {
        ring.visible = true;
        ring.position.set(x, y + 2, z);
      }
      if (label) {
        const projected = jet.position.clone().project(camera);
        label.hidden = !jet.visible || p.phase === 'done' || Math.abs(projected.x) > 1;
        if (jet.visible && (p.phase === 'inbound' || p.phase === 'final') && projected.x < -1) {
          label.hidden = false;
          label.textContent =
            p.id +
            ' · ' +
            (game.time - p.missed < 180 ? '復行' : miles(p, game.time).toFixed(1) + ' NM');
          label.style.left = '65px';
          label.style.top = 'calc(24% + ' + p.index * 24 + 'px)';
          return;
        }
        if (label.textContent !== p.id) label.textContent = p.id;
        label.style.left = 'clamp(32px,' + (50 + 50 * projected.x) + '%,calc(100% - 32px))';
        label.style.top = 50 - 50 * projected.y + '%';
      }
    });
    hero.visible = !!canvas.closest('.opening');
    const tower = canvas.classList.contains('tower');
    const chase = !!selected && canvas.classList.contains('follow');
    const key = selected?.id + ':' + selected?.phase + ':' + selected?.strip;
    if (key !== signature) {
      signature = key;
      path.geometry.dispose();
      const list: T.Vector3[] = [];
      if (selected) {
        const p = selected;
        const routes: Partial<Record<Phase, Phase>> = {
          gate: 'push',
          ready: 'taxi',
          exit: 'park',
          hold: 'depart',
          lined: 'depart',
          crossWait: 'crossOut',
          returnWait: 'crossIn',
          final: 'land',
          inbound: 'land',
        };
        const next = routes[p.phase] ?? p.phase;
        if (p.phase === 'inbound' || p.phase === 'final')
          list.push(new T.Vector3(-460, 3, p.strip === '09L' ? -208 : -90));
        for (let i = 0; i <= 40; i++) {
          const [x, z] = pose(
            { ...p, phase: next, start: 0, end: p.phase === 'lined' ? timing.roll : timing.depart },
            (i / 40) * (p.phase === 'lined' ? timing.roll : timing.depart),
          );
          list.push(new T.Vector3(x, 3, z));
        }
      }
      path.geometry = new T.BufferGeometry().setFromPoints(list);
      path.computeLineDistances();
    }
    path.visible = !!selected && !chase && !hero.visible && !tower;
    const closeUp =
      chase && !hero.visible && selected !== undefined && game.time >= selected.release;
    const span = closeUp ? 56 : 550;
    const target = closeUp ? jets[game.planes.indexOf(selected)]!.position : new T.Vector3();
    // Camera orbits do not invalidate the directional shadow map.
    let state = [span, hero.visible, target.x, target.y, target.z].join('/');
    for (const caster of [van, ...jets, ...tugs]) {
      if (!caster.visible || caster.position.distanceToSquared(target) > (span * 2 + 80) ** 2)
        continue;
      const { x, y, z } = caster.position;
      const r = caster.rotation;
      state += '/' + [caster.id, x, y, z, r.x, r.y, r.z].join(',');
    }
    if (state !== shadowState) {
      gl.shadowMap.needsUpdate = true;
      shadowState = state;
    }
    sun.target.position.copy(target);
    sun.position.copy(target).add(lightOffset);
    if (sun.shadow.camera.right !== span) {
      Object.assign(sun.shadow.camera, { left: -span, right: span, top: span, bottom: -span });
      sun.shadow.camera.updateProjectionMatrix();
      sun.shadow.normalBias = closeUp ? 0.016 : 0.14;
    }
    if (hero.visible || chase || tower) {
      lens.fov = hero.visible ? 33 : (tower ? 52 : 32) / zoom;
      lens.aspect = w / h;
      lens.updateProjectionMatrix();
      ring.visible = false;
      if (hero.visible) {
        lens.position.set(95, 15.6, -52);
        lens.lookAt(62, 14.6, -84);
      } else if (tower) {
        lens.position.set(-367, 26, 159);
        const target = selected
          ? jets[game.planes.indexOf(selected)]!.position
          : new T.Vector3(0, 0, -90);
        lens.fov = T.MathUtils.clamp(3800 / lens.position.distanceTo(target), 3, 38) / zoom;
        lens.updateProjectionMatrix();
        lens.lookAt(target);
      } else if (selected) {
        const jet = jets[game.planes.indexOf(selected)]!;
        const offset = new T.Vector3(-17, 3.5, Math.max(14, 18 / lens.aspect))
          .multiplyScalar(jet.scale.x * 3.5)
          .applyQuaternion(jet.quaternion);
        offset.applyAxisAngle(new T.Vector3(0, 1, 0), orbit);
        lens.position.copy(jet.position).add(offset);
        if (lens.position.z > 193)
          lens.position.y = Math.max(
            lens.position.y,
            5 + 11 * T.MathUtils.smoothstep(lens.position.z, 193, 201),
          );
        lens.lookAt(jet.position);
      }
      sky.position.copy(lens.position);
      gl.render(scene, lens);
    } else gl.render(scene, camera);
  };
}
