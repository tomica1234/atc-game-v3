import * as T from 'three';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';
import { impactEffect } from '../tower/impact-effect';
import { loadViewerAircraft } from '../tower/real-aircraft';
import { contactAt, contactSound, fireDelay } from './sound';
import './preview.css';

const stage = document.querySelector<HTMLElement>('#stage')!;
const loading = document.querySelector<HTMLElement>('#loading')!;
const cue = document.querySelector<HTMLElement>('#cue')!;
const playButton = document.querySelector<HTMLButtonElement>('#play')!;
const viewButton = document.querySelector<HTMLButtonElement>('#view')!;
const volume = document.querySelector<HTMLInputElement>('#volume')!;
const duration = 4.4;

/** Locate the most outboard vertex of the actual airframe. */
function wingtip(aircraft: T.Group, side: number): T.Vector3 {
  aircraft.updateMatrixWorld(true);
  const tip = new T.Vector3();
  const vertex = new T.Vector3();
  aircraft.traverse((object) => {
    if (!(object instanceof T.Mesh)) return;
    const geometry: unknown = object.geometry;
    if (!(geometry instanceof T.BufferGeometry)) return;
    const positions: unknown = geometry.getAttribute('position');
    if (!(
      positions instanceof T.BufferAttribute || positions instanceof T.InterleavedBufferAttribute
    ))
      return;
    for (let i = 0; i < positions.count; i++) {
      vertex.fromBufferAttribute(positions, i).applyMatrix4(object.matrixWorld);
      if (vertex.x * side > tip.x * side) tip.copy(vertex);
    }
  });
  return tip;
}

function flight(model: T.Group, side: number, speed: number): (time: number) => void {
  const tip = wingtip(model, side);
  const heading = -side * 0.14;
  const contact = tip.clone().applyAxisAngle(T.Object3D.DEFAULT_UP, heading).negate();
  const approach = new T.Vector3(side * 2.8, 0, -speed);
  return (time) => {
    model.position.copy(contact);
    model.rotation.set(0, heading, 0, 'YXZ');
    const relative = time - contactAt;
    if (relative < 0) {
      model.position.addScaledVector(approach, relative);
      return;
    }
    const reaction = Math.min(relative * 2, 1);
    model.position.x -= side * relative * 8.8;
    model.position.y -= relative ** 2 * (side > 0 ? 3.1 : 4.1);
    model.position.z -= relative * speed * 0.76;
    model.rotation.y -= side * reaction * 0.17;
    model.rotation.z += side * reaction * (side > 0 ? 0.29 : 0.53);
    model.rotation.x -= reaction * 0.2;
  };
}

function fragments(scene: T.Scene): (time: number) => void {
  const material = new T.MeshStandardMaterial({
    color: '#a3a8aa',
    roughness: 0.6,
    metalness: 0.42,
  });
  const hot = new T.MeshBasicMaterial({ color: '#ffbb67', toneMapped: false });
  const shape = new T.BoxGeometry(1, 1, 1);
  const pieces = Array.from({ length: 20 }, (_, i) => {
    const spark = i < 13;
    const mesh = new T.Mesh(shape, spark ? hot : material);
    mesh.visible = false;
    scene.add(mesh);
    const angle = i * 2.39996;
    const spread = spark ? 22 + (i % 6) * 4 : 5 + (i % 4) * 2.8;
    return {
      mesh,
      spark,
      velocity: new T.Vector3(
        Math.cos(angle) * spread,
        1.2 + (i % 5) * 2.3,
        Math.sin(angle) * spread - 8,
      ),
    };
  });
  return (time) => {
    const age = time - contactAt;
    for (const [i, { mesh, spark, velocity }] of pieces.entries()) {
      const life = spark ? 0.23 + (i % 5) * 0.07 : 2.6;
      mesh.visible = age >= 0 && age < life;
      if (!mesh.visible) continue;
      mesh.position.copy(velocity).multiplyScalar(age);
      mesh.position.y -= age * age * (spark ? 2 : 5);
      mesh.rotation.set(i + age * 12, age * 3, i * 0.4 + age * 8);
      if (spark) mesh.scale.set(0.11, 0.11, 0.9 * (1 - age / life));
      else mesh.scale.set(0.44 + (i % 3) * 0.28, 0.12, 0.85);
    }
  };
}

