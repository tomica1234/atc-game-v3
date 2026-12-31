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

export type ViewerLivery =
  | 'ANA'
  | 'JAL'
  | 'JAIR'
  | 'APJ'
  | 'JST'
  | 'VJC'
  | 'SFJ'
  | 'CEB'
  | 'JTA'
  | 'SKY'
  | 'SNJ'
  | 'JJA'
  | 'TWB'
  | 'AFR'
  | 'BAW'
  | 'CPA'
  | 'EVA'
  | 'KAL'
  | 'QTR'
  | 'SIA'
  | 'SWR'
  | 'THY'
  | 'UAE';

interface PaintSlot {
  file: string;
  slot: string;
}

/** Local, pinned FlightGear textures that the aircraft viewer already offers. */
const viewerLiveries: Partial<Record<Aircraft, Partial<Record<ViewerLivery, PaintSlot>>>> = {
  A320: {
    ANA: { file: 'liveries/a320/ana.png', slot: 'image1' },
    APJ: { file: 'liveries/a320/apj.png', slot: 'image1' },
    JST: { file: 'liveries/a320/jst.png', slot: 'image1' },
    VJC: { file: 'liveries/a320/vjc.png', slot: 'image1' },
    SFJ: { file: 'liveries/a320/sfj.png', slot: 'image1' },
    CEB: { file: 'liveries/a320/ceb.png', slot: 'image1' },
  },
  B738: {
    ANA: { file: 'liveries/b738/ana.png', slot: '_37-800' },
    JAL: { file: 'liveries/b738/jal.png', slot: '_37-800' },
    JTA: { file: 'liveries/b738/jta.png', slot: '_37-800' },
    SKY: { file: 'liveries/b738/sky.png', slot: '_37-800' },
    SNJ: { file: 'liveries/b738/snj.png', slot: '_37-800' },
    JJA: { file: 'liveries/b738/jja.png', slot: '_37-800' },
    TWB: { file: 'liveries/b738/twb.png', slot: '_37-800' },
    KAL: { file: 'liveries/b738/kal.png', slot: '_37-800' },
  },
  B788: {
    ANA: { file: 'liveries/b788/ana-standard.webp', slot: 'BOE' },
    JAL: { file: 'liveries/b788/jal.webp', slot: 'BOE' },
  },
  B77W: {
    ANA: { file: 'liveries/b77w/ana.png', slot: '77W-tex' },
    JAL: { file: 'liveries/b77w/jal.png', slot: '77W-tex' },
    AFR: { file: 'liveries/b77w/afr.png', slot: '77W-tex' },
    BAW: { file: 'liveries/b77w/baw.png', slot: '77W-tex' },
    CPA: { file: 'liveries/b77w/cpa.png', slot: '77W-tex' },
    EVA: { file: 'liveries/b77w/eva.png', slot: '77W-tex' },
    KAL: { file: 'liveries/b77w/kal.png', slot: '77W-tex' },
    QTR: { file: 'liveries/b77w/qtr.png', slot: '77W-tex' },
    SIA: { file: 'liveries/b77w/sia.png', slot: '77W-tex' },
    SWR: { file: 'liveries/b77w/swr.png', slot: '77W-tex' },
    THY: { file: 'liveries/b77w/thy.png', slot: '77W-tex' },
    UAE: { file: 'liveries/b77w/uae.png', slot: '77W-tex' },
  },
  DH8D: {
    ANA: { file: 'liveries/dh8d/akx.webp', slot: 'Q400_House' },
  },
  E170: {
    JAIR: { file: 'liveries/e170/j-air.png', slot: 'blank_png_001' },
  },
};

const preview = `${import.meta.env.BASE_URL}aircraft-preview/`;
const propeller = /^(propL|propR)(?:_\d+)?$/i;
const wingletMesh = /^winglet/i;
const wheelWellMesh = /^(lhww|rhww)$/i;
const retractedWheelName = 'retracted-wheel';
const noseGearBayCoverName = 'nose-gear-bay-cover';
const sourceGear = /^gear_\d+/i;

interface RetractedWheelPlacement {
  cx?: number;
  x: number;
  y: number;
  z: number;
  radius: number;
}

/** Viewer-normalized belly coordinates for airframes with exposed retracted main tires (no outer gear doors). */
const RETRACTED_WHEELS: Partial<Record<Aircraft, RetractedWheelPlacement>> = {
  B738: { x: 1.044, y: -5.07, z: 0.372, radius: 0.49 },
  E170: { x: 1.06, y: -5.19, z: -1.34, radius: 0.52 },
};

