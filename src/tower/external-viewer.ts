import * as T from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import {
  externalModels,
  externalLiveries,
  importAircraft,
  type ImportedAircraft,
} from '../content/aircraft/external-model';

/** Dev-only viewer: the same meshes, independent material instances and paint slots. */
export function externalViewer(root: HTMLElement, requested: string | null): void {
  root.style.cssText = 'height:100dvh;display:flex;flex-direction:column;background:#131b26';
  const toolbar = document.createElement('div');
  toolbar.style.cssText =
    'display:flex;gap:8px;align-items:center;flex-wrap:wrap;padding:10px;background:#111827';
  const modelSelect = document.createElement('select');
  modelSelect.setAttribute('aria-label', 'External aircraft');
  const paintSelect = document.createElement('select');
  paintSelect.setAttribute('aria-label', 'Airline livery');
  const slotSelect = document.createElement('select');
  slotSelect.setAttribute('aria-label', 'Custom texture slot');
  const upload = document.createElement('input');
  upload.type = 'file';
  upload.accept = 'image/png,image/jpeg';
  upload.setAttribute('aria-label', 'Custom livery image');
  const info = document.createElement('span');
  function option(select: HTMLSelectElement, value: string, name = value): void {
    const opt = document.createElement('option');
    opt.value = value;
    opt.textContent = name;
    select.append(opt);
  }
  for (const item of externalModels) option(modelSelect, item.id);
  modelSelect.value = externalModels.some((m) => m.id === requested) ? requested! : 'A388';
  toolbar.append(modelSelect, paintSelect, slotSelect, upload, info);
  root.replaceChildren(toolbar);
  const host = document.createElement('div');
  host.style.cssText = 'flex:1;min-height:0;position:relative';
  root.append(host);
  const renderer = new T.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.outputColorSpace = T.SRGBColorSpace;
  renderer.toneMapping = T.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.setClearColor('#b4c2d0');
  host.append(renderer.domElement);
  const scene = new T.Scene();
  const camera = new T.OrthographicCamera(-23, 23, 23, -23, 0.1, 1000);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  scene.add(new T.HemisphereLight('#f0f7ff', '#68778c', 2.5));
  const sun = new T.DirectionalLight('#fff2e0', 3);
  sun.position.set(-22, 38, -29);
  scene.add(sun);
  const fill = new T.DirectionalLight('#c9dcff', 1.4);
  fill.position.set(25, 14, 18);
  scene.add(fill);
  function resize(): void {
    const width = Math.max(1, host.clientWidth);
    const height = Math.max(1, host.clientHeight);
    renderer.setSize(width, height);
    const ratio = width / height;
    camera.left = -23 * Math.max(1, ratio);
    camera.right = -camera.left;
    camera.top = 23 * Math.max(1, 1 / ratio);
    camera.bottom = -camera.top;
    camera.updateProjectionMatrix();
  }
  function view(name: string): void {
    const positions: Record<string, [number, number, number]> = {
      perspective: [50, 23, -62],
      front: [0, 0, -90],
      side: [90, 0, 0],
      top: [0, 90, 0.01],
      rear: [0, 0, 90],
    };
    camera.position.set(...(positions[name] ?? positions.perspective!));
    controls.target.set(0, 0, 0);
    camera.lookAt(controls.target);
    controls.update();
  }
  let current: ImportedAircraft | undefined;
  let request = 0;
  async function load(): Promise<void> {
    const id = modelSelect.value;
    const token = ++request;
    delete root.dataset.modelReady;
    delete root.dataset.paintReady;
    paintSelect.disabled = upload.disabled = true;
    info.textContent = 'Loading ' + id;
    try {
      const next = await importAircraft(id);
      if (token !== request) return;
      if (current) scene.remove(current.group);
      current = next;
      scene.add(next.group);
      paintSelect.replaceChildren();
      option(paintSelect, 'original', 'Original paint');
      for (const livery of externalLiveries.filter((l) => l.model === id)) {
        option(paintSelect, livery.id, livery.name);
      }
      slotSelect.replaceChildren();
      for (const slot of next.slots) option(slotSelect, slot);
      const primary = externalLiveries.find((l) => l.model === id)?.slot;
      if (primary) slotSelect.value = primary;
      paintSelect.disabled = upload.disabled = false;
      info.textContent = id + ' / ' + Math.round(next.triangles).toLocaleString() + ' triangles';
      root.dataset.modelReady = id;
      root.dataset.paintReady = 'original';
      root.dataset.triangles = String(next.triangles);
      root.dataset.sourceSize = next.sourceSize.toArray().join(',');
      view('perspective');
      resize();
    } catch (error) {
      if (token === request) info.textContent = String(error) + ' — run import_external.py';
    }
  }
  modelSelect.onchange = () => {
    void load();
  };
  paintSelect.onchange = () => {
    const instance = current;
    if (!instance) return;
    const id = paintSelect.value;
    const livery = externalLiveries.find((l) => l.model === modelSelect.value && l.id === id);
    delete root.dataset.paintReady;
    void instance
      .paint(livery ?? null)
      .then((count) => {
        if (instance !== current || paintSelect.value !== id) return;
        root.dataset.paintReady = id;
        root.dataset.paintMaterials = String(count);
      })
      .catch((error: unknown) => {
        info.textContent = String(error);
      });
  };
  upload.onchange = () => {
    const file = upload.files?.[0];
    if (!file || !current) return;
    const url = URL.createObjectURL(file);
    void current
      .customPaint(slotSelect.value, url)
      .then((count) => {
        info.textContent = 'Custom paint applied to ' + count + ' materials';
      })
      .catch((error: unknown) => {
        info.textContent = String(error);
      })
      .finally(() => URL.revokeObjectURL(url));
  };
  for (const name of ['perspective', 'front', 'side', 'top', 'rear']) {
    const button = document.createElement('button');
    button.dataset.view = name;
    button.textContent = name;
    button.onclick = () => view(name);
    toolbar.append(button);
  }
  const rotate = document.createElement('button');
  rotate.textContent = 'Rotate model 90°';
  rotate.onclick = () => {
    if (current) current.group.rotation.y += Math.PI / 2;
  };
  toolbar.append(rotate);
  new ResizeObserver(resize).observe(host);
  resize();
  void load();
  renderer.setAnimationLoop(() => {
    controls.update();
    renderer.render(scene, camera);
  });
}
