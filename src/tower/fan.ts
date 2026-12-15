import * as T from 'three';
import type { EngineDefinition } from '../content/aircraft/model-profile';
type FanId = EngineDefinition['fan'];

// Everything in this group is in nacelle coordinates. The spinner, the annular
// blur disc and the individual blades use the same axis and swept diameter.
const models = new Map<FanId, T.Group>();
export function fan(type: FanId): T.Group {
  const cached = models.get(type);
  if (cached) return cached.clone();
  const wide = type === 'B788',
    compact = type === 'B738';
  const count = wide ? 18 : compact || type === 'A388' ? 24 : 28;
  const radius = compact ? 1.159 : 1.259;
  const hub = wide ? 0.324 : 0.36;
  const group = new T.Group();
  group.name = 'fan';
  group.position.set(0, compact ? 0.064 : 0, -3.462);
  const positions: number[] = [],
    colors: number[] = [],
    indices: number[] = [];
  const chord = [0, 0.032, 0.12, 0.51, 0.96, 1];
  for (let k = 0; k < count; k++) {
    for (let i = 0; i <= 14; i++) {
      const t = i / 14,
        r = hub * 0.88 + (radius - hub * 0.88) * t;
      for (const [j, f] of chord.entries()) {
        const swept = (wide ? 0.4 : 0.21) * t * t - 0.17 * t;
        const twist = ((f - 0.5) * (0.96 + 0.21 * (1 - t)) * 2 * Math.PI) / count;
        const a = (2 * Math.PI * k) / count + swept + twist;
        const z = (f - 0.42) * (0.22 + 0.14 * t) - 0.09 * Math.sin(f * Math.PI) + 0.07 * t * t;
        const idx = positions.length / 3,
          m = chord.length;
        positions.push(r * Math.sin(a), r * Math.cos(a), z);
        const edge = f < 0.05;
        const shade = edge ? 0.53 : (0.027 + 0.1 * t) * (1.15 - 0.84 * f);
        colors.push(shade, shade * 1.09, shade * 1.18);
        if (i && j) indices.push(idx - m - 1, idx - 1, idx - m, idx - m, idx - 1, idx);
      }
    }
  }
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(positions, 3));
  g.setAttribute('color', new T.Float32BufferAttribute(colors, 3));
  g.setIndex(indices);
  g.computeVertexNormals();
  const blades = new T.Mesh(
    g,
    new T.MeshStandardMaterial({
      vertexColors: true,
      side: T.DoubleSide,
      roughness: 0.43,
      metalness: 0.56,
    }),
  );
  blades.name = 'blades';
  group.add(blades);
  const disc = new T.RingGeometry(hub * 0.93, radius, 56, 26);
  const pos = disc.getAttribute('position'),
    tint: number[] = [];
  for (let i = 0; i < pos.count; i++) {
    const r = Math.hypot(pos.getX(i), pos.getY(i));
    const t = (r - hub) / (radius - hub);
    const shade =
      (0.043 + 0.039 * Math.sin(Math.PI * t) + 0.011 * Math.sin(46 * r)) * (0.51 + 0.42 * t);
    tint.push(shade, shade * 1.1, shade * 1.26);
  }
  disc.setAttribute('color', new T.Float32BufferAttribute(tint, 3));
  disc.rotateY(Math.PI);
  const blur = new T.Mesh(
    disc,
    new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.62, metalness: 0.18 }),
  );
  blur.name = 'rotating';
  blur.visible = false;
  group.add(blur);
  const cone = new T.Mesh(
    new T.ConeGeometry(hub, 0.54, 32),
    new T.MeshStandardMaterial({ color: '#202630', metalness: 0.32, roughness: 0.5 }),
  );
  cone.rotation.x = -Math.PI / 2;
  cone.position.z = -0.252;
  group.add(cone);
  const line = Array.from({ length: 40 }, (_, i) => {
    const t = i / 39,
      a = 6.8 * t,
      r = hub * (0.083 + 0.77 * t);
    return new T.Vector3(
      Math.sin(a) * (r + 0.003),
      Math.cos(a) * (r + 0.003),
      -0.522 + (0.54 * r) / hub,
    );
  });
  const spiral = new T.Mesh(
    new T.TubeGeometry(new T.CatmullRomCurve3(line), 46, 0.018, 5),
    new T.MeshStandardMaterial({ color: '#e7e5d9', roughness: 0.45 }),
  );
  spiral.name = 'spiral';
  group.add(spiral);
  models.set(type, group);
  return group.clone();
}