const B738_WINGLET_COLORS: Partial<Record<ViewerLivery, number>> = {
  ANA: 0x133b91,
  JAL: 0xf0f3f7,
  JTA: 0xf0f3f7,
  SKY: 0x0e368a,
  SNJ: 0xc0d600,
  JJA: 0xf15a22,
  TWB: 0xd2232a,
  KAL: 0x7cc2da,
};

const loader = new GLTFLoader();
const textureLoader = new T.TextureLoader();
let templates: Promise<ReadonlyMap<Aircraft, T.Group>> | undefined;
let paintTextures: Map<string, T.Texture> | undefined;

function singleMaterialMesh(node: T.Object3D): node is T.Mesh<T.BufferGeometry, T.Material> {
  return (
    node instanceof T.Mesh &&
    node.geometry instanceof T.BufferGeometry &&
    node.material instanceof T.Material
  );
}

function materialMesh(
  node: T.Object3D,
): node is T.Mesh<T.BufferGeometry, T.Material | T.Material[]> {
  return node instanceof T.Mesh && node.geometry instanceof T.BufferGeometry;
}

/** Combine compatible rigid parts once, retaining the viewer's geometry and paint. */
function combineOpaqueParts(model: T.Group): void {
  const batches = new Map<string, T.Mesh<T.BufferGeometry, T.Material>[]>();
  model.updateMatrixWorld(true);
  model.traverse((node) => {
    if (
      !singleMaterialMesh(node) ||
      !node.visible ||
      node.material.transparent ||
      node.name === noseGearBayCoverName ||
      sourceGear.test(node.material.name) ||
      wingletMesh.test(node.name) ||
      node.matrixWorld.determinant() <= 0
    )
      return;
    for (let parent: T.Object3D | null = node; parent !== null; parent = parent.parent) {
      if (propeller.test(parent.name) || parent.name === retractedWheelName) return;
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

function attachExposedWheelWells(
  source: T.Group,
  type: Aircraft,
  center: T.Vector3,
  size: T.Vector3,
): void {
  const bayMat = new T.MeshStandardMaterial({ color: 0x1e232b, roughness: 0.88 });
  source.traverse((node) => {
    if (singleMaterialMesh(node) && wheelWellMesh.test(node.name)) {
      node.material = bayMat;
    }
  });
  const placement = RETRACTED_WHEELS[type];
  if (!placement) return;
  const viewerScale = 38 / Math.max(size.x, size.z);
  const rawRadius = placement.radius / viewerScale;

  const tireGeo = new T.LatheGeometry(
    [
      [0.64, -0.22],
      [0.87, -0.22],
      [0.96, -0.17],
      [1.0, -0.07],
      [1.0, 0.17],
      [0.91, 0.29],
      [0.64, 0.29],
    ].map(([r, y]) => new T.Vector2(r, y)),
    32,
  );
  const tireMat = new T.MeshStandardMaterial({ color: 0x25282c, roughness: 0.84 });
  const hubGeo = new T.CylinderGeometry(0.65, 0.65, 0.3, 32);
  const hubMat = new T.MeshStandardMaterial({
    color: 0xaab2bb,
    metalness: 0.16,
    roughness: 0.48,
  });
  const linerGeo = new T.CylinderGeometry(1.03, 1.03, 0.12, 28);

  for (const side of [-1, 1] as const) {
    const wx = center.x + ((placement.cx ?? 0) + side * placement.x) / viewerScale;
    const wy = center.y + placement.y / viewerScale;
    const wz = center.z + placement.z / viewerScale;

    // Dark recessed wheel-bay interior backing (visible even when landing gear is extended)
    const liner = new T.Mesh(linerGeo, bayMat);
    liner.name = 'wheel-well-liner';
    liner.scale.setScalar(rawRadius);
    liner.position.set(wx, wy + rawRadius * 0.26, wz);
    source.add(liner);

    // Flush horizontal retracted main tire + metallic wheel hub (visible when gear is retracted)
    const wheel = new T.Group();
    wheel.name = retractedWheelName;
    const tire = new T.Mesh(tireGeo, tireMat);
    const hub = new T.Mesh(hubGeo, hubMat);
    hub.position.y = -0.065;
    wheel.add(tire, hub);
    wheel.scale.setScalar(rawRadius);
    wheel.position.set(wx, wy, wz);
    source.add(wheel);
  }
}

async function load(type: Aircraft, entry: PreviewModel): Promise<T.Group> {
  const response = await fetch(`${preview}${entry.file}?v=${entry.bytes}`);
  if (!response.ok) throw new Error(`Could not load ${type}: ${response.status}`);
  const data = await response.arrayBuffer();
  if (data.byteLength !== entry.bytes) throw new Error(`Invalid model size for ${type}`);
  const { scene: source } = await loader.parseAsync(upgradeLegacyGlb(data), '');
  if (type === 'B788') {
    source.traverse((node) => {
      if (node.name === 'windows-light') node.visible = false;
    });
  }
  if (type === 'B77W' || type === 'A320') {
    const fallbackSlot = type === 'B77W' ? '77W-tex' : 'image1';
    source.traverse((node) => {
      if (!materialMesh(node)) return;
      const mats = Array.isArray(node.material) ? node.material : [node.material];
      for (const mat of mats) {
        if ('map' in mat && (mat as T.Material & { map: T.Texture | null }).map) {
          mat.userData.paintSlot ||= fallbackSlot;
        }
      }
    });
  }
  source.updateMatrixWorld(true);
  const rawBounds = new T.Box3().setFromObject(source);
  const rawSize = rawBounds.getSize(new T.Vector3());
  const rawCenter = rawBounds.getCenter(new T.Vector3());
  attachExposedWheelWells(source, type, rawCenter, rawSize);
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

function normalizeSlot(slot: string): string {
  return slot
    .toLowerCase()
    .replace(/(?:[_ .-]png)(?:[_ .-]\d+)?$/i, '')
    .replace(/[^a-z0-9]/g, '')
    .replace(/^737(?=\d{3}$)/, '37');
}

function hasPaintSlot(model: T.Group, slot: string): boolean {
  const target = normalizeSlot(slot);
  let found = false;
  model.traverse((node) => {
    if (!materialMesh(node)) return;
    const materials = Array.isArray(node.material) ? node.material : [node.material];
    if (
      materials.some((material) => {
        const mapName =
          'map' in material ? (material as T.Material & { map: T.Texture | null }).map?.name : '';
        const key = String(material.userData.paintSlot ?? mapName ?? '');
        return key !== '' && normalizeSlot(key) === target;
      })
    )
      found = true;
  });
  return found;
}

async function loadPaintTextures(): Promise<Map<string, T.Texture>> {
  if (paintTextures) return paintTextures;
  const loaded = new Map<string, T.Texture>();
  await Promise.all(
    [
      ...new Set(
        Object.values(viewerLiveries).flatMap((entries) =>
          Object.values(entries ?? {})
            .filter((entry): entry is PaintSlot => !!entry)
            .map((entry) => entry.file),
        ),
      ),
    ].map(async (file) => {
      const texture = await textureLoader.loadAsync(preview + file);
      texture.colorSpace = T.SRGBColorSpace;
      texture.anisotropy = 8;
      loaded.set(file, texture);
    }),
  );
  paintTextures = loaded;
  return loaded;
}

/** Apply the same UV-matched paint texture used by the aircraft viewer. */
export function applyViewerLivery(model: T.Group, type: Aircraft, livery?: ViewerLivery): void {
  if (!livery) return;
  const paint = viewerLiveries[type]?.[livery];
  if (!paint) return;
  const texture = paintTextures?.get(paint.file);
  if (!texture) throw new Error(`Viewer paint was not preloaded: ${paint.file}`);
  const target = normalizeSlot(paint.slot);
  const materialCopies = new Map<T.Material, T.Material>();
  let applied = 0;
  const wingletHex = type === 'B738' ? (B738_WINGLET_COLORS[livery] ?? 0xf0f3f7) : undefined;
  model.traverse((node) => {
    if (!materialMesh(node)) return;
    if (wingletHex !== undefined && wingletMesh.test(node.name)) {
      const tintWinglet = (material: T.Material): T.Material => {
        if (!('color' in material)) return material;
        let copy = materialCopies.get(material);
        if (!copy) {
          copy = material.clone();
          (copy as T.Material & { color: T.Color }).color.setHex(wingletHex);
          copy.needsUpdate = true;
          materialCopies.set(material, copy);
        }
        return copy;
      };
      node.material = Array.isArray(node.material)
        ? node.material.map(tintWinglet)
        : tintWinglet(node.material);
      return;
    }
    const apply = (material: T.Material): T.Material => {
      if (!(material instanceof T.Material) || !('map' in material)) return material;
      const mapped = material as T.Material & { map: T.Texture | null };
      if (!mapped.map) return material;
      const slot = String(material.userData.paintSlot ?? mapped.map.name ?? '');
      if (!slot || normalizeSlot(slot) !== target) return material;
      let copy = materialCopies.get(material);
      if (!copy) {
        copy = material.clone();
        const painted = texture.clone();
        painted.flipY = mapped.map.flipY;
        painted.wrapS = mapped.map.wrapS;
        painted.wrapT = mapped.map.wrapT;
        painted.repeat.copy(mapped.map.repeat);
        painted.offset.copy(mapped.map.offset);
        painted.center.copy(mapped.map.center);
        painted.rotation = mapped.map.rotation;
        painted.channel = mapped.map.channel;
        painted.colorSpace = T.SRGBColorSpace;
        painted.anisotropy = 8;
        painted.needsUpdate = true;
        (copy as T.Material & { map: T.Texture | null }).map = painted;
        if ('color' in copy) (copy as T.Material & { color: T.Color }).color.setHex(0xffffff);
        copy.needsUpdate = true;
        materialCopies.set(material, copy);
      }
      applied += 1;
      return copy;
    };
    node.material = Array.isArray(node.material) ? node.material.map(apply) : apply(node.material);
  });
  if (!applied) throw new Error(`No ${paint.slot} UV paint slot found on ${type}`);
}

const INTERNATIONAL_PREFIX_LIVERY: Readonly<Record<string, ViewerLivery>> = {
  AFR: 'AFR',
  BAW: 'BAW',
  CPA: 'CPA',
  EVA: 'EVA',
  KAL: 'KAL',
  QTR: 'QTR',
  SIA: 'SIA',
  SWR: 'SWR',
  THY: 'THY',
  UAE: 'UAE',
};

const A320_PREFIX_LIVERY: Readonly<Record<string, ViewerLivery>> = {
  MM: 'APJ',
  APJ: 'APJ',
  GK: 'JST',
  JJP: 'JST',
  JQ: 'JST',
  JST: 'JST',
  VJ: 'VJC',
  VJC: 'VJC',
  '7G': 'SFJ',
  SFJ: 'SFJ',
  '5J': 'CEB',
  CEB: 'CEB',
  ANA: 'ANA',
  NH: 'ANA',
};

const B738_PREFIX_LIVERY: Readonly<Record<string, ViewerLivery>> = {
  NU: 'JTA',
  JTA: 'JTA',
  BC: 'SKY',
  SKY: 'SKY',
  '6J': 'SNJ',
  SNJ: 'SNJ',
  '7C': 'JJA',
  JJA: 'JJA',
  TW: 'TWB',
  TWB: 'TWB',
  KE: 'KAL',
  KAL: 'KAL',
  ANA: 'ANA',
  NH: 'ANA',
  JAL: 'JAL',
  JL: 'JAL',
};

export function liveryForCallsign(callsign: string, type?: Aircraft): ViewerLivery | undefined {
  // The E170 in this fleet is J-AIR, including flights using JAL group callsigns.
  if (type === 'E170') return 'JAIR';
  if (type === 'DH8D') return 'ANA';
  const prefix = /^(?:[0-9][A-Z]|[A-Z]+)/.exec(callsign)?.[0] ?? '';
  if (type === 'A320') {
    return A320_PREFIX_LIVERY[prefix] ?? 'APJ';
  }
  if (type === 'B738' && B738_PREFIX_LIVERY[prefix]) {
    return B738_PREFIX_LIVERY[prefix];
  }
  if (type === 'B77W' && INTERNATIONAL_PREFIX_LIVERY[prefix]) {
    return INTERNATIONAL_PREFIX_LIVERY[prefix];
  }
  if (callsign.startsWith('ANA') || callsign.startsWith('NH')) return 'ANA';
  if (
    callsign.startsWith('JAL') ||
    callsign.startsWith('JL') ||
    callsign.startsWith('NU') ||
    callsign.startsWith('JTA')
  )
    return 'JAL';
  if (type === 'B77W') return 'JAL';
  return undefined;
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
    const models = new Map(entries);
    const paints = await loadPaintTextures();
    for (const [type, liveries] of Object.entries(viewerLiveries) as [
      Aircraft,
      NonNullable<(typeof viewerLiveries)[Aircraft]>,
    ][]) {
      const model = models.get(type)!;
      for (const paint of Object.values(liveries)) {
        if (!paint || !paints.has(paint.file) || !hasPaintSlot(model, paint.slot)) {
          throw new Error(
            `Viewer paint slot is unavailable for ${type}: ${paint?.slot ?? 'missing'}`,
          );
        }
      }
    }
    return models;
  })().catch((error: unknown) => {
    templates = undefined;
    throw error;
  }));
}

export function viewerAircraftParts(model: T.Group): {
  gear: T.Mesh[];
  props: T.Object3D[];
  retractedWheels: T.Object3D[];
  noseGearBayCover: T.Object3D | undefined;
} {
  const gear: T.Mesh[] = [];
  const props: T.Object3D[] = [];
  const retractedWheels: T.Object3D[] = [];
  model.traverse((node) => {
    if (singleMaterialMesh(node) && sourceGear.test(node.material.name)) {
      gear.push(node);
    }
    if (propeller.test(node.name) && !propeller.test(node.parent?.name ?? '')) props.push(node);
    if (node.name === retractedWheelName) retractedWheels.push(node);
  });
  return {
    gear,
    props,
    retractedWheels,
    noseGearBayCover: model.getObjectByName(noseGearBayCoverName),
  };
}
