import * as T from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import type { Aircraft } from './operations';
import { upgradeLegacyGlb } from './legacy-gltf';

interface SourceModel {
  file: string;
  bytes: number;
}

const revision = 'dd53267690c6a4ecbb290a3acf0284333a5d68a9';
const source = 'Flightradar24/fr24-3d-models';
const models: Partial<Record<Aircraft, SourceModel>> = {
  B738: { file: 'b738.glb', bytes: 3014225 },
  B788: { file: 'b788.glb', bytes: 2254139 },
  E170: { file: 'e170.glb', bytes: 2570387 },
  DH8D: { file: 'q400.glb', bytes: 2374135 },
};
const loaded = new Map<Aircraft, Promise<T.Group>>();

async function modelData(model: SourceModel): Promise<ArrayBuffer> {
  const bundled = `${import.meta.env.BASE_URL}aircraft-preview/models/${model.file}`;
  try {
    const response = await fetch(bundled);
    if (response.ok) {
      const data = await response.arrayBuffer();
      if (data.byteLength === model.bytes) return data;
    }
  } catch {
    // Development servers do not contain the build-time copied models.
  }
  const url = `https://raw.githubusercontent.com/${source}/${revision}/models/${model.file}`;
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Could not load aircraft model: ${response.status}`);
  const data = await response.arrayBuffer();
  if (data.byteLength !== model.bytes) throw new Error('Aircraft model size mismatch');
  return data;
}

function load(type: Aircraft): Promise<T.Group> {
  const cached = loaded.get(type);
  if (cached) return cached;
  const sourceModel = models[type];
  if (!sourceModel) return Promise.reject(new Error(`No real model for ${type}`));
  const promise = modelData(sourceModel).then(async (data) => {
    const loader = new GLTFLoader();
    const parsed = await loader.parseAsync(upgradeLegacyGlb(data), '');
    const group = parsed.scene;
    group.traverse((object) => {
      if (object instanceof T.Mesh) {
        object.castShadow = true;
        object.receiveShadow = true;
      }
    });
    return group;
  });
  loaded.set(type, promise);
  promise.catch(() => loaded.delete(type));
  return promise;
}

/** Replace the close-up procedural shell after the actual model has loaded. */
export function attachRealAircraft(
  host: T.Group,
  type: Aircraft,
  length: number,
  groundHeight: number,
): void {
  void load(type)
    .then((template) => {
      const model = template.clone(true);
      model.updateMatrixWorld(true);
      const bounds = new T.Box3().setFromObject(model);
      const size = bounds.getSize(new T.Vector3());
      if (!Number.isFinite(size.z) || size.z < 1)
        throw new Error(`Invalid aircraft model bounds for ${type}`);

      // The source glTFs share a Z-forward orientation; align their wheel
      // contact point and centerline with the game's metre-based flight path.
      const scale = length / size.z;
      const center = bounds.getCenter(new T.Vector3());
      model.scale.setScalar(scale);
      model.position.set(
        -center.x * scale,
        -groundHeight - bounds.min.y * scale,
        -center.z * scale,
      );
      model.traverse((object) => {
        if (/^(shadow|Hemi)(_|$)/i.test(object.name)) object.visible = false;
      });
      model.name = `source-${type}`;
      model.userData.sourceAircraft = true;
      host.add(model);
      const fallback = host.getObjectByName('procedural');
      if (fallback) {
        const gear = fallback.getObjectByName('gear');
        for (const child of fallback.children) child.visible = child === gear;
      }
      model.traverse((object) => {
        if (object !== model && /^(shadow|Hemi)(_|$)/i.test(object.name)) object.visible = false;
        if (/^(leftgear|rightgear|nosegear)$/i.test(object.name)) object.visible = false;
      });
    })
    .catch((error: unknown) => {
      console.warn(`Using fallback model for ${type}`, error);
    });
}
