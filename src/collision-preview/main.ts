import * as T from 'three';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';
import { impactEffect } from '../tower/impact-effect';
import { loadViewerAircraft, viewerAircraftParts } from '../tower/real-aircraft';
import { airNoseContact } from './air-nose-contact';
import { groundContact } from './ground-contact';
import { contactAt, fetchExplosion, fireDelay, groundContactSound } from './sound';
import { breakWing } from './wing-break';
import './preview.css';

const stage = document.querySelector<HTMLElement>('#stage')!;
const loading = document.querySelector<HTMLElement>('#loading')!;
const cue = document.querySelector<HTMLElement>('#cue')!;
const playButton = document.querySelector<HTMLButtonElement>('#play')!;
const viewButton = document.querySelector<HTMLButtonElement>('#view')!;
const volume = document.querySelector<HTMLInputElement>('#volume')!;
const scenario = document.querySelector<HTMLSelectElement>('#scenario')!;
const duration = 4.4;

function flight(
  model: T.Group,
  side: 1 | -1,
  speed: number,
  cutFraction: number,
): (time: number) => void {
  const { tip, update } = breakWing(model, side, cutFraction);
  const heading = -side * 0.14;
  const contact = tip.clone().applyAxisAngle(T.Object3D.DEFAULT_UP, heading).negate();
  const approach = new T.Vector3(side * 2.8, 0, -speed);
  return (time) => {
    model.position.copy(contact);
    model.rotation.set(0, heading, 0, 'YXZ');
    const relative = time - contactAt;
    if (relative < 0) {
      model.position.addScaledVector(approach, relative);
      update(relative);
      return;
    }
    const reaction = Math.min(relative * 2, 1);
    model.position.x -= side * relative * 8.8;
    model.position.y -= relative ** 2 * (side > 0 ? 3.1 : 4.1);
    model.position.z -= relative * speed * 0.76;
    model.rotation.y -= side * reaction * 0.17;
    model.rotation.z += side * reaction * (side > 0 ? 0.29 : 0.53);
    model.rotation.x -= reaction * 0.2;
    update(relative - 0.015);
  };
}

function fragments(scene: T.Scene): (time: number, origin: T.Vector3, ground: boolean) => void {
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
  return (time, origin, ground) => {
    const age = time - contactAt;
    for (const [i, { mesh, spark, velocity }] of pieces.entries()) {
      const life = spark ? 0.23 + (i % 5) * 0.07 : 2.6;
      mesh.visible = age >= 0 && age < life && (!ground || i % 2 === 0);
      if (!mesh.visible) continue;
      mesh.position.copy(origin).addScaledVector(velocity, age * (ground ? 0.24 : 1));
      mesh.position.y -= age * age * (spark ? 2 : 5);
      if (ground && mesh.position.y < 0) mesh.position.y = 0.02;
      mesh.rotation.set(i + age * 12, age * 3, i * 0.4 + age * 8);
      if (spark) mesh.scale.set(0.11, 0.11, 0.9 * (1 - age / life));
      else mesh.scale.set(0.44 + (i % 3) * 0.28, 0.12, 0.85);
    }
  };
}

