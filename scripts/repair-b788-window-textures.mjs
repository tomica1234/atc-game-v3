import { chromium } from '@playwright/test';
import { copyFile, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

const preview = resolve('public/aircraft-preview');
const model = await readFile(resolve(preview, 'models/b788.glb'));
const jsonEnd = 20 + model.readUInt32LE(12);
const gltf = JSON.parse(model.toString('utf8', 20, jsonEnd).replace(/\0+$/, ''));
const image = gltf.images.BOE_png_001.extensions.KHR_binary_glTF;
const view = gltf.bufferViews[image.bufferView];
const atlas = model.subarray(jsonEnd + view.byteOffset, jsonEnd + view.byteOffset + view.byteLength);
const sourceAtlas = `data:${image.mimeType};base64,${atlas.toString('base64')}`;

async function restoreModelWindows(path) {
  const paint = await readFile(resolve(preview, path));
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    const encoded = await page.evaluate(async ({ paint, sourceAtlas }) => {
      async function decode(data) {
        const image = new Image();
        image.src = data;
        await image.decode();
        const canvas = document.createElement('canvas');
        canvas.width = image.width;
        canvas.height = image.height;
        const context = canvas.getContext('2d');
        context.drawImage(image, 0, 0);
        return { canvas, context, pixels: context.getImageData(0, 0, image.width, image.height) };
      }

      const [paintImage, modelImage] = await Promise.all([decode(paint), decode(sourceAtlas)]);
      const { width, height, data: source } = modelImage.pixels;
      const output = paintImage.context.getImageData(0, 0, width, height);
      const { data } = output;
      const visited = new Uint8Array(width * height);
      const windows = [];
      const isWindowPixel = (index) => {
        const r = source[index * 4];
        const g = source[index * 4 + 1];
        const b = source[index * 4 + 2];
        return Math.max(r, g, b) <= 150 && Math.max(r, g, b) - Math.min(r, g, b) <= 45;
      };

      for (const [top, bottom] of [[340, 420], [875, 955]]) {
        for (let y = top; y < bottom; y++) {
          for (let x = 0; x < width; x++) {
            const start = y * width + x;
            if (visited[start] || !isWindowPixel(start)) continue;
            const queue = [start];
            const points = [];
            visited[start] = 1;
            for (let cursor = 0; cursor < queue.length; cursor++) {
              const pixel = queue[cursor];
              const px = pixel % width;
              const py = Math.floor(pixel / width);
              points.push([px, py]);
              for (let dy = -1; dy <= 1; dy++) {
                for (let dx = -1; dx <= 1; dx++) {
                  const nx = px + dx;
                  const ny = py + dy;
                  if (nx < 0 || nx >= width || ny < top || ny >= bottom) continue;
                  const next = ny * width + nx;
                  if (visited[next] || !isWindowPixel(next)) continue;
                  visited[next] = 1;
                  queue.push(next);
                }
              }
            }
            const xs = points.map(([px]) => px);
            const ys = points.map(([, py]) => py);
            const left = Math.min(...xs);
            const right = Math.max(...xs);
            const upper = Math.min(...ys);
            const lower = Math.max(...ys);
            if (
              points.length >= 150 &&
              points.length <= 2500 &&
              right - left >= 8 &&
              right - left <= 40 &&
              lower - upper >= 12 &&
              lower - upper <= 55
            )
              windows.push([left, right, upper, lower]);
          }
        }
      }
      if (windows.length < 60) throw new Error(`Only found ${windows.length} B788 windows`);

      for (const [left, right, top, bottom] of windows) {
        for (let y = Math.max(0, top - 3); y <= Math.min(height - 1, bottom + 3); y++) {
          for (let x = Math.max(0, left - 3); x <= Math.min(width - 1, right + 3); x++) {
            const index = (y * width + x) * 4;
            const r = source[index];
            const g = source[index + 1];
            const b = source[index + 2];
            if (Math.max(r, g, b) - Math.min(r, g, b) > 50 || Math.max(r, g, b) > 230)
              continue;
            data.set(source.subarray(index, index + 4), index);
          }
        }
      }
      paintImage.context.putImageData(output, 0, 0);
      return {
        data: paintImage.canvas.toDataURL('image/webp', 1).split(',')[1],
        windows: windows.length,
      };
    }, { paint: `data:image/webp;base64,${paint.toString('base64')}`, sourceAtlas });
    await writeFile(resolve(preview, path), Buffer.from(encoded.data, 'base64'));
    console.log(`${path}: restored ${encoded.windows} B788 windows`);
  } finally {
    await browser.close();
  }
}

await copyFile(
  resolve(preview, 'liveries/b789/ana-standard.webp'),
  resolve(preview, 'liveries/b788/ana-standard.webp'),
);
await restoreModelWindows('liveries/b788/ana-standard.webp');
await restoreModelWindows('liveries/b788/jal.webp');
