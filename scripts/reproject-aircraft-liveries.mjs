import { chromium } from '@playwright/test';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { Matrix4, Quaternion, Vector3 } from 'three';

const preview = resolve('public/aircraft-preview');
const fgdata =
  'https://gitlab.com/flightgear/fgdata/-/raw/d96d5702c3bdeab4befb57b07079c3b4fad2dcce/AI/Aircraft/';
const q400 =
  'https://raw.githubusercontent.com/FGMEMBERS/Q400/ccf6336558a19e18b60e916ad1eb0f2fb2faa26f/Models/';
const dreamliner =
  'https://raw.githubusercontent.com/FGMEMBERS/787-9/f58fce9fa08517f2fb1c19fc39bbb11773d4473c/Models/';
const recipes = {
  'DH8D-AKX': {
    sourceDirectory: 'DH4',
    sourceObject: 'DH4_Body',
    sourceTexture: 'DH4-tex.png',
    airline: 'ANAWings',
    targetModel: 'DH8D',
    targetSlot: 'Q400_House_png_001',
    paintkit: q400 + 'Q400_Paintkit.png',
    output: 'liveries/dh8d/akx.webp',
    // Planes are described in meters after putting both noses at negative Z.
    projection: { left: -16.1, right: 17.52, top: 8.13, bottom: 0.65, width: 2600, height: 720 },
    centerline: 0.0459,
    cabinWindows: [
      [201, 662, 159, 172],
      [362, 821, 404, 419],
    ],
    layers: [
      {
        donorCross: [0, 1.52],
        parts: [
          // These GLB primitives are unnamed. Vertex counts identify the pinned
          // fuselage, its separate doors and the three vertical-tail surfaces.
          { vertices: [2595, 116, 108, 100], length: [1, -1.65], height: [0.98, 0.2466] },
          {
            vertices: [140, 330, 57],
            length: [1, -1.756],
            height: [0.89, 0.5562],
            lengthFromHeight: 0.031,
          },
        ],
      },
      {
        donorCross: [3.6, 5.5],
        donorMaxHeight: 3.88,
        marks: [
          [434, 624, 511, 647],
          [731, 623, 800, 647],
        ],
        parts: [{ vertices: [1662], outside: 4.29, length: [1, -1.65], height: [1, -0.15] }],
      },
    ],
  },
  'B788-JAL': {
    sourceDirectory: '787',
    sourceObject: '788',
    sourceTexture: '788-tex.png',
    airline: 'JAL',
    targetModel: 'B788',
    targetSlot: 'BOE_png_001',
    paintkit: dreamliner + 'Liveries/Blank.png',
    output: 'liveries/b788/jal.webp',
    projection: { left: -28.5, right: 29, top: 16.8, bottom: 1.65, width: 2600, height: 720 },
    centerline: -0.791,
    layers: [
      {
        donorCross: [0, 3],
        // Airline titles, flags, registration, UNICEF badges and the two cranes.
        // The paintkit already has the windows, door lines and technical markings.
        marks: [
          [57, 73, 143, 157],
          [882, 808, 965, 890],
          [517, 174, 847, 196],
          [177, 905, 509, 930],
          [178, 182, 220, 198],
          [258, 181, 290, 200],
          [805, 882, 850, 901],
          [730, 897, 765, 911],
        ],
        parts: [
          {
            names: ['fuselage_001', 'lhfdoor', 'rhfdoor'],
            length: [1.022, -1.9614],
            height: [1.03, 0.86],
          },
          { names: ['fin', 'rudder'], length: [1.1, -4.55], height: [1.1, 0.02] },
        ],
      },
    ],
  },
  'B789-ANA-STANDARD': {
    sourceDirectory: '787',
    sourceObject: '789',
    sourceTexture: '789-tex.png',
    airline: 'ANA',
    targetModel: 'B789',
    targetSlot: 'BOE_png_001',
    paintkit: dreamliner + 'Liveries/Blank.png',
    output: 'liveries/b789/ana-standard.webp',
    projection: { left: -31.6, right: 31.8, top: 16.8, bottom: 1.5, width: 2600, height: 720 },
    centerline: -0.522,
    cabinWindows: [
      [227, 884, 177, 190],
      [139, 798, 938, 953],
    ],
    layers: [
      {
        donorCross: [0, 3],
        marks: [
          [0, 9, 976, 220],
          [46, 772, 1020, 981],
        ],
        parts: [
          { vertices: [811], length: [0.985, -1.95], height: [1.02, 3.52] },
          { vertices: [91, 133], length: [1, -2], height: [1.04, 3.82] },
        ],
      },
    ],
  },
  'B788-ANA-STANDARD': {
    sourceDirectory: '787',
    sourceObject: '789',
    sourceTexture: '789-tex.png',
    airline: 'ANA',
    targetModel: 'B788',
    targetSlot: 'BOE_png_001',
    paintkit: dreamliner + 'Liveries/Blank.png',
    output: 'liveries/b788/ana-standard.webp',
    projection: { left: -31.6, right: 31.8, top: 16.8, bottom: 1.5, width: 2600, height: 720 },
    centerline: -0.791,
    cabinWindows: [
      [227, 884, 177, 190],
      [139, 798, 938, 953],
    ],
    layers: [
      {
        donorCross: [0, 3],
        marks: [
          [0, 9, 976, 220],
          [46, 772, 1020, 981],
        ],
        parts: [
          {
            names: [
              'fuselage_001',
              'fuselage_002',
              'lhfnosedoor',
              'rhfnosedoor',
              'lhnosedoor',
              'rhnosedoor',
            ],
            length: [1.14, -2.1],
            height: [1.02, 0.6],
          },
          {
            names: ['fin', 'rudder'],
            length: [1, 1.64],
            height: [1.04, 0.846],
          },
        ],
      },
    ],
  },
};

