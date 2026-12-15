import * as T from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { airliner } from './airliner';
import { modelIds, modelProfile, type ModelId } from '../content/aircraft/model-registry';

export function modelViewer(root: HTMLElement, requested: string | null): void {
  const ids = modelIds();
  const selected = ids.find((id) => id === requested) ?? 'A388';
  root.style.cssText = 'height:100dvh;display:flex;flex-direction:column;background:#131b26';
  const toolbar = document.createElement('div');
  toolbar.style.cssText =
    'display:flex;gap:8px;align-items:center;flex-wrap:wrap;padding:10px 16px;background:#111827';
  const info = document.createElement('span');
  const select = document.createElement('select');
  select.setAttribute('aria-label', 'Aircraft model');
  for (const id of ids) {
    const option = document.createElement('option');
    option.value = id;
    option.textContent = modelProfile(id).name;
    select.append(option);
  }
  select.value = selected;
  toolbar.append(select, info);
  root.replaceChildren(toolbar);
  const host = document.createElement('div');
  host.style.cssText = 'flex:1;min-height:0;position:relative';
  root.append(host);
  const renderer = new T.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.toneMapping = T.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.15;
  renderer.outputColorSpace = T.SRGBColorSpace;
  renderer.setClearColor('#a6b5c5');
  renderer.domElement.style.cssText = 'display:block;width:100%;height:100%';
  host.append(renderer.domElement);
  const scene = new T.Scene();
  const camera = new T.OrthographicCamera(-27, 27, 20, -20, 0.1, 1000);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.target.set(0, 1, 0);
  scene.add(new T.HemisphereLight('#f0f7ff', '#68778c', 2.2));
  const sun = new T.DirectionalLight('#fff2e0', 3.3);
  sun.position.set(-22, 38, -29);
  scene.add(sun);
  const fill = new T.DirectionalLight('#c9dcff', 1.6);
  fill.position.set(25, 14, 18);
  scene.add(fill);
  let model: T.Group | undefined;
  let extent = 25;
  function resize(): void {
    const width = Math.max(1, host.clientWidth);
    const height = Math.max(1, host.clientHeight);
    renderer.setSize(width, height, false);
    const ratio = width / height;
    camera.left = -extent * Math.max(1, ratio);
    camera.right = -camera.left;
    camera.top = extent * Math.max(1, 1 / ratio);
    camera.bottom = -camera.top;
    camera.updateProjectionMatrix();
  }
  function view(name: string): void {
    const positions: Record<string, [number, number, number]> = {
      perspective: [50, 23, -62],
      front: [0, 1, -90],
      side: [90, 1, 0],
      top: [0, 90, 0.01],
      rear: [0, 1, 90],
    };
    camera.position.set(...(positions[name] ?? positions.perspective!));
    camera.lookAt(controls.target);
    controls.update();
  }
  function load(id: ModelId): void {
    if (model) scene.remove(model);
    const data = modelProfile(id);
    model = airliner('JAL', id);
    scene.add(model);
    extent = Math.max(38, data.wing.half * 2) * 0.53;
    info.textContent = data.length + ' m / ' + data.span + ' m';
    view('perspective');
    resize();
    root.dataset.modelReady = id;
  }
  select.onchange = () => load(select.value as ModelId);
  for (const name of ['perspective', 'front', 'side', 'top', 'rear']) {
    const button = document.createElement('button');
    button.textContent = name;
    button.dataset.view = name;
    button.onclick = () => view(name);
    toolbar.append(button);
  }
  const back = document.createElement('a');
  back.href = location.pathname;
  back.textContent = 'ゲームへ';
  back.style.color = '#c2e0ff';
  toolbar.append(back);
  new ResizeObserver(resize).observe(host);
  load(selected);
  renderer.setAnimationLoop(() => {
    controls.update();
    renderer.render(scene, camera);
  });
}
