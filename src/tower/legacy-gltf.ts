type RecordValue = Record<string, unknown>;

const record = (value: unknown): RecordValue =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as RecordValue)
    : {};
const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
const text = (value: unknown, fallback = ''): string =>
  typeof value === 'string' ? value : fallback;
const number = (value: unknown, fallback = 0): number =>
  typeof value === 'number' ? value : fallback;

/** Convert the FlightGear GLB 1 assets to GLB 2 for Three.js r183. */
export function upgradeLegacyGlb(data: ArrayBuffer): ArrayBuffer {
  const input = new DataView(data);
  if (input.getUint32(0, true) !== 0x46546c67 || input.getUint32(8, true) !== data.byteLength)
    throw new Error('Invalid GLB');
  const version = input.getUint32(4, true);
  if (version === 2) return data;
  if (version !== 1 || input.getUint32(16, true) !== 0) throw new Error('Unsupported GLB version');

  const jsonLength = input.getUint32(12, true);
  const old = record(
    JSON.parse(new TextDecoder().decode(new Uint8Array(data, 20, jsonLength)).replace(/\0+$/, '')),
  );
  const binary = new Uint8Array(data, 20 + jsonLength);
  const kinds = [
    'bufferViews',
    'accessors',
    'images',
    'textures',
    'samplers',
    'materials',
    'meshes',
    'nodes',
    'scenes',
  ];
  const pairs = (kind: string): [string, RecordValue][] =>
    Object.entries(record(old[kind])).map(([key, value]) => [key, record(value)]);
  if (Object.keys(record(old.buffers)).length !== 1)
    throw new Error('Unsupported multi-buffer GLB');
  const indices = Object.fromEntries(
    kinds.map((kind) => [kind, new Map(pairs(kind).map(([key], index) => [key, index]))]),
  );
  const index = (kind: string, key: string): number => {
    const result = indices[kind]?.get(key);
    if (result === undefined) throw new Error(`Missing ${kind}: ${key}`);
    return result;
  };
  const pick = (value: RecordValue, keys: string[]): RecordValue =>
    Object.fromEntries(keys.filter((key) => key in value).map((key) => [key, value[key]]));
  const out: RecordValue = {
    asset: { version: '2.0', generator: 'SKYPORT FlightGear GLB converter' },
    buffers: [{ byteLength: binary.length }],
  };
  for (const kind of kinds) out[kind] = [];
  const append = (kind: string, value: unknown): void => {
    (out[kind] as unknown[]).push(value);
  };

  for (const [, view] of pairs('bufferViews'))
    append('bufferViews', { ...pick(view, ['byteOffset', 'byteLength', 'target']), buffer: 0 });
  const componentSizes: Record<number, number> = {
    5120: 1,
    5121: 1,
    5122: 2,
    5123: 2,
    5125: 4,
    5126: 4,
  };
  const componentCounts: Record<string, number> = {
    SCALAR: 1,
    VEC2: 2,
    VEC3: 3,
    VEC4: 4,
    MAT4: 16,
  };
  for (const [, accessor] of pairs('accessors')) {
    const viewIndex = index('bufferViews', text(accessor.bufferView));
    const view = record((out.bufferViews as unknown[])[viewIndex]);
    const sourceOffset = number(accessor.byteOffset);
    const count = number(accessor.count);
    const componentType = number(accessor.componentType);
    const type = text(accessor.type);
    const packed = (componentSizes[componentType] ?? 0) * (componentCounts[type] ?? 0);
    const stride = number(accessor.byteStride);
    const converted: RecordValue = {
      ...pick(accessor, [
        'byteOffset',
        'componentType',
        'count',
        'type',
        'min',
        'max',
        'normalized',
      ]),
      bufferView: viewIndex,
    };
    if (stride && stride !== packed) {
      converted.bufferView = (out.bufferViews as unknown[]).length;
      converted.byteOffset = 0;
      append('bufferViews', {
        buffer: 0,
        byteOffset: number(view.byteOffset) + sourceOffset,
        byteLength: (count - 1) * stride + packed,
        byteStride: stride,
        target: 34962,
      });
    }
    append('accessors', converted);
  }
  for (const [key, source] of pairs('images')) {
    const extensions = record(source.extensions);
    const binaryImage = record(extensions.KHR_binary_glTF);
    const image: RecordValue = { name: key };
    if (Object.keys(binaryImage).length) {
      image.bufferView = index('bufferViews', text(binaryImage.bufferView));
      image.mimeType = binaryImage.mimeType;
    } else {
      const uri = text(source.uri);
      if (!uri.startsWith('data:')) throw new Error('External legacy image');
      image.uri = uri;
    }
    append('images', image);
  }
  for (const [, sampler] of pairs('samplers'))
    append('samplers', pick(sampler, ['magFilter', 'minFilter', 'wrapS', 'wrapT']));
  const oldTextures = record(old.textures);
  for (const [key, source] of pairs('textures'))
    append('textures', {
      name: key,
      source: index('images', text(source.source)),
      ...('sampler' in source ? { sampler: index('samplers', text(source.sampler)) } : {}),
    });
  for (const [key, source] of pairs('materials')) {
    const values = record(source.values);
    const diffuse = values.diffuse ?? [0.8, 0.8, 0.8, 1];
    const pbr: RecordValue = { metallicFactor: 0, roughnessFactor: 0.65 };
    const material: RecordValue = {
      name: text(source.name, key),
      pbrMetallicRoughness: pbr,
      doubleSided: true,
    };
    if (typeof diffuse === 'string') {
      pbr.baseColorTexture = { index: index('textures', diffuse) };
      pbr.baseColorFactor = [1, 1, 1, 1];
      material.extras = { paintSlot: record(oldTextures[diffuse]).source };
      material.alphaMode = 'MASK';
      material.alphaCutoff = 0.1;
    } else {
      const color = list(diffuse).slice(0, 4);
      if (color.length === 3) color.push(1);
      pbr.baseColorFactor = color;
    }
    if (typeof values.transparency === 'number' && values.transparency < 1) {
      const color = list(pbr.baseColorFactor);
      if (!color.length) color.push(1, 1, 1, 1);
      color[3] = number(color[3], 1) * Math.max(0, Math.min(1, values.transparency));
      pbr.baseColorFactor = color;
      material.alphaMode = 'BLEND';
    }
    append('materials', material);
  }
  for (const [key, mesh] of pairs('meshes')) {
    const primitives = list(mesh.primitives).map((value) => {
      const primitive = record(value);
      const attributes = Object.fromEntries(
        Object.entries(record(primitive.attributes))
          .filter(([name]) =>
            ['POSITION', 'NORMAL', 'TANGENT', 'TEXCOORD_0', 'TEXCOORD_1', 'COLOR_0'].includes(name),
          )
          .map(([name, accessor]) => [name, index('accessors', text(accessor))]),
      );
      return {
        attributes,
        mode: number(primitive.mode, 4),
        ...('indices' in primitive ? { indices: index('accessors', text(primitive.indices)) } : {}),
        ...('material' in primitive
          ? { material: index('materials', text(primitive.material)) }
          : {}),
      };
    });
    append('meshes', { name: text(mesh.name, key), primitives });
  }
  const isVisibleNode = (key: string): boolean => {
    const name = text(record(record(old.nodes)[key]).name, key);
    return !/^(shadow|Hemi)(_|$)/i.test(name);
  };
  for (const [key, node] of pairs('nodes')) {
    const children = list(node.children)
      .map((child) => text(child))
      .filter(isVisibleNode)
      .map((child) => index('nodes', child));
    const meshes = list(node.meshes).map((mesh) => text(mesh));
    const converted: RecordValue = {
      name: text(node.name, key),
      ...pick(node, ['matrix', 'translation', 'rotation', 'scale']),
    };
    if (children.length) converted.children = children;
    if (meshes.length === 1) converted.mesh = index('meshes', meshes[0]!);
    else if (meshes.length) {
      converted.mesh = (out.meshes as unknown[]).length;
      const primitives = meshes.flatMap((mesh) =>
        list(record((out.meshes as unknown[])[index('meshes', mesh)]).primitives),
      );
      append('meshes', { name: converted.name, primitives });
    }
    append('nodes', converted);
  }
  const scenes = pairs('scenes');
  for (const [key, scene] of scenes)
    append('scenes', {
      name: key,
      nodes: list(scene.nodes)
        .map((node) => text(node))
        .filter(isVisibleNode)
        .map((node) => index('nodes', node)),
    });
  const oldScene = text(old.scene);
  const sceneIndex = scenes.findIndex(([key]) => key === oldScene);
  if (sceneIndex < 0) throw new Error(`Missing scene: ${oldScene}`);
  out.scene = sceneIndex;

  const json = new TextEncoder().encode(JSON.stringify(out));
  const jsonPadded = (json.length + 3) & ~3;
  const binaryPadded = (binary.length + 3) & ~3;
  const total = 28 + jsonPadded + binaryPadded;
  const buffer = new ArrayBuffer(total);
  const output = new DataView(buffer);
  const bytes = new Uint8Array(buffer);
  output.setUint32(0, 0x46546c67, true);
  output.setUint32(4, 2, true);
  output.setUint32(8, total, true);
  output.setUint32(12, jsonPadded, true);
  output.setUint32(16, 0x4e4f534a, true);
  bytes.fill(32, 20, 20 + jsonPadded);
  bytes.set(json, 20);
  output.setUint32(20 + jsonPadded, binaryPadded, true);
  output.setUint32(24 + jsonPadded, 0x004e4942, true);
  bytes.set(binary, 28 + jsonPadded);
  return buffer;
}