async function start(): Promise<void> {
  const renderer = new T.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 1.75));
  renderer.toneMapping = T.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.domElement.setAttribute('aria-label', '787-8とQ400の機体接触');
  stage.prepend(renderer.domElement);
  const scene = new T.Scene();
  scene.background = new T.Color('#829eb4');
  const camera = new T.PerspectiveCamera(37, 1, 0.5, 2400);
  scene.add(new T.HemisphereLight('#f3f7ff', '#61707e', 1.8));
  const sun = new T.DirectionalLight('#fff3df', 2.8);
  sun.position.set(-65, 100, -90);
  scene.add(sun);
  let ready = false;
  const skyUrl = `${import.meta.env.BASE_URL}environment/kloofendal_48d_partly_cloudy_puresky.hdr`;
  void new HDRLoader()
    .loadAsync(skyUrl)
    .then((sky) => {
      sky.mapping = T.EquirectangularReflectionMapping;
      scene.background = scene.environment = sky;
      scene.backgroundIntensity = 0.81;
      scene.environmentIntensity = 0.55;
      if (ready) render();
    })
    .catch(() => {});
  const models = await loadViewerAircraft();
  const left = models.get('B788')!.clone(true);
  const right = models.get('DH8D')!.clone(true);
  scene.add(left, right);
  const moveLeft = flight(left, 1, 19);
  const moveRight = flight(right, -1, 13);
  const showImpact = impactEffect(scene);
  const showFragments = fragments(scene);
  const impact = { first: 'B788', second: 'DH8D', x: 0, y: 0, z: 0 };
  let viewportWidth = 0;
  let viewportHeight = 0;
  let overhead = false;
  let time = 0;
  let frame = 0;
  let playRequest = 0;
  let audio: AudioContext | undefined;
  let buffer: AudioBuffer | undefined;
  let source: AudioBufferSourceNode | undefined;
  let output: GainNode | undefined;

  function render(): void {
    const width = stage.clientWidth;
    const height = stage.clientHeight;
    camera.aspect = width / Math.max(1, height);
    const distance = Math.max(1, 1.45 / camera.aspect);
    const offset: [number, number, number] = overhead ? [0, 140, 0.1] : [61, 67, 102];
    camera.position.set(...offset);
    camera.position.multiplyScalar(distance);
    camera.lookAt(0, -1, -8 - 4 * Math.max(0, time - contactAt));
    camera.updateProjectionMatrix();
    if (width !== viewportWidth || height !== viewportHeight) {
      renderer.setSize(width, height, false);
      viewportWidth = width;
      viewportHeight = height;
    }
    moveLeft(time);
    moveRight(time);
    showFragments(time);
    const fireAge = time - contactAt - fireDelay;
    showImpact(fireAge > 0 ? impact : undefined, Math.max(0, fireAge));
    renderer.render(scene, camera);
  }
  function stopSound(): void {
    if (source) {
      source.stop();
      source = undefined;
    }
  }
  async function play(): Promise<void> {
    const current = ++playRequest;
    cancelAnimationFrame(frame);
    stopSound();
    try {
      audio ??= new AudioContext();
      await audio.resume();
      if (current !== playRequest) return;
      buffer ??= contactSound(audio);
      if (!output) {
        output = audio.createGain();
        output.connect(audio.destination);
      }
    } catch {
      // The animation remains available if the browser cannot open audio.
    }
    if (current !== playRequest) return;
    if (audio?.state === 'running' && buffer && output) {
      output.gain.value = volume.valueAsNumber / 100;
      const track = audio.createBufferSource();
      source = track;
      track.buffer = buffer;
      track.connect(output);
      track.onended = () => {
        track.disconnect();
        if (source === track) source = undefined;
      };
      track.start(audio.currentTime + contactAt);
    }
    playButton.textContent = '最初から再生';
    const began = performance.now();
    function draw(now: number): void {
      time = Math.min(duration, (now - began) / 1000);
      const label = time < contactAt ? '接近' : time < contactAt + fireDelay ? '接触' : '接触後';
      if (cue.textContent !== label) cue.textContent = label;
      render();
      if (time < duration) frame = requestAnimationFrame(draw);
    }
    frame = requestAnimationFrame(draw);
  }
  volume.addEventListener('input', () => {
    if (output) output.gain.value = volume.valueAsNumber / 100;
  });
  playButton.addEventListener('click', () => void play());
  viewButton.addEventListener('click', () => {
    overhead = !overhead;
    viewButton.setAttribute('aria-pressed', String(overhead));
    viewButton.textContent = overhead ? '斜めから見る' : '上から見る';
    render();
  });
  new ResizeObserver(render).observe(stage);
  ready = true;
  loading.hidden = true;
  playButton.disabled = viewButton.disabled = false;
  render();
}

void start().catch((error: unknown) => {
  loading.hidden = false;
  loading.textContent = '3Dプレビューを読み込めませんでした。';
  console.warn('Collision preview', error);
});
