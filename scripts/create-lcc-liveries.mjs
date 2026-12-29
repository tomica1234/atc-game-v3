import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium } from '@playwright/test';

const scratch =
  '/Users/tachibanashunta/.gemini/antigravity-cli/brain/281ff4a0-5cf9-4aaf-ae7c-b2604f6422db/scratch';
const preview = resolve('public/aircraft-preview');

const [a320Blank, a320Embedded, b738Blank, b738Sky] = await Promise.all([
  readFile(resolve(scratch, 'a320-blank.png')),
  readFile(resolve(scratch, 'a320-embedded-uv.jpg')),
  readFile(resolve(scratch, 'b738-blank.png')),
  readFile(resolve(preview, 'liveries/b738/sky.png')),
]);

const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  const outputs = await page.evaluate(
    async ({ a320BlankB64, a320EmbedB64, b738BlankB64, b738SkyB64 }) => {
      const toBytes = (b64) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
      const decode = async (b64, mime = 'image/png') => {
        const bmp = await createImageBitmap(new Blob([toBytes(b64)], { type: mime }));
        const c = document.createElement('canvas');
        c.width = bmp.width;
        c.height = bmp.height;
        c.getContext('2d').drawImage(bmp, 0, 0);
        bmp.close();
        return c;
      };

      const [a320Base, a320Ref, b738Base, b738Ref] = await Promise.all([
        decode(a320BlankB64),
        decode(a320EmbedB64, 'image/jpeg'),
        decode(b738BlankB64),
        decode(b738SkyB64),
      ]);

      // Build A320 fuselage & exact tailfin polygon silhouette mask (excluding horizontal stabilizer!)
      const a320Mask = document.createElement('canvas');
      a320Mask.width = 1024;
      a320Mask.height = 1024;
      {
        const mctx = a320Mask.getContext('2d');
        // Clip to fuselage region + exact left & right tailfin trapezoids (avoiding wings & horizontal stab)
        mctx.save();
        mctx.beginPath();
        mctx.rect(0, 64, 1024, 332);
        // Left tailfin
        mctx.moveTo(102, 762);
        mctx.lineTo(212, 762);
        mctx.lineTo(454, 988);
        mctx.lineTo(168, 990);
        mctx.closePath();
        // Right tailfin
        mctx.moveTo(922, 762);
        mctx.lineTo(812, 762);
        mctx.lineTo(570, 988);
        mctx.lineTo(856, 990);
        mctx.closePath();
        mctx.fillStyle = '#ffffff';
        mctx.fill();
        mctx.restore();

        const clipData = mctx.getImageData(0, 0, 1024, 1024);
        const src = a320Ref.getContext('2d').getImageData(0, 0, 1024, 1024);
        const out = mctx.createImageData(1024, 1024);
        for (let i = 0; i < 1024 * 1024; i++) {
          const idx = i * 4;
          if (clipData.data[idx + 3] < 128) continue;
          const lum = (src.data[idx] + src.data[idx + 1] + src.data[idx + 2]) / 3;
          if (lum < 248) {
            out.data[idx] = 255;
            out.data[idx + 1] = 255;
            out.data[idx + 2] = 255;
            out.data[idx + 3] = 255;
          }
        }
        mctx.putImageData(out, 0, 0);
      }

      // Build B738 fuselage, tailfin & winglet silhouette mask from sky.png
      const b738Mask = document.createElement('canvas');
      b738Mask.width = 2048;
      b738Mask.height = 2048;
      {
        const mctx = b738Mask.getContext('2d');
        const src = b738Ref.getContext('2d').getImageData(0, 0, 2048, 2048);
        const out = mctx.createImageData(2048, 2048);
        for (let y = 0; y < 2048; y++) {
          const fuse = y >= 2 && y <= 448;
          const tail = y >= 1600 && y <= 2044;
          if (!fuse && !tail) continue;
          for (let x = 0; x < 2048; x++) {
            if (tail && x > 710 && x < 1340) continue;
            const idx = (y * 2048 + x) * 4;
            const r = src.data[idx],
              g = src.data[idx + 1],
              b = src.data[idx + 2],
              a = src.data[idx + 3];
            const lum = (r + g + b) / 3;
            if (a > 20 && lum < 252) {
              out.data[idx] = 255;
              out.data[idx + 1] = 255;
              out.data[idx + 2] = 255;
              out.data[idx + 3] = 255;
            }
          }
        }
        mctx.putImageData(out, 0, 0);
      }

      // Paint helper that clips artwork to mask, multiplies base shading/doors on top, and stamps crisp opaque logos
      const renderA320 = (drawPaint, drawCrisp) => {
        const paint = document.createElement('canvas');
        paint.width = 1024;
        paint.height = 1024;
        const pctx = paint.getContext('2d');
        drawPaint(pctx);
        pctx.globalCompositeOperation = 'destination-in';
        pctx.drawImage(a320Mask, 0, 0);

        const out = document.createElement('canvas');
        out.width = 1024;
        out.height = 1024;
        const ctx = out.getContext('2d');
        ctx.drawImage(a320Base, 0, 0);
        ctx.save();
        ctx.globalCompositeOperation = 'multiply';
        ctx.drawImage(paint, 0, 0);
        ctx.restore();
        if (drawCrisp) {
          const crisp = document.createElement('canvas');
          crisp.width = 1024;
          crisp.height = 1024;
          const cctx = crisp.getContext('2d');
          drawCrisp(cctx);
          cctx.globalCompositeOperation = 'destination-in';
          cctx.drawImage(a320Mask, 0, 0);
          ctx.drawImage(crisp, 0, 0);
        }
        return out.toDataURL('image/png').split(',')[1];
      };

      const renderB738 = (drawPaint, drawCrisp) => {
        const paint = document.createElement('canvas');
        paint.width = 2048;
        paint.height = 2048;
        const pctx = paint.getContext('2d');
        drawPaint(pctx);
        pctx.globalCompositeOperation = 'destination-in';
        pctx.drawImage(b738Mask, 0, 0);

        const out = document.createElement('canvas');
        out.width = 2048;
        out.height = 2048;
        const ctx = out.getContext('2d');
        ctx.drawImage(b738Base, 0, 0);
        ctx.save();
        ctx.globalCompositeOperation = 'multiply';
        ctx.drawImage(paint, 0, 0);
        ctx.restore();
        if (drawCrisp) {
          const crisp = document.createElement('canvas');
          crisp.width = 2048;
          crisp.height = 2048;
          const cctx = crisp.getContext('2d');
          drawCrisp(cctx);
          cctx.globalCompositeOperation = 'destination-in';
          cctx.drawImage(b738Mask, 0, 0);
          ctx.drawImage(crisp, 0, 0);
        }
        return out.toDataURL('image/png').split(',')[1];
      };

      // 1. A320 Peach Aviation (APJ / MM) — Fuchsia magenta & purple wave + peach script
      const apj = renderA320(
        (c) => {
          c.fillStyle = '#ffffff';
          c.fillRect(0, 0, 1024, 1024);
          // Port aft wave (right side of upper strip x=540..1020, y=65..225)
          const g1 = c.createLinearGradient(560, 70, 960, 215);
          g1.addColorStop(0, '#e52b93');
          g1.addColorStop(0.55, '#b81778');
          g1.addColorStop(1, '#5e1d73');
          c.fillStyle = g1;
          c.beginPath();
          c.moveTo(520, 225);
          c.bezierCurveTo(610, 185, 680, 90, 790, 68);
          c.lineTo(1024, 68);
          c.lineTo(1024, 225);
          c.closePath();
          c.fill();
          // Coral ribbon accent
          c.fillStyle = '#ff6aa9';
          c.beginPath();
          c.moveTo(490, 225);
          c.bezierCurveTo(585, 182, 655, 92, 760, 68);
          c.lineTo(798, 68);
          c.bezierCurveTo(690, 95, 620, 186, 530, 225);
          c.closePath();
          c.fill();

          // Starboard aft wave (left side of lower strip x=0..504, y=240..395)
          const g2 = c.createLinearGradient(464, 242, 64, 385);
          g2.addColorStop(0, '#e52b93');
          g2.addColorStop(0.55, '#b81778');
          g2.addColorStop(1, '#5e1d73');
          c.fillStyle = g2;
          c.beginPath();
          c.moveTo(504, 395);
          c.bezierCurveTo(414, 355, 344, 260, 234, 240);
          c.lineTo(0, 240);
          c.lineTo(0, 395);
          c.closePath();
          c.fill();
          c.fillStyle = '#ff6aa9';
          c.beginPath();
          c.moveTo(534, 395);
          c.bezierCurveTo(439, 352, 369, 262, 264, 240);
          c.lineTo(226, 240);
          c.bezierCurveTo(334, 265, 404, 356, 494, 395);
          c.closePath();
          c.fill();

          // Both tailfins in Peach fuchsia-violet gradient
          const gt = c.createLinearGradient(0, 760, 0, 990);
          gt.addColorStop(0, '#e62c95');
          gt.addColorStop(0.6, '#b51576');
          gt.addColorStop(1, '#611d75');
          c.fillStyle = gt;
          c.fillRect(95, 755, 835, 240);
        },
        (c) => {
          // Forward fuselage "peach" titles
          c.font = 'italic 900 44px "Arial Rounded MT Bold", Arial, sans-serif';
          c.fillStyle = '#c8197e';
          c.fillText('peach', 188, 134);
          c.fillText('peach', 706, 306);
          c.font = '700 12px Arial, sans-serif';
          c.fillStyle = '#ffffff';
          c.fillText('JA820P', 835, 152);
          c.fillText('JA820P', 142, 324);

          // Bold white "peach" emblem centered inside both tailfins
          c.save();
          c.translate(226, 892);
          c.rotate(0.56);
          c.font = 'italic 900 50px "Arial Rounded MT Bold", Arial, sans-serif';
          c.fillStyle = '#ffffff';
          c.textAlign = 'center';
          c.fillText('peach', 0, 0);
          c.restore();

          c.save();
          c.translate(798, 892);
          c.rotate(-0.56);
          c.font = 'italic 900 50px "Arial Rounded MT Bold", Arial, sans-serif';
          c.fillStyle = '#ffffff';
          c.textAlign = 'center';
          c.fillText('peach', 0, 0);
          c.restore();
        },
      );

      // 2. A320 VietJet Air (VJC / VJ) — Scarlet red aft & tailfin + bright yellow stripes
      const vjc = renderA320(
        (c) => {
          c.fillStyle = '#ffffff';
          c.fillRect(0, 0, 1024, 1024);
          // Port red aft sweep
          c.fillStyle = '#d91920';
          c.beginPath();
          c.moveTo(585, 225);
          c.lineTo(725, 68);
          c.lineTo(1024, 68);
          c.lineTo(1024, 225);
          c.closePath();
          c.fill();
          c.fillStyle = '#ffd100';
          c.beginPath();
          c.moveTo(548, 225);
          c.lineTo(688, 68);
          c.lineTo(724, 68);
          c.lineTo(584, 225);
          c.closePath();
          c.fill();

          // Starboard red aft sweep
          c.fillStyle = '#d91920';
          c.beginPath();
          c.moveTo(439, 395);
          c.lineTo(299, 240);
          c.lineTo(0, 240);
          c.lineTo(0, 395);
          c.closePath();
          c.fill();
          c.fillStyle = '#ffd100';
          c.beginPath();
          c.moveTo(476, 395);
          c.lineTo(336, 240);
          c.lineTo(300, 240);
          c.lineTo(440, 395);
          c.closePath();
          c.fill();

          // Tailfins red with golden-yellow diagonal stripes
          c.fillStyle = '#d91920';
          c.fillRect(95, 755, 835, 240);
          c.fillStyle = '#ffd100';
          for (const dy of [-28, 22]) {
            c.beginPath();
            c.moveTo(110, 865 + dy);
            c.lineTo(410, 945 + dy);
            c.lineTo(410, 968 + dy);
            c.lineTo(110, 888 + dy);
            c.closePath();
            c.fill();

            c.beginPath();
            c.moveTo(914, 865 + dy);
            c.lineTo(614, 945 + dy);
            c.lineTo(614, 968 + dy);
            c.lineTo(914, 888 + dy);
            c.closePath();
            c.fill();
          }
        },
        (c) => {
          c.font = 'italic 900 28px Arial, sans-serif';
          c.fillStyle = '#d91920';
          c.fillText('VietjetAir.com', 166, 128);
          c.fillText('VietjetAir.com', 662, 300);
          c.font = '700 12px Arial, sans-serif';
          c.fillStyle = '#ffd100';
          c.fillText('VN-A669', 835, 152);
          c.fillText('VN-A669', 135, 324);

          for (const [tx, rot] of [
            [212, 0.24],
            [812, -0.24],
          ]) {
            c.save();
            c.translate(tx, 842);
            c.rotate(rot);
            c.font = 'italic 900 30px Arial, sans-serif';
            c.fillStyle = '#ffd100';
            c.textAlign = 'center';
            c.fillText('Vietjet', 0, 0);
            c.restore();
          }
        },
      );

      // 3. A320 StarFlyer (SFJ / 7G) — Iconic glossy obsidian black fuselage + black/white split tailfin
      const sfj = renderA320(
        (c) => {
          // Upper & lower fuselage deep obsidian charcoal-black above bright white belly curve + gold ribbon
          c.fillStyle = '#22262c';
          c.fillRect(0, 64, 1024, 118);
          c.fillRect(0, 238, 1024, 118);
          c.fillStyle = '#f5f7fa';
          c.fillRect(0, 182, 1024, 48);
          c.fillRect(0, 356, 1024, 44);
          c.fillStyle = '#c8a96a';
          c.fillRect(0, 180, 1024, 4);
          c.fillRect(0, 354, 1024, 4);

          // Split black & white diagonal tailfins (within exact tailfin wedge)
          c.fillStyle = '#1f2329';
          c.fillRect(95, 755, 835, 240);
          c.fillStyle = '#f5f7fa';
          // Left tailfin white aft wedge
          c.beginPath();
          c.moveTo(182, 762);
          c.lineTo(460, 762);
          c.lineTo(460, 995);
          c.lineTo(290, 995);
          c.closePath();
          c.fill();
          // Right tailfin white aft wedge
          c.beginPath();
          c.moveTo(842, 762);
          c.lineTo(564, 762);
          c.lineTo(564, 995);
          c.lineTo(734, 995);
          c.closePath();
          c.fill();
        },
        (c) => {
          c.font = '700 28px Arial, sans-serif';
          c.fillStyle = '#f6f8fb';
          c.fillText('STARFLYER', 186, 128);
          c.fillText('STARFLYER', 658, 300);
          c.font = '600 12px Arial, sans-serif';
          c.fillStyle = '#d7dde5';
          c.fillText('JA27MC', 835, 152);
          c.fillText('JA27MC', 142, 324);
          // Stylized comet-star mark on tailfins
          for (const [tx, ty] of [
            [234, 876],
            [790, 876],
          ]) {
            c.save();
            c.translate(tx, ty);
            c.fillStyle = '#c8a96a';
            c.beginPath();
            for (let i = 0; i < 8; i++) {
              const r = i % 2 === 0 ? 32 : 9;
              const a = (i * Math.PI) / 4;
              c.lineTo(Math.cos(a) * r, Math.sin(a) * r);
            }
            c.closePath();
            c.fill();
            c.restore();
          }
        },
      );

      // Helper for B738 tailfin + winglets + forward fuselage titles
      const makeB738Carrier = ({
        tailTop,
        tailBot,
        accent,
        titleMain,
        titleSub,
        titleColor,
        subColor,
        reg,
        tailMark,
      }) =>
        renderB738(
          (c) => {
            c.fillStyle = '#ffffff';
            c.fillRect(0, 0, 2048, 2048);
            const g = c.createLinearGradient(0, 1605, 0, 2040);
            g.addColorStop(0, tailTop);
            g.addColorStop(1, tailBot);
            c.fillStyle = g;
            // Paint both tailfins AND winglets
            c.fillRect(16, 1600, 690, 445);
            c.fillRect(1345, 1600, 695, 445);
            if (accent) {
              c.fillStyle = accent;
              // Sweeping ribbon across lower tailfins
              c.beginPath();
              c.moveTo(20, 1940);
              c.quadraticCurveTo(280, 1840, 695, 1995);
              c.lineTo(695, 2044);
              c.lineTo(20, 2044);
              c.closePath();
              c.fill();

              c.beginPath();
              c.moveTo(2028, 1940);
              c.quadraticCurveTo(1768, 1840, 1353, 1995);
              c.lineTo(1353, 2044);
              c.lineTo(2028, 2044);
              c.closePath();
              c.fill();
            }
          },
          (c) => {
            // Starboard upper strip (x=1260..1670, y=104) & Port lower strip (x=385..790, y=332)
            c.textBaseline = 'middle';
            c.font = 'italic 900 66px Arial, sans-serif';
            c.fillStyle = titleColor;
            c.fillText(titleMain, 1255, 98);
            c.fillText(titleMain, 392, 326);
            if (titleSub) {
              const w = c.measureText(titleMain).width;
              c.font = 'italic 700 52px Arial, sans-serif';
              c.fillStyle = subColor || titleColor;
              c.fillText(titleSub, 1255 + w + 12, 102);
              c.fillText(titleSub, 392 + w + 12, 330);
            }
            c.font = '700 22px Arial, sans-serif';
            c.fillStyle = '#26303a';
            c.fillText(reg, 265, 76);
            c.fillText(reg, 1712, 304);

            // Tailfin emblems
            for (const [tx, ty, side] of [
              [185, 1845, 1],
              [1863, 1845, -1],
            ]) {
              c.save();
              c.translate(tx, ty);
              tailMark(c, side);
              c.restore();
            }
          },
        );

      // 4. B738 Solaseed Air (SNJ / 6J) — Pistachio lime-green tailfin + white sprouting seed emblem
      const snj = makeB738Carrier({
        tailTop: '#97d243',
        tailBot: '#73b229',
        accent: '#b8e86b',
        titleMain: 'Solaseed',
        titleSub: 'Air',
        titleColor: '#76b72a',
        subColor: '#6f7c85',
        reg: 'JA812X',
        tailMark: (c) => {
          c.strokeStyle = '#ffffff';
          c.lineWidth = 18;
          c.lineCap = 'round';
          c.beginPath();
          c.arc(0, 10, 74, Math.PI * 0.18, Math.PI * 1.45);
          c.stroke();
          c.fillStyle = '#ffffff';
          c.beginPath();
          c.ellipse(26, -24, 34, 18, -0.55, 0, Math.PI * 2);
          c.fill();
        },
      });

      // 5. B738 Jeju Air (JJA / 7C) — Vibrant Jeju tangerine-orange tailfin + coral stone dots
      const jja = makeB738Carrier({
        tailTop: '#ff6600',
        tailBot: '#e64900',
        accent: '#ff9438',
        titleMain: 'JEJU',
        titleSub: 'air',
        titleColor: '#ff5500',
        subColor: '#545d66',
        reg: 'HL8063',
        tailMark: (c, side) => {
          c.fillStyle = '#ffffff';
          c.font = 'italic 900 76px Arial, sans-serif';
          c.textAlign = 'center';
          c.fillText('JEJU', 0, -10);
          c.fillStyle = '#ffe066';
          c.beginPath();
          c.arc(54 * side, -56, 18, 0, Math.PI * 2);
          c.fill();
        },
      });

      // 6. B738 T'way Air (TWB / TW) — Crimson-red tailfin + bold white t' mark & green accent
      const twb = makeB738Carrier({
        tailTop: '#d81e2c',
        tailBot: '#ac121f',
        accent: '#76bc21',
        titleMain: "t'way",
        titleSub: '',
        titleColor: '#d41d2b',
        subColor: '#76bc21',
        reg: 'HL8306',
        tailMark: (c) => {
          c.fillStyle = '#ffffff';
          c.font = 'italic 900 116px "Arial Rounded MT Bold", Arial, sans-serif';
          c.textAlign = 'center';
          c.fillText("t'", 0, 14);
        },
      });

      return { apj, vjc, sfj, snj, jja, twb };
    },
    {
      a320BlankB64: a320Blank.toString('base64'),
      a320EmbedB64: a320Embedded.toString('base64'),
      b738BlankB64: b738Blank.toString('base64'),
      b738SkyB64: b738Sky.toString('base64'),
    },
  );

  await mkdir(resolve(preview, 'liveries/a320'), { recursive: true });
  await mkdir(resolve(preview, 'liveries/b738'), { recursive: true });
  await Promise.all([
    writeFile(resolve(preview, 'liveries/a320/apj.png'), Buffer.from(outputs.apj, 'base64')),
    writeFile(resolve(preview, 'liveries/a320/vjc.png'), Buffer.from(outputs.vjc, 'base64')),
    writeFile(resolve(preview, 'liveries/a320/sfj.png'), Buffer.from(outputs.sfj, 'base64')),
    writeFile(resolve(preview, 'liveries/b738/snj.png'), Buffer.from(outputs.snj, 'base64')),
    writeFile(resolve(preview, 'liveries/b738/jja.png'), Buffer.from(outputs.jja, 'base64')),
    writeFile(resolve(preview, 'liveries/b738/twb.png'), Buffer.from(outputs.twb, 'base64')),
  ]);
  console.log('Generated all 6 custom LCC paintkit liveries (apj, vjc, sfj, snj, jja, twb)');
} finally {
  await browser.close();
}
