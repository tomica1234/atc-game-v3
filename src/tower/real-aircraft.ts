import * as T from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { aircraft, getAircraftDefinition, type Aircraft } from '../content/aircraft/catalog';
import { upgradeLegacyGlb } from './legacy-gltf';

interface PreviewModel {
  id: string;
  file: string;
  bytes: number;
  bundled?: boolean;
}

const preview = `${import.meta.env.BASE_URL}aircraft-preview/`;
const propeller = /^(propL|propR)(?:_\d+)?$/i;
const sourceGear = /^gear_\d+/i;
const loader = new GLTFLoader();
let templates: Promise<ReadonlyMap<Aircraft, T.Group>> | undefined;

function singleMaterialMesh(node: T.Object3D): node is T.Mesh<T.BufferGeometry, T.Material> {
  return (
    node instanceof T.Mesh &&
    node.geometry instanceof T.BufferGeometry &&
    node.material instanceof T.Material
  );
}

/** Combine compatible rigid parts once, retaining the viewer's geometry and paint. */
function combineOpaqueParts(model: T.Group): void {
  const batches = new Map<string, T.Mesh<T.BufferGeometry, T.Material>[]>();
  model.updateMatrixWorld(true);
  model.traverse((node) => {
    if (
      !singleMaterialMesh(node) ||
      node.material.transparent ||
      sourceGear.test(node.material.name) ||
      node.matrixWorld.determinant() <= 0
    )
      return;
    for (let parent: T.Object3D | null = node; parent !== null; parent = parent.parent) {
      if (propeller.test(parent.name)) return;
    }
    const geometry = node.geometry;
    const attributes = Object.entries(geometry.attributes)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([name, a]) => `${name}:${a.array.constructor.name}:${a.itemSize}:${a.normalized}`);
    const key = [node.material.uuid, Boolean(geometry.index), ...attributes].join('|');
    const batch = batches.get(key);
    if (batch) batch.push(node);
    else batches.set(key, [node]);
  });
  const rootInverse = model.matrixWorld.clone().invert();
  for (const batch of batches.values()) {
    if (batch.length < 2) continue;
    const parts = batch.map((mesh) =>
      mesh.geometry.clone().applyMatrix4(rootInverse.clone().multiply(mesh.matrixWorld)),
    );
    const merged = mergeGeometries(parts);
    parts.forEach((part) => part.dispose());
    if (!merged) continue;
    const mesh = new T.Mesh(merged, batch[0]!.material);
    model.add(mesh);
    for (const part of batch) part.removeFromParent();
  }
}

async function load(type: Aircraft, entry: PreviewModel): Promise<T.Group> {
  const response = await fetch(preview + entry.file);
  if (!response.ok) throw new Error(`Could not load ${type}: ${response.status}`);
  const data = await response.arrayBuffer();
  if (data.byteLength !== entry.bytes) throw new Error(`Invalid model size for ${type}`);
  const { scene: source } = await loader.parseAsync(upgradeLegacyGlb(data), '');
  combineOpaqueParts(source);
  const bounds = new T.Box3().setFromObject(source);
  const depth = bounds.max.z - bounds.min.z;
  if (!Number.isFinite(depth) || depth < 1) throw new Error(`Invalid model bounds for ${type}`);
  const { length, ground } = getAircraftDefinition(type);
  const center = bounds.getCenter(new T.Vector3());
  const scale = length / depth;
  const template = new T.Group();
  template.name = `viewer-${type}`;
  template.add(source);
  source.scale.multiplyScalar(scale);
  source.position.set(-center.x * scale, -ground - bounds.min.y * scale, -center.z * scale);
  source.traverse((node) => {
    if (node instanceof T.Mesh) {
      node.castShadow = true;
      node.receiveShadow = true;
    }
  });
  return template;
}

export function loadViewerAircraft(): Promise<ReadonlyMap<Aircraft, T.Group>> {
  return (templates ??= (async () => {
    const response = await fetch(`${preview}catalog.json`, { cache: 'no-cache' });
    if (!response.ok) throw new Error(`Could not load aircraft catalog: ${response.status}`);
    const catalog = (await response.json()) as { models: PreviewModel[] };
    const entries = await Promise.all(
      (Object.keys(aircraft) as Aircraft[]).map(async (type) => {
        const entry = catalog.models.find((model) => model.id === type && model.bundled);
        if (!entry) throw new Error(`No viewer asset for ${type}`);
        return [type, await load(type, entry)] as const;
      }),
    );
    return new Map(entries);
  })().catch((error: unknown) => {
    templates = undefined;
    throw error;
  }));
}

export function viewerAircraftParts(model: T.Group): {
  gear: T.Mesh[];
  props: T.Object3D[];
} {
  const gear: T.Mesh[] = [];
  const props: T.Object3D[] = [];
  model.traverse((node) => {
    if (singleMaterialMesh(node) && sourceGear.test(node.material.name)) {
      gear.push(node);
    }
    if (propeller.test(node.name) && !propeller.test(node.parent?.name ?? '')) props.push(node);
  });
  return { gear, props };
}