async function download(url) {
  const response = await fetch(url, { signal: AbortSignal.timeout(30000) });
  if (!response.ok) throw new Error(`HTTP ${response.status} downloading ${url}`);
  return Buffer.from(await response.arrayBuffer());
}

const catalog = JSON.parse(await readFile(resolve(preview, 'catalog.json'), 'utf8'));
async function loadModel(id) {
  const model = catalog.models.find((entry) => entry.id === id);
  if (!model) throw new Error(`Missing model ${id} in catalog`);
  const glb = model.bundled
    ? await readFile(resolve(preview, model.file))
    : await download(
        `https://raw.githubusercontent.com/${catalog.source}/${catalog.revision}/${model.file}`,
      );
  if (glb.length !== model.bytes) throw new Error(`Unexpected GLB size for ${id}`);
  return glb;
}

function readDonor(ac3d, objectName) {
  const lines = ac3d.toString().split(/\r?\n/);
  const triangles = [];
  let object = '';
  let vertices = [];
  let translation = [0, 0, 0];
  for (let i = 0; i < lines.length; i++) {
    const [keyword, ...values] = lines[i].trim().split(/\s+/);
    if (keyword === 'OBJECT') {
      object = '';
      vertices = [];
      translation = [0, 0, 0];
    } else if (keyword === 'name') {
      object = values.join(' ').slice(1, -1);
    } else if (keyword === 'loc') {
      translation = values.map(Number);
    } else if (keyword === 'numvert') {
      for (let j = 0; j < Number(values[0]); j++) {
        const [length, height, cross] = lines[++i]
          .trim()
          .split(/\s+/)
          .map(Number)
          .map((value, axis) => value + translation[axis]);
        vertices.push([cross, height, length]);
      }
    } else if (keyword === 'refs' && object === objectName) {
      const face = [];
      for (let j = 0; j < Number(values[0]); j++) {
        const [vertex, u, v] = lines[++i].trim().split(/\s+/).map(Number);
        face.push([...vertices[vertex], u, 1 - v]);
      }
      for (let j = 1; j + 1 < face.length; j++) triangles.push([face[0], face[j], face[j + 1]]);
    }
  }
  if (!triangles.length) throw new Error(`Missing AC3D object ${objectName}`);
  return triangles;
}

