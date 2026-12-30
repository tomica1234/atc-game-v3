import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium } from '@playwright/test';

const scratch =
  '/Users/tachibanashunta/.gemini/antigravity-cli/brain/281ff4a0-5cf9-4aaf-ae7c-b2604f6422db/scratch';
const preview = resolve('public/aircraft-preview');

const [a320Blank, a320Embedded, a320Jst, a320Overlay, b738Blank, b738Kal] = await Promise.all([
  readFile(resolve(scratch, 'a320-blank.png')),
  readFile(resolve(scratch, 'a320-embedded-uv.jpg')),
  readFile(resolve(preview, 'liveries/a320/jst.png')),
  readFile(resolve(scratch, 'ref/a320-overlay-1024.png')),
  readFile(resolve(scratch, 'b738-blank.png')),
  readFile(resolve(preview, 'liveries/b738/kal.png')),
]);

const browser = await chromium.launch({ args: ['--mute-audio'] });
try {
  const page = await browser.newPage();
  const outputs = await page.evaluate(
    async ({
      a320BlankB64,
      a320EmbedB64,
      a320JstB64,
      a320OverlayB64,
      b738BlankB64,
      b738KalB64,
    }) => {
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

      const [a320Base, a320Ref, a320JstImg, a320Doors, b738Base, b738KalImg] = await Promise.all([
        decode(a320BlankB64),
        decode(a320EmbedB64, 'image/jpeg'),
        decode(a320JstB64),
        decode(a320OverlayB64),
        decode(b738BlankB64),
        decode(b738KalB64),
      ]);

      // -------------------------------------------------------------------------
      // 1. Exact UV masks for A320 (1024x1024, slot: image1)
      //    - Port fuselage: y=66..218 (nose x=0 -> tail x=1024, windows y=129)
      //    - Starboard fuselage: y=238..390 (tail x=0 -> nose x=1024, windows y=298)
      //    - Under-wing belly fairing: extracted directly from JA01JJ's orange belly island!
      //    - Engine nacelles: left [11..220, 401..509], right [803..1012, 401..509]
      //    - Starboard (right) tailfin: bottom-LEFT [102..454, 760..990]
      //      (rudder trailing edge on LEFT (104,760)->(170,986); leading edge on RIGHT (204,760)->(446,986))
      //    - Port (left) tailfin: bottom-RIGHT [570..922, 760..990]
      //      (leading edge on LEFT (820,760)->(578,986); rudder trailing edge on RIGHT (920,760)->(854,986))
      // -------------------------------------------------------------------------
      const a320Mask = document.createElement('canvas');
      a320Mask.width = 1024;
      a320Mask.height = 1024;
      {
        const mctx = a320Mask.getContext('2d');
        mctx.save();
        mctx.beginPath();
        // Fuselage upper (Port) & lower (Starboard) strips
        mctx.rect(0, 64, 1024, 330);
        // Left & right engine nacelles
        mctx.rect(11, 401, 209, 108);
        mctx.rect(803, 401, 209, 108);
        // Starboard tailfin (bottom-left, extending all the way down dorsal fillet to y=1022)
        mctx.moveTo(100, 758);
        mctx.lineTo(214, 758);
        mctx.lineTo(464, 1022);
        mctx.lineTo(160, 1022);
        mctx.closePath();
        // Port tailfin (bottom-right, extending all the way down dorsal fillet to y=1022)
        mctx.moveTo(924, 758);
        mctx.lineTo(810, 758);
        mctx.lineTo(560, 1022);
        mctx.lineTo(864, 1022);
        mctx.closePath();
        mctx.fillStyle = '#ffffff';
        mctx.fill();
        mctx.restore();

        const clipData = mctx.getImageData(0, 0, 1024, 1024);
        const refData = a320Ref.getContext('2d').getImageData(0, 0, 1024, 1024);
        const jstData = a320JstImg.getContext('2d').getImageData(0, 0, 1024, 1024);
        const out = mctx.createImageData(1024, 1024);
        for (let y = 0; y < 1024; y++) {
          for (let x = 0; x < 1024; x++) {
            const idx = (y * 1024 + x) * 4;
            // Exact belly fairing mask from JA01JJ orange belly UV island (y=380..605, x=205..820)
            const jr = jstData.data[idx],
              jg = jstData.data[idx + 1],
              jb = jstData.data[idx + 2];
            const isOrangeBelly =
              y >= 380 && y <= 605 && x >= 205 && x <= 820 && jr > 180 && jg < 100 && jb < 40;
            if (isOrangeBelly) {
              out.data[idx] = out.data[idx + 1] = out.data[idx + 2] = out.data[idx + 3] = 255;
              continue;
            }
            if (clipData.data[idx + 3] < 128) continue;
            const inEngine = (x >= 11 && x <= 220 || x >= 803 && x <= 1012) && y >= 401 && y <= 509;
            const inTailfin = y >= 758;
            const lum = (refData.data[idx] + refData.data[idx + 1] + refData.data[idx + 2]) / 3;
            if (inEngine || inTailfin || lum < 248) {
              out.data[idx] = out.data[idx + 1] = out.data[idx + 2] = out.data[idx + 3] = 255;
            }
          }
        }
        mctx.putImageData(out, 0, 0);
      }

      // Separate belly-only mask for A320 belly coloring without touching wings
      const a320BellyMask = document.createElement('canvas');
      a320BellyMask.width = 1024;
      a320BellyMask.height = 1024;
      {
        const bctx = a320BellyMask.getContext('2d');
        const jstData = a320JstImg.getContext('2d').getImageData(0, 0, 1024, 1024);
        const out = bctx.createImageData(1024, 1024);
        for (let y = 380; y <= 605; y++) {
          for (let x = 205; x <= 820; x++) {
            const idx = (y * 1024 + x) * 4;
            if (jstData.data[idx] > 180 && jstData.data[idx + 1] < 100 && jstData.data[idx + 2] < 40) {
              out.data[idx] = out.data[idx + 1] = out.data[idx + 2] = out.data[idx + 3] = 255;
            }
          }
        }
        bctx.putImageData(out, 0, 0);
      }

      // -------------------------------------------------------------------------
      // 2. Exact UV mask for B737-800 (2048x2048, slot: _37-800)
      //    Derived from KAL.png + Blank.png so fuselage, dorsal spine, belly keel,
      //    engine cowlings, both vertical stabilizer sides, AND all 4 winglet faces
      //    are cleanly paintable with zero bleed onto wings or horizontal stabilizers!
      // -------------------------------------------------------------------------
      const b738Mask = document.createElement('canvas');
      b738Mask.width = 2048;
      b738Mask.height = 2048;
      {
        const mctx = b738Mask.getContext('2d');
        const kal = b738KalImg.getContext('2d').getImageData(0, 0, 2048, 2048);
        const base = b738Base.getContext('2d').getImageData(0, 0, 2048, 2048);
        const out = mctx.createImageData(2048, 2048);
        for (let y = 0; y < 2048; y++) {
          const inFuse = y >= 4 && y <= 446;
          const inDorsalOrBelly = y >= 466 && y <= 666;
          const inEngines = y >= 680 && y <= 1272;
          const inTailAndWinglets = y >= 1604 && y <= 2042;
          if (!inFuse && !inDorsalOrBelly && !inEngines && !inTailAndWinglets) continue;
          for (let x = 0; x < 2048; x++) {
            if (inDorsalOrBelly && x < 224) continue;
            if (inDorsalOrBelly && x > 1945) continue;
            if (inEngines && (x < 296 || x > 1534)) continue;
            if (inTailAndWinglets && x > 690 && x < 1358) continue;
            const idx = (y * 2048 + x) * 4;
            const ka = kal.data[idx + 3],
              klum = (kal.data[idx] + kal.data[idx + 1] + kal.data[idx + 2]) / 3;
            const ba = base.data[idx + 3],
              blum = (base.data[idx] + base.data[idx + 1] + base.data[idx + 2]) / 3;
            if ((ka > 20 && klum < 252) || (ba > 20 && blum < 252)) {
              out.data[idx] = out.data[idx + 1] = out.data[idx + 2] = out.data[idx + 3] = 255;
            }
          }
        }
        mctx.putImageData(out, 0, 0);
      }

      const paintBelly = (ctx, fillStyle) => {
        const tmp = document.createElement('canvas');
        tmp.width = 1024;
        tmp.height = 1024;
        const t = tmp.getContext('2d');
        t.fillStyle = fillStyle;
        t.fillRect(200, 380, 625, 230);
        t.globalCompositeOperation = 'destination-in';
        t.drawImage(a320BellyMask, 0, 0);
        ctx.drawImage(tmp, 0, 0);
      };

      const renderA320 = (drawPaint, drawCrisp) => {
        const paint = document.createElement('canvas');
        paint.width = 1024;
        paint.height = 1024;
        const pctx = paint.getContext('2d');
        pctx.fillStyle = '#ffffff';
        pctx.fillRect(0, 0, 1024, 1024);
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
        // Re-overlay crisp door outlines & emergency exit stencils on top of fuselage graphics
        ctx.drawImage(a320Doors, 0, 0);
        return out.toDataURL('image/png').split(',')[1];
      };

      const renderB738 = (drawPaint, drawCrisp) => {
        const paint = document.createElement('canvas');
        paint.width = 2048;
        paint.height = 2048;
        const pctx = paint.getContext('2d');
        pctx.fillStyle = '#ffffff';
        pctx.fillRect(0, 0, 2048, 2048);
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

      // Helper: draw authentic Peach custom rounded logotype (with signature curled stem on 'p')
      const drawPeachLogo = (c, x, y, scale, color) => {
        c.save();
        c.translate(x, y);
        c.scale(scale, scale);
        c.strokeStyle = color;
        c.fillStyle = color;
        c.lineCap = 'round';
        c.lineJoin = 'round';
        const sw = 10.5;
        c.lineWidth = sw;
        // 'p' with signature left leaf-curl at top of stem + descender + round bowl
        c.beginPath();
        c.moveTo(-10, -24);
        c.quadraticCurveTo(-2, -24, 0, -15);
        c.lineTo(0, 34);
        c.stroke();
        c.beginPath();
        c.arc(17, 1, 16.5, 0, Math.PI * 2);
        c.stroke();
        // 'e' (clockwise full rounded loop + horizontal crossbar)
        c.beginPath();
        c.moveTo(43, 1);
        c.lineTo(75, 1);
        c.arc(59, 1, 16.5, 0.04, Math.PI * 1.78, false);
        c.stroke();
        // 'a'
        c.beginPath();
        c.arc(101, 1, 16.5, 0, Math.PI * 2);
        c.moveTo(117.5, -15);
        c.lineTo(117.5, 17);
        c.stroke();
        // 'c'
        c.beginPath();
        c.arc(146, 1, 16.5, 0.58, Math.PI * 2 - 0.58);
        c.stroke();
        // 'h'
        c.beginPath();
        c.moveTo(171, -30);
        c.lineTo(171, 17);
        c.moveTo(171, -2);
        c.arc(187.5, -1, 16.5, Math.PI, 0);
        c.lineTo(204, 17);
        c.stroke();
        c.restore();
      };

      // Helper: draw authentic StarFlyer calligraphic 'Sf' ribbon monogram (seen on tail & white engines!)
      const drawStarFlyerMonogram = (c, cx, cy, scale, color) => {
        c.save();
        c.translate(cx, cy);
        c.scale(scale, scale);
        c.strokeStyle = color;
        c.lineCap = 'round';
        c.lineJoin = 'round';
        // Flowing 'S' calligraphic ribbon
        c.lineWidth = 6.2;
        c.beginPath();
        c.moveTo(32, -44);
        c.bezierCurveTo(6, -54, -26, -34, -14, -12);
        c.bezierCurveTo(-2, 10, 30, 8, 12, 32);
        c.bezierCurveTo(-6, 54, -40, 44, -44, 24);
        c.stroke();
        // Intersecting sweeping 'f' ascender & crossbar
        c.lineWidth = 5.6;
        c.beginPath();
        c.moveTo(44, -26);
        c.bezierCurveTo(28, -32, 14, -12, 4, 18);
        c.bezierCurveTo(-4, 42, -14, 58, -28, 62);
        c.stroke();
        c.lineWidth = 4.6;
        c.beginPath();
        c.moveTo(-26, 8);
        c.quadraticCurveTo(8, 2, 42, 6);
        c.stroke();
        c.restore();
      };

      // Helper: draw 5-pointed star
      const drawStar5 = (c, cx, cy, rOuter, rInner, rot, fill) => {
        c.save();
        c.translate(cx, cy);
        c.rotate(rot);
        c.beginPath();
        for (let i = 0; i < 10; i++) {
          const r = i % 2 === 0 ? rOuter : rInner;
          const a = -Math.PI / 2 + (i * Math.PI) / 5;
          if (i === 0) c.moveTo(Math.cos(a) * r, Math.sin(a) * r);
          else c.lineTo(Math.cos(a) * r, Math.sin(a) * r);
        }
        c.closePath();
        c.fillStyle = fill;
        c.fill();
        c.restore();
      };

      // =========================================================================
      // LIVERY 1: A320 Peach Aviation (APJ / MM — JA819P)
      // Matched directly to FlightGear fgdata Peach/A320-tex.png & photo-peach.jpg!
      // =========================================================================
      const apj = renderA320(
        (c) => {
          // Belly fairing in deep Peach berry-plum
          paintBelly(c, '#921a66');

          // Helper for fuselage side: noseX -> tailX (dir = +1 for Port upper strip, -1 for Starboard lower strip)
          const drawPeachSide = (noseX, topY, botY, dir) => {
            const X = (u) => noseX + dir * u * 1024;
            const H = botY - topY;
            const Y = (v) => topY + v * H;

            // 1. Deep berry-plum magenta mid & lower fuselage body (from under nose sweeping up over wing to aft)
            const gBody = c.createLinearGradient(0, topY, 0, botY);
            gBody.addColorStop(0, '#b52780');
            gBody.addColorStop(0.55, '#961c69');
            gBody.addColorStop(1, '#731250');
            c.fillStyle = gBody;
            c.beginPath();
            c.moveTo(X(0.055), Y(0.76));
            c.bezierCurveTo(X(0.16), Y(0.74), X(0.24), Y(0.56), X(0.335), Y(0.02));
            c.lineTo(X(0.59), Y(0.02));
            c.bezierCurveTo(X(0.68), Y(0.16), X(0.74), Y(0.52), X(0.775), Y(0.88));
            c.lineTo(X(0.74), Y(1.0));
            c.lineTo(X(0.055), Y(1.0));
            c.closePath();
            c.fill();

            // 2. Brighter Peach orchid-pink aft fuselage wedge sweeping seamlessly into the tailfin
            c.fillStyle = '#de57ac';
            c.beginPath();
            c.moveTo(X(0.56), Y(0.02));
            c.lineTo(X(0.985), Y(0.02));
            c.lineTo(X(0.985), Y(0.36));
            c.bezierCurveTo(X(0.88), Y(0.42), X(0.81), Y(0.65), X(0.76), Y(0.88));
            c.bezierCurveTo(X(0.72), Y(0.48), X(0.66), Y(0.16), X(0.56), Y(0.02));
            c.closePath();
            c.fill();

            // 3. Vibrant Peach pink circular roundel segment on aft fuselage (continuing onto tailfin!)
            c.fillStyle = '#eb63b6';
            c.beginPath();
            c.arc(X(0.915), Y(0.02), H * 0.64, 0, Math.PI * 2);
            c.fill();

            // Clean white lower tailcone for JA819P registration
            c.fillStyle = '#ffffff';
            c.beginPath();
            c.moveTo(X(0.745), Y(1.0));
            c.bezierCurveTo(X(0.79), Y(0.68), X(0.86), Y(0.56), X(1.0), Y(0.52));
            c.lineTo(X(1.0), Y(1.0));
            c.closePath();
            c.fill();
          };

          // Port (upper strip y=66..218, nose=0 -> tail=1024)
          drawPeachSide(0, 66, 218, 1);
          // Starboard (lower strip y=238..390, nose=1024 -> tail=0)
          drawPeachSide(1024, 238, 390, -1);

          // Engine nacelles in rich Peach fuchsia-magenta (preserving intake lip silver!)
          const gEng = c.createLinearGradient(0, 401, 0, 509);
          gEng.addColorStop(0, '#c02d88');
          gEng.addColorStop(0.6, '#9b1e6d');
          gEng.addColorStop(1, '#751352');
          c.fillStyle = gEng;
          c.fillRect(24, 401, 186, 108);
          c.fillRect(814, 401, 186, 108);

          // Both tailfins in Peach pink + circular roundel motif all the way down to y=1024
          c.fillStyle = '#de57ac';
          c.fillRect(96, 756, 832, 268);
          c.fillStyle = '#eb63b6';
          c.beginPath();
          c.arc(255, 892, 136, 0, Math.PI * 2);
          c.arc(769, 892, 136, 0, Math.PI * 2);
          c.fill();
          // Deeper magenta crescent inside roundel (as in fg-peach.png & photo-peach.jpg)
          c.strokeStyle = '#b6247f';
          c.lineWidth = 15;
          c.beginPath();
          c.arc(255, 892, 130, 0.25, 2.35);
          c.stroke();
          c.beginPath();
          c.arc(769, 892, 130, Math.PI - 2.35, Math.PI - 0.25);
          c.stroke();
        },
        (c) => {
          // Forward fuselage magenta 'peach' ABOVE cabin window line (windows at y=129 / y=298!)
          drawPeachLogo(c, 168, 101, 0.43, '#b82582');
          drawPeachLogo(c, 770, 270, 0.43, '#b82582');

          // Engine cowling 'FLYPEACH.COM'
          c.font = '700 11px Arial, sans-serif';
          c.fillStyle = '#ffffff';
          c.textAlign = 'center';
          c.fillText('FLYPEACH.COM', 115, 452);
          c.fillText('FLYPEACH.COM', 909, 452);

          // Lower white tailcone registration + Japanese flag
          c.textAlign = 'left';
          c.font = '700 11px Arial, sans-serif';
          c.fillStyle = '#262a30';
          c.fillText('JA819P', 832, 184);
          c.fillStyle = '#ffffff';
          c.fillRect(816, 175, 13, 9);
          c.strokeStyle = '#cccccc';
          c.lineWidth = 0.6;
          c.strokeRect(816, 175, 13, 9);
          c.fillStyle = '#bc002d';
          c.beginPath();
          c.arc(822.5, 179.5, 2.7, 0, Math.PI * 2);
          c.fill();

          c.fillStyle = '#262a30';
          c.fillText('JA819P', 150, 354);
          c.fillStyle = '#ffffff';
          c.fillRect(134, 345, 13, 9);
          c.strokeRect(134, 345, 13, 9);
          c.fillStyle = '#bc002d';
          c.beginPath();
          c.arc(140.5, 349.5, 2.7, 0, Math.PI * 2);
          c.fill();

          // Giant diagonal white 'peach' parallel to leading edge on BOTH tailfins!
          // 1. Starboard (RIGHT) tailfin (bottom-LEFT UV [100..464, 758..1022]):
          //    Leading edge slopes DOWN-RIGHT (+45.5 deg) from top (204,760) to aft fuselage (454,1015).
          //    'p' starts near top of fin and 'e-a-c-h' slopes DOWN-RIGHT cleanly inside the pink fin!
          c.save();
          c.translate(138, 824);
          c.rotate(0.80);
          drawPeachLogo(c, 0, 0, 0.86, '#ffffff');
          c.restore();

          // 2. Port (LEFT) tailfin (bottom-RIGHT UV [560..924, 758..1022]):
          //    Leading edge climbs UP-RIGHT (-45.5 deg) from aft fuselage (570,1015) to top (820,760).
          //    'p' starts at the dorsal base and 'e-a-c-h' climbs UP-RIGHT cleanly inside the pink fin!
          c.save();
          c.translate(704, 984);
          c.rotate(-0.80);
          drawPeachLogo(c, 0, 0, 0.86, '#ffffff');
          c.restore();
        },
      );

      // =========================================================================
      // LIVERY 2: A320 StarFlyer (SFJ / 7G — JA27MC)
      // Matched 1:1 to photo-starflyer.jpg (Tatsuya Matsui asymmetric black/white tail + white engines with 'Sf'!)
      // =========================================================================
      const sfj = renderA320(
        (c) => {
          const drawSfjSide = (noseX, topY, botY, dir) => {
            const X = (u) => noseX + dir * u * 1024;
            const H = botY - topY;
            const Y = (v) => topY + v * H;

            // Glossy obsidian jet-black upper & mid fuselage curving smoothly from nose tip to tail
            c.fillStyle = '#181b20';
            c.beginPath();
            c.moveTo(X(0.0), Y(0.0));
            c.lineTo(X(1.0), Y(0.0));
            c.lineTo(X(1.0), Y(0.46));
            c.bezierCurveTo(X(0.86), Y(0.52), X(0.76), Y(0.76), X(0.56), Y(0.74));
            c.bezierCurveTo(X(0.32), Y(0.72), X(0.10), Y(0.68), X(0.0), Y(0.54));
            c.closePath();
            c.fill();

            // Champagne-gold hairline accent along black/white sweep
            c.strokeStyle = '#c5a667';
            c.lineWidth = 2.4;
            c.beginPath();
            c.moveTo(X(0.0), Y(0.545));
            c.bezierCurveTo(X(0.10), Y(0.685), X(0.32), Y(0.725), X(0.56), Y(0.745));
            c.bezierCurveTo(X(0.76), Y(0.765), X(0.86), Y(0.525), X(1.0), Y(0.465));
            c.stroke();
          };

          drawSfjSide(0, 66, 218, 1);
          drawSfjSide(1024, 238, 390, -1);

          // ASYMMETRIC INVERTED TAILFINS (Tatsuya Matsui signature!):
          // - Port (LEFT) tailfin = bottom-RIGHT island [560..924, 756..1024] -> ALL JET-BLACK down to fuselage spine!
          c.fillStyle = '#181b20';
          c.fillRect(558, 756, 370, 268);

          // - Starboard (RIGHT) tailfin = bottom-LEFT island [96..466, 756..1024] -> PURE GLOSSY WHITE down to fuselage spine!
          c.fillStyle = '#f7f9fc';
          c.fillRect(96, 756, 370, 268);
        },
        (c) => {
          // Wide-tracked 'S T A R F L Y E R' ABOVE cabin windows (windows are at y=129 / y=298!)
          c.fillStyle = '#f5f8fc';
          c.font = '700 17px "Helvetica Neue", Arial, sans-serif';
          c.textAlign = 'left';
          c.fillText('S T A R F L Y E R', 176, 108);
          c.fillText('S T A R F L Y E R', 666, 277);

          // 'City of Kitakyushu' script above aft windows
          c.font = 'italic 600 10px Georgia, serif';
          c.fillStyle = '#dfe5ee';
          c.fillText('City of Kitakyushu', 672, 113);
          c.fillText('City of Kitakyushu', 274, 282);

          // Registration 'JA27MC' on white lower rear fuselage
          c.font = '700 11px Arial, sans-serif';
          c.fillStyle = '#1c2026';
          c.fillText('JA27MC', 822, 184);
          c.fillText('JA27MC', 152, 353);

          // Calligraphic 'Sf' monogram on BOTH white engine cowlings (photo-starflyer.jpg!)
          drawStarFlyerMonogram(c, 114, 452, 0.34, '#181b20');
          drawStarFlyerMonogram(c, 908, 452, 0.34, '#181b20');

          // Inverted 'Sf' calligraphic monogram on tailfins:
          // - Starboard (WHITE tailfin, bottom-left): BLACK 'Sf' monogram
          drawStarFlyerMonogram(c, 252, 892, 1.08, '#15181d');
          // - Port (BLACK tailfin, bottom-right): WHITE 'Sf' monogram
          drawStarFlyerMonogram(c, 772, 892, 1.08, '#f7f9fc');
        },
      );

      // =========================================================================
      // LIVERY 3: A320 VietJet Air (VJC / VJ — VN-A669)
      // Matched 1:1 to photo-vietjet.jpg (clean white front, diagonal gold/orange
      // ribbons at wing, red rear half with large white 'VietjetAir.com' ABOVE windows,
      // red engines with yellow star, red+yellow tail with diagonal 'VietjetAir.com'!)
      // =========================================================================
      const vjc = renderA320(
        (c) => {
          // Red aft belly fairing
          paintBelly(c, '#d91f26');

          const drawVjcSide = (noseX, topY, botY, dir) => {
            const X = (u) => noseX + dir * u * 1024;
            const H = botY - topY;
            const Y = (v) => topY + v * H;

            // Golden-yellow & orange diagonal transition ribbons over wing root (u = 0.34..0.45)
            c.fillStyle = '#ffd100';
            c.beginPath();
            c.moveTo(X(0.41), Y(0.0));
            c.lineTo(X(0.47), Y(0.0));
            c.lineTo(X(0.36), Y(1.0));
            c.lineTo(X(0.30), Y(1.0));
            c.closePath();
            c.fill();

            c.fillStyle = '#f58220';
            c.beginPath();
            c.moveTo(X(0.445), Y(0.0));
            c.lineTo(X(0.50), Y(0.0));
            c.lineTo(X(0.395), Y(1.0));
            c.lineTo(X(0.34), Y(1.0));
            c.closePath();
            c.fill();

            // Solid scarlet-red rear half of fuselage (u = 0.475..0.96)
            c.fillStyle = '#da2128';
            c.beginPath();
            c.moveTo(X(0.475), Y(0.0));
            c.lineTo(X(1.0), Y(0.0));
            c.lineTo(X(1.0), Y(0.44));
            c.bezierCurveTo(X(0.90), Y(0.55), X(0.81), Y(0.82), X(0.70), Y(1.0));
            c.lineTo(X(0.375), Y(1.0));
            c.closePath();
            c.fill();

            // Golden-yellow & white swept upsweep under rear tailcone (photo-vietjet.jpg!)
            c.fillStyle = '#ffd100';
            c.beginPath();
            c.moveTo(X(0.68), Y(1.0));
            c.bezierCurveTo(X(0.78), Y(0.82), X(0.87), Y(0.58), X(0.97), Y(0.44));
            c.lineTo(X(1.0), Y(0.54));
            c.bezierCurveTo(X(0.90), Y(0.68), X(0.81), Y(0.88), X(0.74), Y(1.0));
            c.closePath();
            c.fill();
          };

          drawVjcSide(0, 66, 218, 1);
          drawVjcSide(1024, 238, 390, -1);

          // Scarlet-red engine cowlings with golden-yellow intake lip ring!
          c.fillStyle = '#da2128';
          c.fillRect(20, 401, 192, 108);
          c.fillRect(812, 401, 192, 108);
          c.fillStyle = '#ffd100';
          c.fillRect(14, 401, 10, 108);
          c.fillRect(1000, 401, 10, 108);

          // Tailfins: Scarlet red leading 72% + bright golden-yellow rudder trailing wedge all the way to y=1022!
          c.fillStyle = '#da2128';
          c.fillRect(96, 756, 832, 268);
          c.fillStyle = '#ffd100';
          // Starboard tailfin (bottom-LEFT: trailing rudder is on LEFT x=100..232)
          c.beginPath();
          c.moveTo(100, 758);
          c.lineTo(156, 758);
          c.lineTo(232, 1022);
          c.lineTo(160, 1022);
          c.closePath();
          c.fill();
          // Port tailfin (bottom-RIGHT: trailing rudder is on RIGHT x=792..924)
          c.beginPath();
          c.moveTo(924, 758);
          c.lineTo(868, 758);
          c.lineTo(792, 1022);
          c.lineTo(864, 1022);
          c.closePath();
          c.fill();
        },
        (c) => {
          // Vietnamese flag below cockpit window on clean white forward nose
          for (const [fx, fy] of [
            [74, 146],
            [934, 315],
          ]) {
            c.fillStyle = '#da2128';
            c.fillRect(fx, fy, 16, 11);
            drawStar5(c, fx + 8, fy + 5.5, 3.8, 1.5, 0, '#ffd100');
          }

          // Large crisp white 'VietjetAir.com' ABOVE aft cabin windows + slogan below windows!
          const drawVjWordmark = (x, y, size) => {
            c.save();
            c.font = `italic 900 ${size}px "Arial Black", Arial, sans-serif`;
            c.lineWidth = 2.6;
            c.strokeStyle = '#b11116';
            c.fillStyle = '#ffffff';
            c.strokeText('VietjetAir.com', x, y);
            c.fillText('VietjetAir.com', x, y);
            c.restore();
          };
          drawVjWordmark(492, 114, 24);
          drawVjWordmark(326, 283, 24);

          // Slogan 'Bay là Thích ngay!' below aft windows & registration above rear windows
          c.font = 'italic 700 11px Arial, sans-serif';
          c.fillStyle = '#fff3b0';
          c.fillText('Bay là Thích ngay!', 628, 154);
          c.fillText('Bay là Thích ngay!', 278, 323);

          c.font = '700 10px Arial, sans-serif';
          c.fillStyle = '#ffffff';
          c.fillText('VN-A669', 725, 112);
          c.fillText('VN-A669', 252, 281);

          // Golden-yellow 5-pointed star on both red engine cowlings (photo-vietjet.jpg!)
          drawStar5(c, 96, 454, 22, 8.8, 0, '#ffd100');
          drawStar5(c, 928, 454, 22, 8.8, 0, '#ffd100');

          // Diagonal white 'VietjetAir.com' centered inside red leading portion of both tailfins!
          // Starboard tailfin (bottom-LEFT): parallel to +45.5 deg leading edge, generously inset inside red
          c.save();
          c.translate(238, 902);
          c.rotate(0.80);
          c.font = 'italic 900 22px "Arial Black", Arial, sans-serif';
          c.fillStyle = '#ffffff';
          c.textAlign = 'center';
          c.fillText('VietjetAir.com', 0, 0);
          c.restore();

          // Port tailfin (bottom-RIGHT): parallel to -45.5 deg leading edge, generously inset inside red
          c.save();
          c.translate(786, 902);
          c.rotate(-0.80);
          c.font = 'italic 900 22px "Arial Black", Arial, sans-serif';
          c.fillStyle = '#ffffff';
          c.textAlign = 'center';
          c.fillText('VietjetAir.com', 0, 0);
          c.restore();
        },
      );

      // =========================================================================
      // LIVERY 4: A320 Cebu Pacific (CEB / 5J — RP-C4105)
      // Modern 2016-present livery matched 1:1 to photo-ceb.jpg!
      // White upper fuselage, bold cerulean 'cebu pacific' titles above forward windows,
      // warm sun-yellow lower belly + cyan/teal/blue ocean-wave arcs aft + yellow/white wave tail!
      // =========================================================================
      const ceb = renderA320(
        (c) => {
          // Warm sun-yellow belly fairing
          paintBelly(c, '#fdb913');

          const drawCebSide = (noseX, topY, botY, dir) => {
            const X = (u) => noseX + dir * u * 1024;
            const H = botY - topY;
            const Y = (v) => topY + v * H;

            // 1. Warm sun-yellow lower belly running from under nose to aft tailcone
            c.fillStyle = '#fdb913';
            c.beginPath();
            c.moveTo(X(0.03), Y(0.66));
            c.bezierCurveTo(X(0.22), Y(0.74), X(0.56), Y(0.74), X(0.74), Y(0.60));
            c.bezierCurveTo(X(0.84), Y(0.50), X(0.92), Y(0.24), X(1.0), Y(0.10));
            c.lineTo(X(1.0), Y(1.0));
            c.lineTo(X(0.03), Y(1.0));
            c.closePath();
            c.fill();

            // 2. Three curved ocean-wave arcs (Sky Cyan, Deep Teal, Ocean Blue) curling over aft fuselage!
            c.fillStyle = '#00a6e2';
            c.beginPath();
            c.moveTo(X(0.60), Y(1.0));
            c.bezierCurveTo(X(0.64), Y(0.46), X(0.73), Y(0.24), X(0.81), Y(0.36));
            c.bezierCurveTo(X(0.75), Y(0.38), X(0.69), Y(0.58), X(0.67), Y(1.0));
            c.closePath();
            c.fill();

            c.fillStyle = '#007582';
            c.beginPath();
            c.moveTo(X(0.665), Y(1.0));
            c.bezierCurveTo(X(0.70), Y(0.54), X(0.77), Y(0.36), X(0.84), Y(0.46));
            c.bezierCurveTo(X(0.79), Y(0.48), X(0.74), Y(0.66), X(0.725), Y(1.0));
            c.closePath();
            c.fill();

            c.fillStyle = '#005596';
            c.beginPath();
            c.moveTo(X(0.73), Y(1.0));
            c.bezierCurveTo(X(0.78), Y(0.72), X(0.86), Y(0.62), X(0.96), Y(0.68));
            c.lineTo(X(0.96), Y(0.86));
            c.bezierCurveTo(X(0.87), Y(0.80), X(0.81), Y(0.86), X(0.78), Y(1.0));
            c.closePath();
            c.fill();
          };

          drawCebSide(0, 66, 218, 1);
          drawCebSide(1024, 238, 390, -1);

          // Tailfins: Layered diagonal sun-yellow, amber-gold, and crisp white upper-trailing wave all the way to y=1022!
          c.fillStyle = '#fdb913';
          c.fillRect(96, 756, 832, 268);

          // Amber-gold mid wave
          c.fillStyle = '#f39200';
          c.beginPath();
          c.moveTo(145, 758);
          c.bezierCurveTo(192, 858, 272, 950, 428, 1022);
          c.lineTo(265, 1022);
          c.bezierCurveTo(182, 938, 132, 852, 112, 758);
          c.closePath();
          c.fill();

          c.beginPath();
          c.moveTo(879, 758);
          c.bezierCurveTo(832, 858, 752, 950, 596, 1022);
          c.lineTo(759, 1022);
          c.bezierCurveTo(842, 938, 892, 852, 912, 758);
          c.closePath();
          c.fill();

          // Crisp white upper-trailing wave crest
          c.fillStyle = '#ffffff';
          c.beginPath();
          c.moveTo(100, 758);
          c.lineTo(156, 758);
          c.bezierCurveTo(180, 835, 232, 898, 312, 936);
          c.bezierCurveTo(222, 915, 150, 855, 100, 790);
          c.closePath();
          c.fill();

          c.beginPath();
          c.moveTo(924, 758);
          c.lineTo(868, 758);
          c.bezierCurveTo(844, 835, 792, 898, 712, 936);
          c.bezierCurveTo(802, 915, 874, 855, 924, 790);
          c.closePath();
          c.fill();
        },
        (c) => {
          // Bold rounded cerulean-blue 'cebu pacific' forward billboard titles (photo-ceb.jpg!)
          c.font = '900 32px "Arial Rounded MT Bold", "Helvetica Neue", Arial, sans-serif';
          c.fillStyle = '#0093d0';
          c.textAlign = 'left';
          c.fillText('cebu pacific', 174, 118);
          c.fillText('cebu pacific', 626, 287);

          // Philippine flag below cockpit window
          for (const [fx, fy] of [
            [74, 144],
            [934, 313],
          ]) {
            c.fillStyle = '#0038a8';
            c.fillRect(fx, fy, 15, 5);
            c.fillStyle = '#ce1126';
            c.fillRect(fx, fy + 5, 15, 5);
            c.fillStyle = '#ffffff';
            c.beginPath();
            c.moveTo(fx, fy);
            c.lineTo(fx + 6.5, fy + 5);
            c.lineTo(fx, fy + 10);
            c.closePath();
            c.fill();
          }

          c.font = '700 10px Arial, sans-serif';
          c.fillStyle = '#1c2632';
          c.fillText('RP-C4105', 832, 122);
          c.fillText('RP-C4105', 140, 291);
        },
      );

      // =========================================================================
      // LIVERY 5: B737-800 Solaseed Air (SNJ / 6J — JA812X)
      // Matched 1:1 to FlightGear fgdata SolaseedAir/738-tex.png & photo-solaseed.jpg!
      // Giant metallic cool-grey 'Solaseed Air' billboard titles across forward-mid fuselage,
      // pistachio-lime green (#bfd600) tailfin + dorsal fillet + engine cowlings + winglets,
      // and exact white + leaf-green smiling sprout seed emblem!
      // =========================================================================
      const snj = renderB738(
        (c) => {
          const lime = '#c0d600';

          // Dorsal fillet aft tip on both fuselage strips + dorsal spine aft end
          // Upper strip (Starboard): tail is on LEFT (x=65..520)
          c.fillStyle = lime;
          c.beginPath();
          c.moveTo(60, 10);
          c.lineTo(435, 10);
          c.bezierCurveTo(320, 14, 210, 32, 120, 62);
          c.lineTo(60, 62);
          c.closePath();
          c.fill();

          // Lower strip (Port): tail is on RIGHT (x=1610..1985)
          c.beginPath();
          c.moveTo(1988, 228);
          c.lineTo(1613, 228);
          c.bezierCurveTo(1728, 232, 1838, 250, 1928, 280);
          c.lineTo(1988, 280);
          c.closePath();
          c.fill();

          // Engine nacelles in Solaseed pistachio-lime green (x=296..1534, y=680..1272)
          c.fillStyle = lime;
          c.fillRect(296, 680, 1238, 592);

          // Both tailfins AND all 4 winglet faces in Solaseed pistachio-lime green!
          c.fillStyle = lime;
          c.fillRect(18, 1604, 672, 438);
          c.fillRect(1358, 1604, 672, 438);
        },
        (c) => {
          // GIANT metallic cool-grey 'Solaseed Air' billboard titles across forward-mid fuselage
          // (exact scale & window-belt height from fg-solaseed.png & photo-solaseed.jpg; 3D windows at y=93/311!)
          c.save();
          c.font = 'italic 800 108px "Trebuchet MS", "Helvetica Neue", Arial, sans-serif';
          c.fillStyle = '#828990';
          c.textAlign = 'left';
          c.fillText('Solaseed Air', 1055, 116);
          c.fillText('Solaseed Air', 295, 334);
          c.restore();

          // Registration 'JA812X' + Japanese flag aft
          c.font = '700 22px Arial, sans-serif';
          c.fillStyle = '#252a30';
          c.fillText('JA812X', 285, 84);
          c.fillText('JA812X', 1675, 302);

          // Authentic Solaseed smiling sprout/seed emblem on BOTH tailfins (traced 1:1 from fg-solaseed.png!)
          // Left island (Port tailfin: rudder left x=24..116, leading edge right x=168..404)
          const drawSeedEmblem = (cx, cy, mirror) => {
            c.save();
            c.translate(cx, cy);
            c.scale(mirror, 1);
            // Upper-right large white seed dot
            c.fillStyle = '#ffffff';
            c.beginPath();
            c.arc(38, -68, 28, 0, Math.PI * 2);
            c.fill();
            // Mid-left leaf-green seed dot
            c.fillStyle = '#439539';
            c.beginPath();
            c.arc(-44, -18, 20, 0, Math.PI * 2);
            c.fill();
            // Smiling dual-tone crescent loop (green left tip + white sweeping right up-curve)
            c.lineCap = 'round';
            c.lineWidth = 34;
            c.strokeStyle = '#ffffff';
            c.beginPath();
            c.arc(2, 16, 62, -0.15, Math.PI * 0.78);
            c.stroke();
            c.strokeStyle = '#439539';
            c.beginPath();
            c.arc(2, 16, 62, Math.PI * 0.62, Math.PI * 0.92);
            c.stroke();
            c.restore();
          };
          drawSeedEmblem(195, 1825, 1);
          drawSeedEmblem(1853, 1825, -1);
        },
      );

      // =========================================================================
      // LIVERY 6: B737-800 Jeju Air (JJA / 7C — HL8337)
      // Matched 1:1 to photo-jeju.jpg!
      // Bright tangerine-orange lower belly (with white 'JEJUair' belly keel),
      // huge bold orange 'JEJUair' billboard titles on forward white fuselage,
      // Korean '제주항공' + 'HL8337' aft, orange engines with white 'www.jejuair.net' band,
      // orange winglets with white 'JEJUair', and orange tailfin with coral/apricot/sky-blue
      // Jeju island wave ribbons + horizontal bold white 'JEJUair' at base!
      // =========================================================================
      const jja = renderB738(
        (c) => {
          const orange = '#f15a22';

          // 1. Orange lower belly on both fuselage strips + orange belly keel strip (y=574..664)!
          c.fillStyle = orange;
          // Starboard upper strip (y=8..220, nose right x=1988 -> tail left x=65; lower belly is y=162..220)
          c.beginPath();
          c.moveTo(1955, 152);
          c.bezierCurveTo(1820, 174, 1520, 178, 520, 176);
          c.bezierCurveTo(360, 176, 250, 195, 195, 220);
          c.lineTo(1965, 220);
          c.closePath();
          c.fill();

          // Port lower strip (y=228..440, nose left x=60 -> tail right x=1980; lower belly is y=380..440)
          c.beginPath();
          c.moveTo(93, 370);
          c.bezierCurveTo(228, 392, 528, 396, 1528, 394);
          c.bezierCurveTo(1688, 394, 1798, 413, 1853, 440);
          c.lineTo(83, 440);
          c.closePath();
          c.fill();

          // Belly centerline keel strip (y=574..664) in bright orange!
          c.fillRect(280, 574, 1460, 90);

          // Dorsal fin fillet aft tip in orange
          c.beginPath();
          c.moveTo(60, 10);
          c.lineTo(395, 10);
          c.bezierCurveTo(295, 16, 195, 34, 120, 62);
          c.lineTo(60, 62);
          c.closePath();
          c.fill();

          c.beginPath();
          c.moveTo(1988, 228);
          c.lineTo(1653, 228);
          c.bezierCurveTo(1753, 234, 1853, 252, 1928, 280);
          c.lineTo(1988, 280);
          c.closePath();
          c.fill();

          // 2. Jeju Air two-tone engine nacelles (photo-jeju.jpg + kal.png exact outer cowling quadrants!):
          //    - Left Engine OUTER cowling: x=296..920, y=680..975 (intake left -> exhaust right; top y=680 -> bottom y=975)
          //    - Right Engine OUTER cowling: x=970..1534, y=975..1272 (exhaust left -> intake right; top y=975 -> bottom y=1272)
          c.fillStyle = orange;
          c.fillRect(296, 680, 1238, 592);
          c.fillStyle = '#ffffff';
          c.fillRect(296, 680, 624, 142);
          c.fillRect(970, 976, 564, 142);

          // 3. Both tailfins AND all 4 winglet faces in Jeju Air Tangerine Orange!
          c.fillStyle = orange;
          c.fillRect(18, 1604, 672, 438);
          c.fillRect(1358, 1604, 672, 438);

          // Flowing Jeju Island organic wave ribbons across upper/mid tailfins (coral, apricot, sky-blue!)
          const drawJejuTailWaves = (x0, x1, dir) => {
            c.save();
            c.beginPath();
            c.rect(Math.min(x0, x1), 1604, Math.abs(x1 - x0), 340);
            c.clip();
            const bands = [
              { y: 1655, color: '#7ea8d8', w: 22 },
              { y: 1705, color: '#d93b18', w: 28 },
              { y: 1758, color: '#f9a259', w: 26 },
              { y: 1812, color: '#7ea8d8', w: 20 },
              { y: 1860, color: '#d93b18', w: 28 },
            ];
            for (const b of bands) {
              c.strokeStyle = b.color;
              c.lineWidth = b.w;
              c.beginPath();
              c.moveTo(x0, b.y);
              c.bezierCurveTo(
                x0 + dir * 95,
                b.y - 34,
                x0 + dir * 185,
                b.y + 34,
                x0 + dir * 310,
                b.y - 18,
              );
              c.stroke();
            }
            c.restore();
          };
          // Restrict wave ribbons strictly to the main fin (not the winglets at x=294..670 / 1378..1764)
          drawJejuTailWaves(20, 290, 1);
          drawJejuTailWaves(2028, 1768, -1);
        },
        (c) => {
          // Huge bold rounded orange 'JEJUair' billboard titles on forward fuselage (photo-jeju.jpg!)
          const drawJejuTitle = (x, y, size, mainColor, dotColor) => {
            c.save();
            c.font = `900 ${size}px "Arial Rounded MT Bold", "Arial Black", Arial, sans-serif`;
            c.fillStyle = mainColor;
            c.textAlign = 'left';
            c.fillText('JEJU', x, y);
            const w1 = c.measureText('JEJU').width;
            c.font = `700 ${Math.round(size * 0.88)}px "Arial Rounded MT Bold", Arial, sans-serif`;
            c.fillText('air', x + w1 + 2, y);
            // Signature navy-blue flag accent dot above 'i'
            const wA = c.measureText('a').width;
            c.fillStyle = dotColor;
            c.beginPath();
            c.arc(x + w1 + wA + size * 0.16, y - size * 0.68, size * 0.09, 0, Math.PI * 2);
            c.fill();
            c.restore();
          };

          // Starboard forward fuselage (upper strip, nose on right x=1988, windows at y=93):
          drawJejuTitle(1220, 115, 90, '#f15a22', '#1d3b8b');
          // Port forward fuselage (lower strip, nose on left x=60, windows at y=311):
          drawJejuTitle(295, 333, 90, '#f15a22', '#1d3b8b');

          // Giant white 'JEJUair' on the bright-orange belly keel strip (y=574..664), as seen in photo-jeju.jpg!
          drawJejuTitle(845, 646, 72, '#ffffff', '#ffffff');

          // Aft upper fuselage Hangul '제주항공' + 'HL8337' ABOVE windows (windows at y=93 / y=311!)
          c.font = '700 24px "Apple SD Gothic Neo", "Malgun Gothic", sans-serif';
          c.fillStyle = '#333840';
          c.fillText('제주항공', 460, 74);
          c.fillText('제주항공', 1465, 292);

          c.font = '700 20px Arial, sans-serif';
          c.fillText('HL8337', 310, 74);
          c.fillText('HL8337', 1630, 292);

          // Engine white upper-cowling 'www.jejuair.net' on BOTH outer cowlings!
          c.font = '700 24px Arial, sans-serif';
          c.fillStyle = '#f15a22';
          c.textAlign = 'center';
          c.fillText('www.jejuair.net', 555, 768);
          c.fillText('www.jejuair.net', 1295, 1064);

          // Bold horizontal white 'JEJUair' across lower portion of BOTH tailfins (photo-jeju.jpg!)
          drawJejuTitle(58, 1958, 52, '#ffffff', '#ffffff');
          drawJejuTitle(1765, 1958, 52, '#ffffff', '#ffffff');

          // Crisp white 'JEJUair' on outer winglets!
          drawJejuTitle(332, 1812, 20, '#ffffff', '#ffffff');
          drawJejuTitle(1612, 1812, 20, '#ffffff', '#ffffff');
        },
      );

      // =========================================================================
      // LIVERY 7: B737-800 T'way Air (TWB / TW — HL8000)
      // Real corporate Euro-white + giant bold rounded crimson 't'way' (with bright
      // tomato-green apostrophe leaf!), crimson-red tailfin (NO fake green bottom band!)
      // with white swooping base curve & giant white 't' + green apostrophe,
      // crimson-red winglets, and 't'way' engine cowling titles!
      // =========================================================================
      const twb = renderB738(
        (c) => {
          const red = '#d2232a';

          // Crimson-red tailfins AND crimson-red winglets!
          c.fillStyle = red;
          c.fillRect(18, 1604, 672, 438);
          c.fillRect(1358, 1604, 672, 438);

          // Clean white sweeping curve along very bottom dorsal root of tailfin
          c.fillStyle = '#ffffff';
          c.beginPath();
          c.moveTo(110, 2040);
          c.quadraticCurveTo(320, 1978, 690, 1995);
          c.lineTo(690, 2044);
          c.closePath();
          c.fill();

          c.beginPath();
          c.moveTo(1938, 2040);
          c.quadraticCurveTo(1728, 1978, 1358, 1995);
          c.lineTo(1358, 2044);
          c.closePath();
          c.fill();
        },
        (c) => {
          const drawTwayLogo = (x, y, size, tColor, leafColor, leafOutline) => {
            c.save();
            c.font = `900 ${size}px "Arial Rounded MT Bold", "Arial Black", Arial, sans-serif`;
            c.fillStyle = tColor;
            c.textAlign = 'left';
            c.fillText('t', x, y);
            const wt = c.measureText('t').width;
            c.fillText('way', x + wt + size * 0.24, y);
            // Iconic T'way green leaf/comma apostrophe
            const lx = x + wt + size * 0.12,
              ly = y - size * 0.56;
            c.save();
            c.translate(lx, ly);
            c.rotate(0.28);
            if (leafOutline) {
              c.fillStyle = '#ffffff';
              c.beginPath();
              c.ellipse(0, 0, size * 0.115, size * 0.185, 0, 0, Math.PI * 2);
              c.fill();
            }
            c.fillStyle = leafColor;
            c.beginPath();
            c.ellipse(0, 0, size * 0.085, size * 0.15, 0, 0, Math.PI * 2);
            c.fill();
            c.restore();
            c.restore();
          };

          // Giant forward-fuselage crimson 't'way' billboard logo across window belt (windows at y=93 / y=311!)
          drawTwayLogo(1275, 116, 94, '#d2232a', '#58b947', false);
          drawTwayLogo(315, 334, 94, '#d2232a', '#58b947', false);

          // Aft upper fuselage Hangul '티웨이항공' + 'HL8000' ABOVE windows
          c.font = '700 24px "Apple SD Gothic Neo", "Malgun Gothic", sans-serif';
          c.fillStyle = '#333840';
          c.fillText('티웨이항공', 450, 74);
          c.fillText('티웨이항공', 1455, 292);

          c.font = '700 20px Arial, sans-serif';
          c.fillText('HL8000', 300, 74);
          c.fillText('HL8000', 1630, 292);

          // 't'way' logo on BOTH outer white engine cowlings (Left y=680..975, Right y=975..1270)!
          drawTwayLogo(395, 855, 44, '#d2232a', '#58b947', false);
          drawTwayLogo(1295, 1145, 44, '#d2232a', '#58b947', false);

          // Giant bold white "t'" emblem with green leaf apostrophe on BOTH crimson tailfins!
          const drawTailTEmblem = (cx, cy) => {
            c.save();
            c.font = '900 215px "Arial Rounded MT Bold", "Arial Black", Arial, sans-serif';
            c.fillStyle = '#ffffff';
            c.textAlign = 'center';
            c.fillText('t', cx - 18, cy + 68);
            // Green leaf apostrophe with crisp white halo
            c.translate(cx + 46, cy - 52);
            c.rotate(0.28);
            c.fillStyle = '#ffffff';
            c.beginPath();
            c.ellipse(0, 0, 22, 35, 0, 0, Math.PI * 2);
            c.fill();
            c.fillStyle = '#58b947';
            c.beginPath();
            c.ellipse(0, 0, 16, 28, 0, 0, Math.PI * 2);
            c.fill();
            c.restore();
          };
          drawTailTEmblem(182, 1842);
          drawTailTEmblem(1866, 1842);

          // White "t'" on crimson outer winglets
          c.font = '900 44px "Arial Rounded MT Bold", Arial, sans-serif';
          c.fillStyle = '#ffffff';
          c.textAlign = 'center';
          c.fillText("t'", 378, 1790);
          c.fillText("t'", 1672, 1790);
        },
      );

      return { apj, sfj, vjc, ceb, snj, jja, twb };
    },
    {
      a320BlankB64: a320Blank.toString('base64'),
      a320EmbedB64: a320Embedded.toString('base64'),
      a320JstB64: a320Jst.toString('base64'),
      a320OverlayB64: a320Overlay.toString('base64'),
      b738BlankB64: b738Blank.toString('base64'),
      b738KalB64: b738Kal.toString('base64'),
    },
  );

  await mkdir(resolve(preview, 'liveries/a320'), { recursive: true });
  await mkdir(resolve(preview, 'liveries/b738'), { recursive: true });

  await Promise.all([
    writeFile(resolve(preview, 'liveries/a320/apj.png'), Buffer.from(outputs.apj, 'base64')),
    writeFile(resolve(preview, 'liveries/a320/sfj.png'), Buffer.from(outputs.sfj, 'base64')),
    writeFile(resolve(preview, 'liveries/a320/vjc.png'), Buffer.from(outputs.vjc, 'base64')),
    writeFile(resolve(preview, 'liveries/a320/ceb.png'), Buffer.from(outputs.ceb, 'base64')),
    writeFile(resolve(preview, 'liveries/b738/snj.png'), Buffer.from(outputs.snj, 'base64')),
    writeFile(resolve(preview, 'liveries/b738/jja.png'), Buffer.from(outputs.jja, 'base64')),
    writeFile(resolve(preview, 'liveries/b738/twb.png'), Buffer.from(outputs.twb, 'base64')),
  ]);
  console.log('Generated 7 photo-authentic LCC liveries successfully!');
} finally {
  await browser.close();
}
