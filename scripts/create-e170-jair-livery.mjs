import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { chromium } from '@playwright/test';

const preview = resolve('public/aircraft-preview');
const output = resolve(preview, 'liveries/e170/j-air.png');
const blankUrl =
  'https://raw.githubusercontent.com/FGMEMBERS/E-jet-family/45be9f83c479c5df6a03b117513aae740ffe9cc3/Models/blank.png';

const response = await fetch(blankUrl, { signal: AbortSignal.timeout(30000) });
if (!response.ok) throw new Error(`HTTP ${response.status} downloading the E170 paintkit`);
const blank = Buffer.from(await response.arrayBuffer());
const jalAtlas = await readFile(resolve(preview, 'liveries/b738/jal.png'));
const jairWordmark = await readFile(resolve('scripts/assets/e170/j-air-wordmark.svg'), 'utf8');

const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  const encoded = await page.evaluate(
    async ({ blank, jalAtlas, jairWordmark }) => {
      const bytes = (base64) =>
        Uint8Array.from(atob(base64), (character) => character.charCodeAt(0));
      const image = async (data, type) => {
        const bitmap = await createImageBitmap(new Blob([bytes(data)], { type }));
        const canvas = document.createElement('canvas');
        canvas.width = bitmap.width;
        canvas.height = bitmap.height;
        canvas.getContext('2d').drawImage(bitmap, 0, 0);
        bitmap.close();
        return canvas;
      };

      const [base, jal] = await Promise.all([
        image(blank, 'image/png'),
        image(jalAtlas, 'image/png'),
      ]);
      const wordmark = new Image();
      wordmark.src =
        'data:image/svg+xml;charset=utf-8,' +
        encodeURIComponent(new TextDecoder().decode(bytes(jairWordmark)));
      await wordmark.decode();
      const ctx = base.getContext('2d');
      const logoPixels = jal.getContext('2d').getImageData(105, 1782, 184, 160);
      for (let offset = 0; offset < logoPixels.data.length; offset += 4) {
        const [red, green, blue] = logoPixels.data.slice(offset, offset + 3);
        const chroma = Math.max(0, Math.min(1, (red - Math.max(green, blue) - 12) / 120));
        logoPixels.data[offset] = 215;
        logoPixels.data[offset + 1] = 25;
        logoPixels.data[offset + 2] = 44;
        logoPixels.data[offset + 3] = Math.round(chroma * 255);
      }
      const tailLogo = document.createElement('canvas');
      tailLogo.width = 184;
      tailLogo.height = 160;
      tailLogo.getContext('2d').putImageData(logoPixels, 0, 0);

      // The E170 paintkit atlas lays out one fuselage side along the upper
      // strip and the opposite side along the lower strip.
      ctx.drawImage(wordmark, 1045, 395, 270, 52);
      ctx.drawImage(wordmark, 735, 790, 270, 52);
      ctx.drawImage(tailLogo, 115, 148, 128, 112);
      ctx.drawImage(tailLogo, 1805, 565, 128, 112);

      ctx.fillStyle = '#22272d';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = '600 22px Arial, sans-serif';
      ctx.fillText('JA223J', 575, 402);
      ctx.fillText('JA223J', 1464, 813);

      return base.toDataURL('image/png').split(',')[1];
    },
    {
      blank: blank.toString('base64'),
      jalAtlas: jalAtlas.toString('base64'),
      jairWordmark: Buffer.from(jairWordmark).toString('base64'),
    },
  );
  await mkdir(dirname(output), { recursive: true });
  await writeFile(output, Buffer.from(encoded, 'base64'));
  console.log(`Generated ${output}`);
} finally {
  await browser.close();
}
