import { kix, fuk } from '../content/airports/kansai';
import { fukuokaScene } from './fuk';
import { kansaiScene } from './kix';
import { wetField } from './rain';
import { rainfall } from './weather';
import type { Observer } from './ambience';
import { bank } from './senri';
import { groundServices } from './service';
import { patrolVan } from './patrol';
import * as T from 'three';
import { airfield } from './apron';
import { terminal } from './terminal';
import { skyAndTerrain } from './scenery';
import { fleet } from './fleet';
import { loadViewerAircraft } from './real-aircraft';
import { aircraftImpact } from './aircraft-impact';
import { inspectionPose, lengths, pose, smooth, tower, type Airport, type XY } from './itami';
import type { Plane, Tower } from './operations';
import type { Quality } from './interface';

export interface SceneView {
  dispose: () => void;
  listener: () => Observer;
  reset: () => void;
  zoom: (ratio: number) => void;
  draw: (
    view: number,
    p: Plane | undefined,
    dt: number,
    force: boolean,
    routePreview?: readonly XY[],
    impactAge?: number,
  ) => void;
}
export async function fieldView(
  root: HTMLElement,
  data: Airport,
  game: Tower,
  quality: Quality,
  select: (p: Plane) => void,
  onLoss: () => void,
): Promise<SceneView> {
  const canvas = document.createElement('canvas');
  canvas.setAttribute(
    'aria-label',
    kix ? '関西国際空港 3Dビュー' : fuk ? '福岡空港 3Dビュー' : '大阪国際空港 3Dビュー',
  );
  const opts = {
    antialias: quality !== 'lite',
    alpha: false,
    powerPreference: 'high-performance' as const,
  };
  const context = canvas.getContext('webgl2', opts) as WebGL2RenderingContext | null;
  if (!context) throw new Error('WebGL 2 unavailable');
  const models = await loadViewerAircraft();
  const renderer = new T.WebGLRenderer({ canvas, context, ...opts });
  renderer.localClippingEnabled = true;
  renderer.toneMapping = T.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.98;
  renderer.shadowMap.enabled = quality !== 'lite';
  renderer.shadowMap.type = T.PCFSoftShadowMap;
  renderer.shadowMap.autoUpdate = false;
  root.append(canvas);
  canvas.addEventListener('webglcontextlost', onLoss);
  const scene = new T.Scene();
  const routeGroup = new T.Group();
  scene.add(routeGroup);
  let routeSignature = '';
  function setRoutePreview(path?: readonly XY[]): void {
    const signature = path?.map(([x, z]) => `${x.toFixed(1)},${z.toFixed(1)}`).join(';') ?? '';
    if (signature === routeSignature) return;
    routeSignature = signature;
    for (const item of routeGroup.children) {
      const mesh = item as T.Mesh;
      mesh.geometry.dispose();
      const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      materials.forEach((material) => material.dispose());
    }
    routeGroup.clear();
    const points = path?.filter(
      ([x, z], i) => !i || Math.hypot(x - path[i - 1]![0], z - path[i - 1]![1]) > 0.5,
    );
    if (!points || points.length < 2) return;
    const curve = new T.CatmullRomCurve3(
      points.map(([x, z]) => new T.Vector3(x, 1.35, z)),
      false,
      'centripetal',
      0.12,
    );
    const geometry = new T.TubeGeometry(curve, Math.max(32, points.length * 3), 0.8, 5, false);
    const material = new T.MeshBasicMaterial({
      color: '#54e8dc',
      transparent: true,
      opacity: 0.92,
      depthWrite: false,
      toneMapped: false,
    });
    const mesh = new T.Mesh(geometry, material);
    mesh.renderOrder = 20;
    routeGroup.add(mesh);
  }
  const evening = game.day.hour >= 17,
    morning = Math.floor(game.day.hour) === 7;
  const camera = new T.PerspectiveCamera(34, 1, 0.55, 62000);
  let dirty = true,
    width = 0,
    height = 0;
  const refresh = (): void => {
    dirty = true;
  };
  const wet = game.day.rain ? wetField(scene, game, quality) : undefined;
  const sky = skyAndTerrain(scene, game.day.hour, quality, refresh, !!wet);
  const sun = new T.DirectionalLight(
    evening ? '#ffcc93' : morning ? '#ffe4bd' : '#fffaec',
    evening ? 2.15 : 2.53,
  );
  const sunOffset = evening
    ? new T.Vector3(610, 298, -360)
    : morning
      ? new T.Vector3(-493, 388, 488)
      : new T.Vector3(163, 633, -506);
  sun.castShadow = true;
  sun.shadow.mapSize.setScalar(quality === 'fine' ? 4096 : 3072);
  sun.shadow.bias = -0.000074;
  sun.shadow.normalBias = 0.065;
  sun.shadow.radius = 2;
  Object.assign(sun.shadow.camera, { near: 1, far: 1880 });
  const fill = new T.HemisphereLight(
    evening ? '#b8cbed' : '#e6f3ff',
    evening ? '#877465' : '#908b89',
    evening ? 0.97 : 1.19,
  );
  scene.add(sun, sun.target, fill);
  const lowSun = new T.Color('#ffa268'),
    daySun = sun.color.clone();
  const sunHeight = sunOffset.y;
  const clockLight = (progress: number): void => {
    sky(progress, camera.position.x);
    if (wet) {
      const rain = rainfall(game.time);
      sun.intensity = 0.74 - 0.5 * rain;
      sun.color.set('#edf4ff');
      fill.intensity = 1.39 - 0.27 * rain;
      fill.groundColor.set('#8792a3');
    } else if (evening) {
      const f = game.day.hour === 18 ? 0.36 + 0.64 * progress : 0.06 + 0.27 * progress;
      sunOffset.y = sunHeight * (1 - 0.79 * f);
      sun.intensity = 2.39 - 2.24 * f;
      fill.intensity = 1.13 - 0.58 * f;
      sun.color.copy(daySun).lerp(lowSun, f);
    } else if (morning) {
      sunOffset.y = 320 + progress * 228;
      sun.intensity = 2.02 + 0.62 * progress;
      sun.color.copy(lowSun).lerp(daySun, 0.56 + 0.44 * progress);
    }
  };
  airfield(scene, data, quality, evening, wet);
  const apronStart = scene.children.length;
  const updateTerminal = kix
    ? kansaiScene(scene, evening, game, data, refresh)
    : fuk
      ? fukuokaScene(scene, evening, game, data, refresh)
      : terminal(scene, data, game, evening);
  groundServices(scene, evening);
  const patrol = game.day.closure || game.day.birdStrike ? patrolVan(scene) : undefined;
  if (!kix && !fuk)
    void bank(scene, quality)
      .then(refresh)
      .catch((e: unknown) => console.warn('Senri river', e));
  const aircraft = fleet(scene, game, models);
  const showImpact = aircraftImpact(scene, models);
  wet?.reflect([sun, fill, ...scene.children.slice(apronStart)]);
  let followTime = -Infinity,
    followYaw = 0,
    followPitch = 0;
  let mag = 1,
    turn = 0,
    tilt = 0;
  const reset = (): void => {
    followTime = -Infinity;
    mag = 1;
    turn = 0;
    tilt = 0;
    dirty = true;
  };
  const zoom = (ratio: number): void => {
    mag = T.MathUtils.clamp(mag * ratio, 0.48, 4.85);
    dirty = true;
  };
  const pointer = new Map<number, T.Vector2>();
  let down: T.Vector2 | undefined,
    multi = false;
  canvas.onpointerdown = (e) => {
    const pos = new T.Vector2(e.clientX, e.clientY);
    canvas.setPointerCapture(e.pointerId);
    pointer.set(e.pointerId, pos);
    if (pointer.size === 1) {
      down = pos.clone();
      multi = false;
    } else multi = true;
  };
  canvas.onpointermove = (e) => {
    const prev = pointer.get(e.pointerId);
    if (!prev) return;
    const pos = new T.Vector2(e.clientX, e.clientY);
    if (pointer.size === 2) {
      const other = [...pointer.values()].find((p) => p !== prev)!;
      zoom(pos.distanceTo(other) / Math.max(1, prev.distanceTo(other)));
    } else {
      turn -= (pos.x - prev.x) * 0.006;
      tilt = T.MathUtils.clamp(tilt + (pos.y - prev.y) * 0.004, -0.94, 1.34);
    }
    pointer.set(e.pointerId, pos);
    dirty = true;
  };
  canvas.onpointercancel = (e) => {
    pointer.delete(e.pointerId);
    down = undefined;
  };
  canvas.onpointerup = (e) => {
    pointer.delete(e.pointerId);
    if (!multi && down && down.distanceTo(new T.Vector2(e.clientX, e.clientY)) < 5) {
      const p = aircraft.pick(camera, (2 * e.offsetX) / width - 1, 1 - (2 * e.offsetY) / height);
      if (p) select(p);
    }
    down = undefined;
  };
  canvas.onwheel = (e) => {
    e.preventDefault();
    zoom(Math.exp(-0.0011 * e.deltaY));
  };
  canvas.ondblclick = reset;
  canvas.addEventListener('scenechange', refresh);
  const aim = new T.Vector3();
  const nose = new T.Vector3();
  const orientation = new T.Euler(0, 0, 0, 'YXZ');
  const shadowFocus = new T.Vector3(90000, 0, 0);
  let shadowsAt = -10,
    prevView = -1,
    prevId = '',
    lastDraw = -1;
  let scale =
    quality === 'lite'
      ? 0.86
      : quality === 'fine'
        ? Math.min(2, devicePixelRatio)
        : Math.min(devicePixelRatio, 1.4);
  const resize = new ResizeObserver(refresh);
  resize.observe(root);
  function compose(view: number, p: Plane | undefined): void {
    const van = inspectionPose(game);
    patrol?.(van, game.time);
    const following = view === 5 && van;
    const plane = p ? pose(p, game.time) : undefined;
    const a = following || plane;
    if (following) aim.set(following.x, 1.56, following.z);
    else if (p && a) aim.set(a.x, a.alt + (p.heavy ? 6.4 : 4.15), a.z);
    else if (kix) aim.set(2300, 2, 1150);
    else if (fuk) aim.set(1520, 2, 105);
    else aim.set(1650, 2, 231);
    const narrow = Math.min(1, camera.aspect / 1.26);
    const forward = view === 6 ? plane : undefined;
    if (forward && p) {
      const { x, alt, z, yaw, pitch, bank } = forward;
      orientation.set(pitch, yaw, bank);
      const eyeHeight = {
        B77W: 6.18,
        B788: 5.63,
        A320: 3.86,
        B738: 3.78,
        E170: 3.29,
        DH8D: 3.12,
      }[p.type];
      const noseOffset = {
        B77W: 5.15,
        B788: 4.45,
        A320: 3.38,
        B738: 3.31,
        E170: 3.16,
        DH8D: 2.52,
      }[p.type];
      nose.set(-0.51, 0, noseOffset - lengths[p.type] / 2).applyEuler(orientation);
      camera.position.set(x, alt + eyeHeight, z).add(nose);
      camera.rotation.copy(orientation);
      camera.rotateY(T.MathUtils.clamp(turn, -1.36, 1.36));
      camera.rotateX(-0.13 - T.MathUtils.clamp(tilt, -0.8, 1.03));
      camera.fov = T.MathUtils.clamp(52 / mag / Math.max(0.72, narrow), 15, 86);
    } else if (view === 0 || following) {
      camera.fov = 33;
      const distance =
        (following ? 18 : p ? lengths[p.type] * 1.64 : kix ? 6700 : fuk ? 3800 : 2420) /
        Math.min(1.25, camera.aspect / 1.38) /
        mag;
      const heading =
        (a?.yaw ?? -1.1) + (following ? 1.94 : p ? (p.phase === 'gate' ? 1.19 : 1.02) : 0);
      const elevation = following
        ? 0.19
        : p?.arriving && a?.alt
          ? 0.21
          : p?.phase === 'gate'
            ? 0.168
            : p?.phase === 'push'
              ? 0.38
              : p?.phase === 'depart'
                ? 0.18
                : p?.phase === 'land'
                  ? 0.18
                  : 0.4;
      // Dampen automatic framing around the aircraft, never its movement or the user's drag.
      // Use the shortest arc when a taxi turn crosses north. A time jump cuts immediately.
      const elapsed = game.time - followTime;
      if (elapsed > 3 || elapsed < 0 || prevView !== view || prevId !== (p?.id ?? '')) {
        followYaw = heading;
        followPitch = elevation;
      } else {
        const delta = heading - followYaw;
        followYaw += Math.atan2(Math.sin(delta), Math.cos(delta)) * (1 - Math.exp(-elapsed * 2.8));
        followPitch = T.MathUtils.damp(followPitch, elevation, 1.85, elapsed);
      }
      followTime = game.time;
      const az = followYaw + turn;
      const pitch = T.MathUtils.clamp(followPitch + tilt, -0.95, 1.54);
      const radius = distance * Math.cos(pitch);
      camera.position.set(
        aim.x + Math.sin(az) * radius,
        Math.max(1.15, aim.y + distance * Math.sin(pitch)),
        aim.z + Math.cos(az) * radius,
      );
      const { x, z } = camera.position;
      const terminalBlend = kix
        ? smooth(Math.min(z - 1575, x - 2290, 4070 - x, 1805 - z) / 23)
        : fuk
          ? Math.max(
              smooth(Math.min(z - 560, x - 1950, 2960 - x, 685 - z) / 22),
              smooth(Math.min(z + 430, x - 1300, 2120 - x, -280 - z) / 22),
            )
          : smooth(Math.min(z - 559, x - 1691, 2604 - x, 881 - z) / 29);
      const clearance = kix
        ? 24 + 18 * smooth((190 - Math.abs(x - 3176)) / 65)
        : fuk
          ? 24.5
          : 15.6 + 16.4 * smooth((z - 666) / 30);
      camera.position.y = Math.max(camera.position.y, terminalBlend * clearance);
    } else {
      if (view === 1)
        camera.position.set(tower[0], kix ? 86 : fuk ? 51.5 : 63.5, tower[1] - (fuk ? 14 : 10));
      else if (fuk) {
        // Domestic 4F open-air observation deck overlooking parallel runways & International Terminal
        camera.position.set(2490, 24.2, 586);
        if (!p || !a) aim.set(1750, 8, 105);
      } else if (kix) {
        const seaPier = p?.arriving && (p.strip === '32L' || p.strip === '14R');
        if (seaPier) {
          const rev = p.strip === '14R';
          camera.position.set(rev ? 4206 : -206, 5.8, 26);
          if (!a || (rev ? a.x < 2100 || a.x > 12500 : a.x > 1900 || a.x < -8500))
            aim.set(rev ? 3640 : 366, 8, 0);
        } else {
          // Sky View Observation Hall upper terrace, clear of the parapet railing.
          camera.position.set(4518, 28.8, 1982);
          if (!p || !a) aim.set(3080, 11, 2080);
        }
      } else {
        camera.position.set(-199.1, 5.1, 23);
        if (!p?.arriving || !a || a.x > 1900 || a.x < -8500) aim.set(366, 8, 0);
      }
      const dist = camera.position.distanceTo(aim);
      const span =
        view === 1
          ? p
            ? Math.max(178, lengths[p.type] * 4)
            : 2980
          : (kix && !(p?.arriving && (p.strip === '32L' || p.strip === '14R'))) || fuk
            ? p
              ? Math.max(135, lengths[p.type] * 3.1)
              : 1850
            : a && p?.arriving && Math.abs(a.x - 1800) <= 10500
              ? Math.max(71, lengths[p.type] * 1.98)
              : 215;
      camera.fov = T.MathUtils.clamp(
        T.MathUtils.radToDeg(2 * Math.atan(span / (2 * dist * narrow))) / mag,
        1.12,
        74,
      );
    }
    if (!forward) camera.lookAt(aim);
    if (view !== 0 && !following && !forward) {
      camera.rotateY(turn * 0.35);
      camera.rotateX(tilt * 0.42);
    }
    camera.near = Math.max(
      1,
      Math.min(48, camera.position.y * 0.25, camera.position.distanceTo(aim) * 0.2),
    );
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
  }
  function draw(
    view: number,
    p: Plane | undefined,
    dt: number,
    force: boolean,
    routePreview?: readonly XY[],
    impactAge?: number,
  ): void {
    if (!canvas.isConnected) return;
    const impact = impactAge === undefined ? undefined : game.impact;
    setRoutePreview(impact ? undefined : routePreview);
    if (quality === 'auto' && lastDraw >= 0 && !dirty && dt > 0.117 && scale > 1 && game.time > 4) {
      scale = Math.max(1, scale - 0.09);
      dirty = true;
    }
    const resized =
      width !== root.clientWidth ||
      height !== root.clientHeight ||
      renderer.getPixelRatio() !== scale;
    if (resized) {
      width = root.clientWidth;
      height = root.clientHeight;
      if (!width || !height) return;
      renderer.setPixelRatio(scale);
      renderer.setSize(width, height, false);
      camera.aspect = width / height;
    }
    const switchView = prevView !== view || prevId !== (p?.id ?? '');
    const now = performance.now();
    const fixed =
      !impact &&
      !!p &&
      ['gate', 'ready', 'hold', 'lined', 'crossWait', 'returnWait', 'exit'].includes(p.phase) &&
      view === 0;
    if (
      !force &&
      !switchView &&
      !dirty &&
      !resized &&
      now - lastDraw < 1000 / (fixed ? 8 : quality === 'lite' ? 28 : 57)
    )
      return;
    lastDraw = now;
    compose(view, p);
    const contact = showImpact(impact, impactAge ?? 0);
    if (impact) {
      if (contact) aim.copy(contact);
      else aim.set(impact.x, impact.y, impact.z);
      aim.y += impact.kind === 'ground' ? 2 : 1;
      nose.set(impact.kind === 'ground' ? 118 : 103, impact.kind === 'ground' ? 54 : 68, 56);
      camera.position
        .copy(aim)
        .add(nose.applyAxisAngle(T.Object3D.DEFAULT_UP, impact.poses[0].yaw));
      camera.fov = 45;
      camera.near = 1;
      camera.lookAt(aim);
      camera.updateProjectionMatrix();
      camera.updateMatrixWorld();
    }
    clockLight(game.time / game.day.limit);
    updateTerminal(game.time);
    aircraft.update(camera, p, view === 6);
    const target =
      view === 6
        ? camera.position
        : aim.y > 50
          ? new T.Vector3(kix ? 3176 : fuk ? 2150 : 2070, 1, kix ? 1780 : fuk ? 210 : 573)
          : aim;
    if (
      quality !== 'lite' &&
      (switchView ||
        dirty ||
        force ||
        shadowFocus.distanceToSquared(target) > 18 ** 2 ||
        game.time < shadowsAt ||
        game.time - shadowsAt > (fixed ? 0.67 : 0.085))
    ) {
      const s =
        view === 5 ? 39 : p ? (view === 0 ? Math.max(64, lengths[p.type] * 1.64) : 232) : 560;
      Object.assign(sun.shadow.camera, { left: -s, right: s, top: s, bottom: -s });
      sun.shadow.camera.updateProjectionMatrix();
      shadowFocus.copy(target);
      sun.position.copy(target).add(sunOffset);
      sun.target.position.copy(target);
      renderer.shadowMap.needsUpdate = true;
      shadowsAt = game.time;
    } else if (quality === 'lite') {
      sun.position.copy(sunOffset);
    }
    wet?.update(camera, renderer);
    renderer.render(scene, camera);
    dirty = false;
    prevView = view;
    prevId = p?.id ?? '';
  }
  const listener = (): Observer => ({
    x: camera.position.x,
    z: camera.position.z,
    alt: camera.position.y,
    rightX: camera.matrixWorld.elements[0],
    rightZ: camera.matrixWorld.elements[2],
  });
  return {
    draw,
    reset,
    zoom,
    listener,
    dispose: () => {
      resize.disconnect();
      canvas.removeEventListener('webglcontextlost', onLoss);
      renderer.dispose();
      renderer.forceContextLoss();
    },
  };
}
