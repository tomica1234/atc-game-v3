import { activeAirport, airportAsset } from '../content/airports';
import * as T from 'three';
import { seeded, texture } from './geometry';
import { compactTextures, type Quality } from './interface';

// Variations of a broadleaf crown with differently lit clusters. The top card
// keeps a canopy over the branches when seen from an aircraft overhead.
function foliage(): T.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  const rand = seeded(27102);
  for (let i = 0; i < 4; i++) {
    ctx.save();
    ctx.translate(i * 256, 0);
    ctx.beginPath();
    ctx.rect(2, 2, 252, 252);
    ctx.clip();
    const top = i === 3;
    if (!top) {
      ctx.strokeStyle = '#675541';
      ctx.lineCap = 'round';
      for (let j = 0; j < 12; j++) {
        ctx.lineWidth = j === 0 ? 7 : 1 + rand() * 2;
        ctx.beginPath();
        ctx.moveTo(129, 253);
        ctx.bezierCurveTo(128, 194, 120, 181, 126 + (rand() - 0.5) * 132, 76 + rand() * 64);
        ctx.stroke();
      }
    }
    const clusters = Array.from({ length: 105 }, () => {
      const angle = rand() * Math.PI * 2;
      const radius = Math.sqrt(rand());
      const x = Math.cos(angle) * radius;
      const y = Math.sin(angle) * radius;
      return {
        x: 128 + x * (top ? 92 : 93 - i * 7),
        y: (top ? 128 : 107) + y * (top ? 92 : 76),
        size: 18 + rand() * 16,
        h: rand() * 0.24 - 0.21 * y - 0.17 * x,
      };
    }).sort((a, b) => b.y - a.y);
    for (const { x, y, size, h } of clusters) {
      for (let j = 0; j < 90; j++) {
        const a = rand() * Math.PI * 2;
        const r = Math.sqrt(rand());
        const dy = Math.sin(a) * r;
        const val = Math.min(255, Math.max(54, 128 + h * 128 + rand() * 70 - dy * 42));
        ctx.fillStyle = 'rgb(' + val + ',' + val + ',' + val * 0.95 + ')';
        ctx.beginPath();
        ctx.ellipse(
          x + Math.cos(a) * r * size,
          y + dy * size,
          rand() * 3.5 + 1.2,
          rand() * 2.45 + 1.4,
          a,
          0,
          Math.PI * 2,
        );
        ctx.fill();
      }
    }
    ctx.restore();
  }
  const atlas = texture(canvas);
  atlas.anisotropy = 2;
  return atlas;
}

function canopy(): T.BufferGeometry {
  const verts: number[] = [],
    uv: number[] = [],
    indices: number[] = [];
  const normals: number[] = [];
  for (let n = 0; n < 4; n++) {
    const top = n === 3;
    const theta = (Math.PI * n) / 3;
    const c = Math.cos(theta),
      s = Math.sin(theta);
    for (const [i, j] of [
      [0, 0],
      [1, 0],
      [1, 1],
      [0, 1],
    ] as const) {
      const u = i - 0.5,
        v = j - 0.5;
      if (top) verts.push(u, 0.508 + v * 0.08, v);
      else verts.push(u * c, j, u * s);
      // Bend lighting normals toward the sky. Flat face normals would make
      // one set of leaves flicker black when the view crosses the tree.
      normals.push(top ? u : u * c, top ? 1 : 0.6 + j * 0.45, top ? v : u * s);
      uv.push((i + n) * 0.25, j);
    }
    const k = n * 4;
    indices.push(k, k + 1, k + 2, k, k + 2, k + 3);
  }
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(verts, 3));
  g.setAttribute('normal', new T.Float32BufferAttribute(normals, 3));
  g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
  g.setIndex(indices);
  return g;
}

export async function parks(scene: T.Scene, quality: Quality): Promise<void> {
  const response = await fetch(airportAsset(activeAirport, 'trees.bin'));
  if (!response.ok) throw new Error('Tree coverage ' + response.status);
  const data = new DataView(await response.arrayBuffer());
  const mobile = compactTextures(quality);
  const material = new T.MeshLambertMaterial({
    map: foliage(),
    side: T.DoubleSide,
    alphaTest: 0.43,
    alphaToCoverage: quality !== 'lite',
  });
  // Keep both sides of the crossed leaf cards equally lit.
  material.onBeforeCompile = (s) => {
    s.fragmentShader = s.fragmentShader.replace(
      '#include <normal_fragment_begin>',
      T.ShaderChunk.normal_fragment_begin.replace('normal *= faceDirection;', ''),
    );
  };
  const geo = canopy();
  const groups = new Map<number, number[]>();
  for (let k = 0; k < data.byteLength; k += 6) {
    const x = data.getInt16(k, true),
      z = data.getInt16(k + 2, true);
    if (mobile && (k % 12 || z < -710 || z > 1300 || x < -590 || x > 3900)) continue;
    const tile = Math.floor(x / 910) * 32 + Math.floor(z / 910);
    if (!groups.has(tile)) groups.set(tile, []);
    groups.get(tile)!.push(k);
  }
  const tree = new T.Object3D();
  const shades = [
    '#485339',
    '#445736',
    '#697739',
    '#647644',
    '#405735',
    '#637034',
    '#556833',
    '#58613e',
  ].map((t) => new T.Color(t));
  for (const group of groups.values()) {
    const trees = new T.InstancedMesh(geo, material, group.length);
    group.forEach((k, i) => {
      const x = data.getInt16(k, true),
        z = data.getInt16(k + 2, true);
      const height = data.getUint8(k + 4) * 0.1;
      const variation = data.getUint8(k + 5);
      const width = height * (0.68 + (0.46 * variation) / 255);
      tree.position.set(x, -0.54, z);
      tree.scale.set(width, height, width);
      tree.rotation.y = variation * 0.571;
      tree.updateMatrix();
      trees.setMatrixAt(i, tree.matrix);
      trees.setColorAt(i, shades[variation % shades.length]!);
    });
    scene.add(trees);
  }
}
