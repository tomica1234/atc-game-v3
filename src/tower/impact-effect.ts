import * as T from 'three';
import type { AirImpact } from './engine';
import { clamp } from './flightpath';
import { seeded } from './geometry';

function glowTexture(tints: readonly [string, string]): T.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 96;
  const ctx = canvas.getContext('2d')!;
  const gradient = ctx.createRadialGradient(48, 48, 0, 48, 48, 48);
  gradient.addColorStop(0, tints[0]);
  gradient.addColorStop(0.43, tints[1]);
  gradient.addColorStop(1, '#00000000');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 96, 96);
  const texture = new T.CanvasTexture(canvas);
  texture.colorSpace = T.SRGBColorSpace;
  return texture;
}

/** A brief fireball expands into drifting smoke at the impact coordinates. */
export function impactEffect(scene: T.Scene): (impact: AirImpact | undefined, age: number) => void {
  const group = new T.Group();
  group.visible = false;
  scene.add(group);
  const fire = glowTexture(['#fff2b9', '#ff7618b8']);
  const smoke = glowTexture(['#292d38d9', '#46464a97']);
  const random = seeded(487);
  const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const particles = Array.from({ length: reduceMotion ? 12 : 24 }, (_, i) => {
    const hot = i % 3 !== 0;
    const sprite = new T.Sprite(
      new T.SpriteMaterial({
        map: hot ? fire : smoke,
        blending: hot ? T.AdditiveBlending : T.NormalBlending,
        opacity: 0,
        transparent: true,
        depthWrite: false,
        toneMapped: false,
        rotation: random() * Math.PI * 2,
      }),
    );
    sprite.renderOrder = hot ? 2 : 1;
    group.add(sprite);
    const angle = random() * Math.PI * 2;
    return {
      sprite,
      hot,
      size: 12 + random() * 19,
      delay: hot ? random() * 0.24 : 0.3 + random() * 0.35,
      vx: Math.sin(angle) * (17 + 29 * random()),
      vz: Math.cos(angle) * (17 + 29 * random()),
      vy: (random() - 0.36) * 39,
    };
  });
  return (impact, age) => {
    group.visible = !!impact;
    if (!impact) return;
    group.position.set(impact.x, impact.y, impact.z);
    const time = reduceMotion ? 0.68 : age;
    for (const { sprite, hot, size, delay, vx, vy, vz } of particles) {
      const t = Math.max(0, time - delay);
      sprite.position.set(
        (vx * t) / (1 + t),
        (vy * t) / (1 + t) + t * (hot ? 1 : 12),
        (vz * t) / (1 + t),
      );
      sprite.scale.setScalar(size * (0.55 + t * (hot ? 1.2 : 0.85)));
      sprite.material.opacity = clamp(t * (hot ? 12 : 4)) * (hot ? 0.8 * Math.exp(-t * 2.5) : 0.82);
    }
  };
}
