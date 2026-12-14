import * as T from 'three';
import { rainfall } from './weather';
import { seeded } from './geometry';
import { pose, smooth, strips } from './itami';
import { airframe } from './loft';
import type { Plane, Tower } from './operations';

// A low, short plume as each main wheel spins up. Everything is sampled from
// simulation time so a cut to a different camera or a replay seek looks identical.
function vapour(): T.DataTexture {
  const rand = seeded(693),
    size = 128;
  const pixels = new Uint8Array(size * size * 4);
  const grid = Array.from({ length: 128 * 128 }, rand);
  function noise(x: number, y: number): number {
    const u = Math.floor(x),
      v = Math.floor(y);
    const val = (i: number, j: number): number => grid[(i % 128) + 128 * (j % 128)]!;
    const a = smooth(x - u),
      b = smooth(y - v);
    return (
      (val(u, v) * (1 - a) + val(u + 1, v) * a) * (1 - b) +
      (val(u, v + 1) * (1 - a) + val(u + 1, v + 1) * a) * b
    );
  }
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const edge = Math.hypot(x / 64 - 1, y / 64 - 1);
      let f = 0;
      for (let n = 1; n <= 32; n *= 2) f += (noise((x * n) / 29, (y * n) / 29) - 0.5) / n ** 0.74;
      const density =
        (1 - smooth(edge)) * (0.73 + 0.45 * f) * (1 - smooth((edge + f * 0.26 - 0.68) / 0.31));
      pixels.set(
        [255, 255, 255, Math.round(Math.min(1, Math.max(0, density)) * 255)],
        4 * (y * size + x),
      );
    }
  const map = new T.DataTexture(pixels, size, size);
  map.magFilter = T.LinearFilter;
  map.minFilter = T.LinearMipmapLinearFilter;
  map.generateMipmaps = true;
  map.needsUpdate = true;
  return map;
}

export function touchdown(scene: T.Scene, game: Tower): () => void {
  const random = seeded(4707);
  const map = vapour();
  const angle = ((game.day.wind[0] - 320) * Math.PI) / 180;
  const breeze = game.day.wind[1] * 0.514444;
  const plumes = strips.map((strip) => {
    const group = new T.Group();
    group.visible = false;
    const clouds = Array.from({ length: 22 }, (_, i) => {
      const m = new T.SpriteMaterial({
        map,
        depthWrite: false,
        transparent: true,
        color: game.day.hour >= 17 ? '#b5b9c4' : '#e7eaee',
        rotation: random() * Math.PI * 2,
      });
      const dot = new T.Sprite(m);
      group.add(dot);
      return {
        dot,
        m,
        side: i % 2 ? 1 : -1,
        delay: Math.floor(i / 2) * 0.026,
        spin: random() - 0.5,
        spread: random() - 0.5,
        size: random(),
        start: random() * 6.28,
      };
    });
    scene.add(group);
    const spray = game.day.rain ? tyreSpray(scene, map, angle, breeze) : undefined;
    function paint(p: Plane): void {
      const spec = airframe(p.type);
      const power = p.heavy ? 1.25 : p.type === 'DH8D' ? 0.65 : 1;
      const duration = 4.7 * power;
      for (const part of clouds) {
        const { dot, m, side, delay, spin, spread, size, start } = part;
        const t = game.time - p.start - delay;
        dot.visible = t >= 0 && t < duration;
        if (!dot.visible) continue;
        const a = pose(p, p.start + delay);
        const growth = 0.63 + power * (0.81 + size * 0.35) * Math.sqrt(t) * 3.14;
        const wake = (1 - Math.exp(-t * 1.6)) * (4.2 + size * 2.3);
        const drift = breeze * (t - 0.3 * (1 - Math.exp(-t / 0.3)));
        dot.position.set(
          a.x - spec.main / spec.unit + wake - Math.cos(angle) * drift,
          0.15 + 0.29 * growth + 0.42 * t + spin * 0.24,
          a.z +
            side * ((spec.track * 0.5) / spec.unit + 0.17 * t) +
            spread * (0.54 + t) -
            Math.sin(angle) * drift,
        );
        dot.scale.set(growth * (1.13 + size * 0.38), growth * 0.91, 1);
        m.opacity =
          (game.day.rain ? 0.11 : 0.44) *
          power *
          smooth(t / 0.126) *
          (1 - smooth(delay / 0.31)) *
          (1 - smooth(t / duration)) *
          Math.exp(-0.45 * t);
        m.rotation = start + spin * t * 0.59;
      }
    }
    return () => {
      if (spray) {
        const rolling = game.planes.find(
          (p) => p.strip === strip && (p.phase === 'land' || p.phase === 'depart'),
        );
        spray(rolling, game.time);
      }
      const plane = game.planes.find(
        (p) => p.strip === strip && p.phase === 'land' && game.time - p.start < 6.3,
      );
      group.visible = !!plane;
      if (plane) paint(plane);
    };
  });
  return () => plumes.forEach((update) => update());
}

// A fan of fine mist follows each main gear track until the speed comes
// down or the aircraft lifts off. Reconstruct the wake from past wheel
// positions, so seeking works without stepping a particle simulation.
function tyreSpray(scene: T.Scene, map: T.Texture, heading: number, breeze: number) {
  const trail = new T.Group();
  scene.add(trail);
  const rand = seeded(2752);
  const segments = Array.from({ length: 18 }, (_, i) => ({
    age: (i + 0.37) * 0.075,
    sides: [-1, 1].map((side) => {
      const part = new T.Sprite(
        new T.SpriteMaterial({
          map,
          color: '#e0e6ed',
          transparent: true,
          depthWrite: false,
          rotation: rand() * 2 * Math.PI,
        }),
      );
      trail.add(part);
      return { part, side, rad: 0.8 + rand() * 0.62, spin: rand() - 0.5 };
    }),
  }));
  return (p: Plane | undefined, t: number): void => {
    trail.visible = false;
    if (!p) return;
    const a = pose(p, t);
    if (a.speed < 13 || a.alt > 12) return;
    const spec = airframe(p.type);
    const amount = (0.36 + 0.64 * rainfall(t)) * (p.heavy ? 1.22 : p.type === 'DH8D' ? 0.85 : 1);
    trail.visible = true;
    for (const { age, sides } of segments) {
      const prev = t - age;
      const source = pose(p, Math.max(p.start, prev));
      const power = smooth((source.speed - 12) / 43);
      const visible = prev >= p.start && power > 0 && source.alt < 0.05;
      const radius = (0.48 + age * 3.1) * (0.62 + 0.42 * power);
      const wake =
        source.speed * 0.075 * (1 - Math.exp(-3 * age)) - breeze * age * 0.52 * Math.cos(heading);
      for (const { part, side, rad, spin } of sides) {
        part.visible = visible;
        if (!visible) continue;
        part.position.set(
          source.x - spec.main / spec.unit + wake,
          0.13 + radius * (0.24 + 0.15 * spin),
          source.z +
            side * ((spec.track * 0.5) / spec.unit + age * 2.92 * rad) -
            breeze * age * 0.52 * Math.sin(heading),
        );
        part.scale.set(radius * (5.78 + rad), radius * 1.58 * rad, 1);
        part.material.opacity = amount * power * 0.65 * (1 - smooth(age / 1.35));
        part.material.rotation = spin * 0.57;
      }
    }
  };
}
