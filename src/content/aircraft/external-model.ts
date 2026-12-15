import * as T from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import catalog from './external-catalog.json';

export const externalModels = catalog.models;
export const externalLiveries = catalog.liveries;
export type ExternalLivery = (typeof externalLiveries)[number];

const loader = new GLTFLoader();
const textures = new T.TextureLoader();
const models = new Map<string, Promise<T.Group>>();
const asset = (name: string): string => import.meta.env.BASE_URL + '__aircraft/' + name;

export interface ImportedAircraft {
  group: T.Group;
  triangles: number;
  sourceSize: T.Vector3;
  slots: string[];
  paint: (livery: ExternalLivery | null) => Promise<number>;
  customPaint: (slot: string, url: string) => Promise<number>;
}

/** Instances share immutable geometry and original maps, but never paint materials. */
export async function importAircraft(id: string): Promise<ImportedAircraft> {
  if (!externalModels.some((m) => m.id === id)) throw new Error('Unknown model ' + id);
  let pending = models.get(id);
  if (!pending) {
    pending = loader.loadAsync(asset(id + '.glb')).then((gltf) => gltf.scene);
    models.set(id, pending);
    void pending.catch(() => models.delete(id));
  }
  const original = await pending;
  const scene = original.clone(true);
  scene.updateMatrixWorld(true);
  const bounds = new T.Box3().setFromObject(scene);
  const size = bounds.getSize(new T.Vector3());
  if (!Number.isFinite(size.length()) || size.length() === 0) throw new Error('Invalid model bounds');
  const group = new T.Group();
  const center = bounds.getCenter(new T.Vector3());
  scene.position.sub(center);
  group.add(scene);
  // Uniform normalization for the private viewer. Game-space axis and
  // true-dimension calibration are separate, per-model adapter work.
  group.scale.setScalar(38 / Math.max(size.x, size.z));
  let triangles = 0;
  const materialCopies = new Map<T.Material, T.Material>();
  const originalMaps = new Map<T.MeshStandardMaterial, T.Texture>();
  const slots = new Map<string, Set<T.MeshStandardMaterial>>();
  function copy(material: T.Material): T.Material {
    const existing = materialCopies.get(material);
    if (existing) return existing;
    const instance = material.clone();
    materialCopies.set(material, instance);
    if (instance instanceof T.MeshStandardMaterial && instance.map) {
      const slot =
        typeof instance.userData.paintSlot === 'string'
          ? instance.userData.paintSlot
          : instance.map.name;
      if (slot) {
        const set = slots.get(slot) ?? new Set<T.MeshStandardMaterial>();
        set.add(instance);
        slots.set(slot, set);
        originalMaps.set(instance, instance.map);
      }
    }
    return instance;
  }
  scene.traverse((object) => {
    if (!(object instanceof T.Mesh)) return;
    const geometry = object.geometry as T.BufferGeometry;
    triangles += (geometry.index?.count ?? geometry.getAttribute('position').count) / 3;
    const material = object.material as T.Material | T.Material[];
    object.material = Array.isArray(material) ? material.map(copy) : copy(material);
  });
  let generation = 0;
  let active: T.Texture | undefined;
  function reset(): void {
    active?.dispose();
    active = undefined;
    for (const [material, map] of originalMaps) {
      material.map = map;
      material.needsUpdate = true;
    }
  }
  async function apply(slot: string, url: string): Promise<number> {
    const materials = slots.get(slot);
    if (!materials?.size) throw new Error('Missing paint slot: ' + slot);
    const token = ++generation;
    const texture = await textures.loadAsync(url);
    if (token !== generation) {
      texture.dispose();
      return 0;
    }
    reset();
    const template = originalMaps.get([...materials][0]!)!;
    texture.flipY = template.flipY;
    texture.colorSpace = T.SRGBColorSpace;
    texture.wrapS = template.wrapS;
    texture.wrapT = template.wrapT;
    texture.repeat.copy(template.repeat);
    texture.offset.copy(template.offset);
    texture.rotation = template.rotation;
    texture.anisotropy = 8;
    active = texture;
    for (const material of materials) {
      material.map = texture;
      material.needsUpdate = true;
    }
    return materials.size;
  }
  return {
    group,
    triangles,
    sourceSize: size,
    slots: [...slots.keys()],
    async paint(livery) {
      if (!livery) {
        ++generation;
        reset();
        return 0;
      }
      if (livery.model !== id) throw new Error('Livery UV layout belongs to a different aircraft');
      return apply(livery.slot, asset(id + '-' + livery.id + '.png'));
    },
    customPaint: apply,
  };
}