function readTarget(glb, slot) {
  const jsonEnd = 20 + glb.readUInt32LE(12);
  if (glb.toString('ascii', 0, 4) !== 'glTF' || glb.readUInt32LE(4) !== 1) {
    throw new Error('Expected the pinned legacy GLB model');
  }
  const gltf = JSON.parse(glb.toString('utf8', 20, jsonEnd).replace(/\0+$/, ''));
  const bin = glb.subarray(jsonEnd);
  const types = {
    5121: [1, 'readUInt8'],
    5123: [2, 'readUInt16LE'],
    5125: [4, 'readUInt32LE'],
    5126: [4, 'readFloatLE'],
  };
  function readAccessor(key) {
    const accessor = gltf.accessors[key];
    const view = gltf.bufferViews[accessor.bufferView];
    const components = { SCALAR: 1, VEC2: 2, VEC3: 3 }[accessor.type];
    const [bytes, read] = types[accessor.componentType];
    const start = (view.byteOffset || 0) + (accessor.byteOffset || 0);
    const stride = accessor.byteStride || components * bytes;
    return Array.from({ length: accessor.count }, (_, i) =>
      Array.from({ length: components }, (_, axis) => bin[read](start + i * stride + axis * bytes)),
    );
  }
  const primitives = [];
  function walk(key, parent) {
    const node = gltf.nodes[key];
    const local = node.matrix
      ? new Matrix4().fromArray(node.matrix)
      : new Matrix4().compose(
          new Vector3().fromArray(node.translation || [0, 0, 0]),
          new Quaternion().fromArray(node.rotation || [0, 0, 0, 1]),
          new Vector3().fromArray(node.scale || [1, 1, 1]),
        );
    const world = parent.clone().multiply(local);
    for (const mesh of node.meshes || [])
      for (const primitive of gltf.meshes[mesh].primitives) {
        const material = gltf.materials[primitive.material];
        const texture = gltf.textures[material?.values?.diffuse];
        if (texture?.source !== slot || (primitive.mode ?? 4) !== 4) continue;
        const coordinates = readAccessor(primitive.attributes.POSITION);
        const uv = readAccessor(primitive.attributes.TEXCOORD_0);
        const points = coordinates.map((point, i) => [
          ...new Vector3(...point).applyMatrix4(world).toArray(),
          ...uv[i],
        ]);
        const indices = primitive.indices
          ? readAccessor(primitive.indices).flat()
          : points.map((_, i) => i);
        const triangles = [];
        for (let i = 0; i < indices.length; i += 3)
          triangles.push(indices.slice(i, i + 3).map((i) => points[i]));
        primitives.push({ name: node.name || key, vertices: points.length, triangles });
      }
    for (const child of node.children || []) walk(child, world);
  }
  for (const node of gltf.scenes[gltf.scene].nodes) walk(node, new Matrix4());
  return primitives;
}