async function start(): Promise<void> {
  const renderer = new T.WebGLRenderer({ antialias: true });
  renderer.localClippingEnabled = true;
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
  sun.castShadow = true;
  sun.shadow.mapSize.set(1536, 1536);
  sun.shadow.camera.left = sun.shadow.camera.bottom = -65;
  sun.shadow.camera.right = sun.shadow.camera.top = 65;
  sun.shadow.camera.far = 250;
  sun.shadow.normalBias = 0.04;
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
  const explosionData = fetchExplosion().catch((error: unknown) => {
    console.warn('Collision preview explosion', error);
    return undefined;
  });
  const models = await loadViewerAircraft();
  function airborne(type: 'B788' | 'DH8D'): T.Group {
    const model = models.get(type)!.clone(true);
    for (const gear of viewerAircraftParts(model).gear) gear.visible = false;
    return model;
  }
  const left = airborne('B788');
  const right = airborne('DH8D');
  const noseContact = airNoseContact(scene, airborne('B788'), airborne('DH8D'));
  const ground = groundContact(
    scene,
    models.get('B788')!.clone(true),
    models.get('DH8D')!.clone(true),
  );
  scene.add(left, right);
  const moveLeft = flight(left, 1, 19, 0.68);
  const moveRight = flight(right, -1, 13, 0.7);
  const showImpact = impactEffect(scene);
  const showFragments = fragments(scene);
  const impact = { first: 'B788', second: 'DH8D', x: 0, y: 0, z: 0 };
  const airContact = new T.Vector3();
  let viewportWidth = 0;
  let viewportHeight = 0;
  let overhead = false;
  let time = 0;
  let frame = 0;
  let playRequest = 0;
  let audio: AudioContext | undefined;
  let groundSound: AudioBuffer | undefined;
  const sources = new Set<AudioBufferSourceNode>();
  let blastBuffer: Promise<AudioBuffer | undefined> | undefined;
  let output: GainNode | undefined;

  function render(): void {
    const taxi = scenario.value === 'ground';
    const nose = scenario.value === 'air-nose';
    ground.group.visible = taxi;
    noseContact.group.visible = nose;
    left.visible = right.visible = !taxi && !nose;
    renderer.shadowMap.enabled = taxi;
    const width = stage.clientWidth;
    const height = stage.clientHeight;
    camera.aspect = width / Math.max(1, height);
    const distance = Math.max(1, 1.45 / camera.aspect);
    const offset: [number, number, number] = overhead
      ? [0, taxi || nose ? 171 : 140, 0.1]
      : taxi
        ? [100, 42, 37]
        : nose
          ? [102, 32, 39]
          : [61, 67, 102];
    camera.position.set(...offset);
    camera.position.multiplyScalar(distance);
    const relative = Math.max(0, time - contactAt);
    camera.lookAt(0, taxi ? 2 : -1, taxi ? 5 : nose ? 7 - 7 * relative : -8 - 4 * relative);
    camera.updateProjectionMatrix();
    if (width !== viewportWidth || height !== viewportHeight) {
      renderer.setSize(width, height, false);
      viewportWidth = width;
      viewportHeight = height;
    }
    if (taxi) ground.update(time);
    else if (nose) noseContact.update(time);
    else {
      moveLeft(time);
      moveRight(time);
    }
    showFragments(time, taxi ? ground.point : airContact, taxi);
    const fireAge = time - contactAt - fireDelay;
    showImpact(!taxi && fireAge > 0 ? impact : undefined, Math.max(0, fireAge));
    renderer.render(scene, camera);
  }
  function stopSound(): void {
    for (const source of sources) source.stop();
    sources.clear();
  }
  function playSound(
    ac: AudioContext,
    destination: GainNode,
    data: AudioBuffer,
    when: number,
    level: number,
    offset = 0,
  ): void {
    const gain = ac.createGain();
    gain.gain.value = level;
    gain.connect(destination);
    const track = ac.createBufferSource();
    track.buffer = data;
    track.connect(gain);
    track.onended = () => {
      track.disconnect();
      gain.disconnect();
      sources.delete(track);
    };
    sources.add(track);
    track.start(when, offset);
  }
  async function play(): Promise<void> {
    const current = ++playRequest;
    const taxi = scenario.value === 'ground';
    const nose = scenario.value === 'air-nose';
    const contactLabel = taxi ? '接触・停止' : nose ? '機首が接触' : '翼端が接触';
    const damageLabel = nose ? '機首・後部胴体が損傷' : '翼が破断';
    cancelAnimationFrame(frame);
    stopSound();
    try {
      audio ??= new AudioContext();
      const ac = audio;
      await ac.resume();
      if (!taxi) {
        blastBuffer ??= explosionData
          .then((data) => (data ? ac.decodeAudioData(data) : undefined))
          .catch((error: unknown) => {
            console.warn('Collision preview audio decode', error);
            return undefined;
          });
      }
      const blast = taxi ? undefined : await blastBuffer;
      if (current !== playRequest) return;
      if (!output) {
        output = ac.createGain();
        output.connect(ac.destination);
      }
      if (ac.state === 'running') {
        output.gain.value = volume.valueAsNumber / 100;
        const when = ac.currentTime + contactAt;
        if (taxi) {
          groundSound ??= groundContactSound(ac);
          playSound(ac, output, groundSound, when, 0.72);
        } else if (blast) {
          // Start close to the transient, skipping the recorder's lead-in.
          playSound(ac, output, blast, when + fireDelay, 0.9, 0.585);
        }
      }
    } catch {
      // The animation remains available if the browser cannot open audio.
    }
    if (current !== playRequest) return;
    playButton.textContent = '最初から再生';
    const began = performance.now();
    function draw(now: number): void {
      time = Math.min(duration, (now - began) / 1000);
      const label =
        time < contactAt ? '接近' : taxi || time < contactAt + 0.18 ? contactLabel : damageLabel;
      if (cue.textContent !== label) cue.textContent = label;
      render();
      if (time < duration) frame = requestAnimationFrame(draw);
    }
    frame = requestAnimationFrame(draw);
  }
  volume.addEventListener('input', () => {
    if (output) output.gain.value = volume.valueAsNumber / 100;
  });
  scenario.addEventListener('change', () => {
    ++playRequest;
    cancelAnimationFrame(frame);
    stopSound();
    time = 0;
    cue.textContent = '';
    playButton.textContent = '音を出して再生';
    render();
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
  playButton.disabled = viewButton.disabled = scenario.disabled = false;
  render();
}

void start().catch((error: unknown) => {
  loading.hidden = false;
  loading.textContent = '3Dプレビューを読み込めませんでした。';
  console.warn('Collision preview', error);
});