// Chromium provides PNG decoding and lossless WebP encoding without a second
// image library. All projection and blending happens offline.
async function bake({ recipe, donor, target, png }) {
  async function decode(encoded) {
    const bytes = Uint8Array.from(atob(encoded), (c) => c.charCodeAt(0));
    const bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
    const canvas = document.createElement('canvas');
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(bitmap, 0, 0);
    const image = ctx.getImageData(0, 0, canvas.width, canvas.height);
    bitmap.close();
    return { canvas, ctx, image };
  }
  const [source, neutral, base] = await Promise.all(png.map(decode));
  const sourcePaint = source.image;
  const blank = neutral.image;
  const output = base.image;
  if (recipe.targetModel === 'B788' && recipe.airline === 'JAL') {
    // Remove door frames before projecting the titles across them.
    for (const y of [332, 865]) {
      for (let row = y; row < y + 34; row++) {
        const offset = row * output.width * 4;
        output.data.fill(255, offset + 490 * 4, offset + 1510 * 4);
      }
    }
  }
  const paintkit = output.data.slice();
  const mix = (a, b, fraction) => a + (b - a) * fraction;

  // Restore the paint underneath the donor's window artwork. The viewer model
  // already has its own windows, whose pitch differs from the reference model.
  if (recipe.cabinWindows) {
    const originalPaint = sourcePaint.data.slice();
    const originalBlank = blank.data.slice();
    const dark = (x, y) => {
      const i = (y * blank.width + x) * 4;
      return Math.max(originalBlank[i], originalBlank[i + 1], originalBlank[i + 2]) < 216;
    };
    for (const [left, right, top, bottom] of recipe.cabinWindows) {
      for (let y = top; y <= bottom; y++)
        for (let x = left; x <= right; x++) {
          if (!dark(x, y)) continue;
          let before = x,
            after = x;
          while (dark(before, y) && before > left - 6) before--;
          while (dark(after, y) && after < right + 6) after++;
          const row = y * blank.width;
          const f = (x - before) / (after - before);
          for (let channel = 0; channel < 3; channel++) {
            sourcePaint.data[(row + x) * 4 + channel] = mix(
              originalPaint[(row + before) * 4 + channel],
              originalPaint[(row + after) * 4 + channel],
              f,
            );
            blank.data[(row + x) * 4 + channel] = 227;
          }
        }
    }
  }

  function sample(image, x, y) {
    x = Math.min(image.width - 1, Math.max(0, x - 0.5));
    y = Math.min(image.height - 1, Math.max(0, y - 0.5));
    const ix = Math.floor(x),
      iy = Math.floor(y);
    const nx = Math.min(ix + 1, image.width - 1),
      ny = Math.min(iy + 1, image.height - 1);
    const tl = (iy * image.width + ix) * 4,
      tr = (iy * image.width + nx) * 4;
    const bl = (ny * image.width + ix) * 4,
      br = (ny * image.width + nx) * 4;
    return [0, 1, 2, 3].map((c) =>
      mix(
        mix(image.data[tl + c], image.data[tr + c], x - ix),
        mix(image.data[bl + c], image.data[br + c], x - ix),
        y - iy,
      ),
    );
  }

  function raster(triangle, width, height, visit) {
    const [a, b, c] = triangle;
    const xMin = Math.max(0, Math.floor(Math.min(a[0], b[0], c[0])));
    const yMin = Math.max(0, Math.floor(Math.min(a[1], b[1], c[1])));
    const xMax = Math.min(width - 1, Math.ceil(Math.max(a[0], b[0], c[0])));
    const yMax = Math.min(height - 1, Math.ceil(Math.max(a[1], b[1], c[1])));
    const denominator = (b[1] - c[1]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[1] - c[1]);
    if (Math.abs(denominator) < 1e-8) return;
    for (let y = yMin; y <= yMax; y++)
      for (let x = xMin; x <= xMax; x++) {
        const dx = x + 0.5 - c[0],
          dy = y + 0.5 - c[1];
        const wa = ((b[1] - c[1]) * dx + (c[0] - b[0]) * dy) / denominator;
        const wb = ((c[1] - a[1]) * dx + (a[0] - c[0]) * dy) / denominator;
        const wc = 1 - wa - wb;
        if (Math.min(wa, wb, wc) < -1e-6) continue;
        visit(x, y, (axis) => wa * a[axis] + wb * b[axis] + wc * c[axis]);
      }
  }

  const { width, height, left, right, top, bottom } = recipe.projection;
  const project = (z, y) => [
    ((z - left) * width) / (right - left),
    ((top - y) * height) / (top - bottom),
  ];
  for (const layer of recipe.layers) {
    const projected = new Map();
    const [inner, outer] = layer.donorCross;
    const triangles = donor.filter((face) =>
      face.every(
        ([x, y]) =>
          Math.abs(x) >= inner && Math.abs(x) <= outer && y <= (layer.donorMaxHeight ?? Infinity),
      ),
    );
    for (const side of [-1, 1]) {
      const image = new ImageData(width, height);
      const depth = new Float32Array(width * height).fill(-Infinity);
      for (const face of triangles) {
        const triangle = face.map(([x, y, z, u, v]) => [...project(z, y), x, u, v]);
        raster(triangle, width, height, (x, y, at) => {
          const pixel = y * width + x;
          const facing = side * at(2);
          if (facing < depth[pixel]) return;
          depth[pixel] = facing;
          const u = at(3) * sourcePaint.width,
            v = at(4) * sourcePaint.height;
          const marked =
            !layer.marks ||
            layer.marks.some(([x1, y1, x2, y2]) => u >= x1 && u <= x2 && v >= y1 && v <= y2);
          const offset = pixel * 4;
          if (!marked) {
            image.data.fill(227, offset, offset + 3);
            image.data[offset + 3] = 0;
            return;
          }
          const color = sample(sourcePaint, u, v);
          const reference = sample(blank, u, v);
          const difference = Math.max(
            ...color.slice(0, 3).map((value, i) => Math.abs(value - reference[i])),
          );
          image.data.set([color[0], color[1], color[2], (difference - 3) * 32], offset);
        });
      }
      projected.set(side, image);
    }

    for (const part of layer.parts) {
      const primitives = target.filter(
        (primitive) =>
          part.names?.includes(primitive.name) || part.vertices?.includes(primitive.vertices),
      );
      if (!primitives.length) throw new Error('A configured paint surface is missing from the GLB');
      for (const primitive of primitives)
        for (const face of primitive.triangles) {
          // The donor is X-forward in AC3D, so changing axes also swaps left and right.
          const cross = face.reduce((sum, point) => sum + point[0] - recipe.centerline, 0);
          const image = projected.get(cross < 0 ? 1 : -1);
          const [scaleZ, offsetZ] = part.length,
            [scaleY, offsetY] = part.height;
          // The legacy material repeats its atlas outside UV 0–1, especially on doors.
          const uTiles = face.map((point) => Math.floor(point[3]));
          const vTiles = face.map((point) => Math.floor(point[4]));
          for (let u = Math.min(...uTiles); u <= Math.max(...uTiles); u++) {
            for (let v = Math.min(...vTiles); v <= Math.max(...vTiles); v++) {
              const triangle = face.map(([x, y, z, s, t]) => [
                (s - u) * output.width,
                (t - v) * output.height,
                x,
                y,
                z,
              ]);
              raster(triangle, output.width, output.height, (x, y, at) => {
                const lateral = Math.abs(at(2) - recipe.centerline);
                if (lateral < (part.outside ?? 0)) return;
                const [px, py] = project(
                  at(4) * scaleZ + offsetZ + at(3) * (part.lengthFromHeight ?? 0),
                  at(3) * scaleY + offsetY,
                );
                if (px < 0 || py < 0 || px >= width || py >= height) return;
                const [r, g, b, opacity] = sample(image, px, py);
                if (opacity <= 5) return;
                const offset = (y * output.width + x) * 4;
                for (const [channel, color] of [r, g, b].entries()) {
                  const under = paintkit[offset + channel];
                  output.data[offset + channel] = mix(under, (color * under) / 224, opacity / 255);
                }
              });
            }
          }
        }
    }
  }
  base.ctx.putImageData(output, 0, 0);
  // The donor and blank paintkit both contain doors and windows. Rebuild the
  // cabin band once, keeping the projected airline titles as separate decals.
  if (recipe.sourceDirectory === '787') {
    const ctx = base.ctx;
    const original = document.createElement('canvas');
    original.width = original.height = 2048;
    original.getContext('2d').drawImage(base.canvas, 0, 0);
    const ana = recipe.airline === 'ANA';
    const short = recipe.targetModel === 'B788';
    for (const opposite of [false, true]) {
      ctx.save();
      if (opposite) {
        ctx.translate(2039, 533);
        ctx.scale(-1, 1);
      }
      function decal(x, y, w, h, destX, destY) {
        ctx.save();
        if (opposite) {
          ctx.translate(destX + w, 0);
          ctx.scale(-1, 1);
        }
        ctx.drawImage(
          original,
          opposite ? 2039 - x - w : x,
          opposite ? y + 533 : y,
          w,
          h,
          opposite ? 0 : destX,
          destY,
          w,
          h,
        );
        ctx.restore();
      }
      ctx.fillStyle = 'white';
      ctx.fillRect(25, 308, 1700, 147);
      if (ana) {
        // Extend through the rudder, including a margin for mipmaps.
        ctx.fillStyle = '#24348f';
        ctx.fillRect(-10, 0, 385, 294);
        ctx.fillStyle = '#05b9eb';
        ctx.fill(new globalThis.Path2D('M20 0 L41 0 L163 294 L142 294 Z'));
        ctx.save();
        ctx.translate(153, 151);
        ctx.rotate(0.88);
        if (opposite) ctx.scale(-1, 1);
        ctx.fillStyle = 'white';
        ctx.font = 'italic 900 68px Arial, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('ANA', 0, 24, 172);
        ctx.restore();
        ctx.fillStyle = '#05b9eb';
        ctx.fill(new globalThis.Path2D('M55 351 L190 318 L1360 437 L1120 437 Z'));
        ctx.fillStyle = '#24348f';
        ctx.fill(
          new globalThis.Path2D(
            'M148 328 L247 290 L301 290 Q335 320 410 323 L1690 437 L1360 437 L265 350 Q180 347 148 328',
          ),
        );
        decal(short ? 1360 : 1380, 326, 200, 39, 1350, 320);
        decal(965, 328, 250, 29, 972, 323);
        decal(400, 396, 130, 44, 406, 404);
      } else {
        decal(944, 332, 562, 34, 944, 311);
        decal(318, 348, 74, 19, 249, 393);
      }
      const doors = short ? [382, 740, 1288, 1576] : [338, 755, 1250, 1600];
      for (const x of doors) {
        ctx.strokeStyle = x < 850 && ana ? '#bbc7dc' : '#929da9';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.roundRect(x - 18, 348, 36, 64, 5);
        ctx.stroke();
        ctx.fillStyle = '#374153';
        ctx.fillRect(x - 5, 377, 10, 2);
        ctx.fillRect(x - 15, 411, 30, 3);
      }
      // B788 gets its exact windows from the embedded model in the next step.
      if (!short) {
        for (let i = 1; i < doors.length; i++) {
          for (let x = doors[i - 1] + 40; x < doors[i] - 32; x += 18) {
            ctx.fillStyle = '#26374a';
            ctx.beginPath();
            ctx.roundRect(x - 5, 368, 10, 16, 5);
            ctx.fill();
          }
        }
      }
      ctx.restore();
    }
  }
  return base.canvas.toDataURL('image/webp', 1).split(',')[1];
}

const keys = process.argv.slice(2);
const queue = keys.length ? keys : Object.keys(recipes);
for (const key of queue) if (!Object.hasOwn(recipes, key)) throw new Error(`Unknown livery ${key}`);

const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  for (const key of queue) {
    const recipe = recipes[key];
    const source = fgdata + recipe.sourceDirectory + '/';
    const [ac3d, glb, ...images] = await Promise.all([
      download(source + 'Models/' + recipe.sourceTexture.replace('-tex.png', '.ac')),
      loadModel(recipe.targetModel),
      download(source + 'Textures/' + recipe.airline + '/' + recipe.sourceTexture),
      download(source + 'Textures/Default/' + recipe.sourceTexture),
      download(recipe.paintkit),
    ]);
    const bytes = await page.evaluate(bake, {
      recipe,
      donor: readDonor(ac3d, recipe.sourceObject),
      target: readTarget(glb, recipe.targetSlot),
      png: images.map((image) => image.toString('base64')),
    });
    const out = resolve(preview, recipe.output);
    await mkdir(dirname(out), { recursive: true });
    await writeFile(out, Buffer.from(bytes, 'base64'));
    console.log(key, recipe.output);
  }
} finally {
  await browser.close();
}
