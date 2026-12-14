import * as T from 'three';
import { distance, type XY } from './itami';

export function seeded(seed: number): () => number {
  return () => (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296;
}
export function texture(canvas: HTMLCanvasElement): T.CanvasTexture {
  const map = new T.CanvasTexture(canvas);
  map.colorSpace = T.SRGBColorSpace;
  map.anisotropy = 8;
  return map;
}
type Item = [number, number, number, number, number, number, number, string];
/** Bucket static fixtures by neighbourhood for frustum culling in long-lens views. */
export class Instances {
  private pools = new Map<string, Item[]>();
  constructor(private cell = 450) {}
  box(
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    c: string,
    angle = 0,
  ): void {
    const key = Math.floor(x / this.cell) + '.' + Math.floor(z / this.cell);
    if (!this.pools.has(key)) this.pools.set(key, []);
    this.pools.get(key)!.push([x, y, z, w, h, d, angle, c]);
  }
  segment(a: XY, b: XY, y: number, width: number, height: number, color: string, extra = 0): void {
    this.box(
      (a[0] + b[0]) / 2,
      y,
      (a[1] + b[1]) / 2,
      distance(a, b) + extra,
      height,
      width,
      color,
      Math.atan2(a[1] - b[1], b[0] - a[0]),
    );
  }
  place(
    group: T.Object3D,
    material: T.Material = new T.MeshStandardMaterial({ roughness: 0.76 }),
    cast = true,
    geometry: T.BufferGeometry = new T.BoxGeometry(),
  ): void {
    const transform = new T.Object3D(),
      color = new T.Color();
    for (const pool of this.pools.values()) {
      const mesh = new T.InstancedMesh(geometry, material, pool.length);
      mesh.castShadow = cast;
      mesh.receiveShadow = true;
      for (const [i, [x, y, z, w, h, d, r, c]] of pool.entries()) {
        transform.position.set(x, y, z);
        transform.scale.set(w, h, d);
        transform.rotation.y = r;
        transform.updateMatrix();
        mesh.setMatrixAt(i, transform.matrix);
        mesh.setColorAt(i, color.set(c));
      }
      group.add(mesh);
    }
    this.pools.clear();
  }
}

/** Horizontal polygons and joined ribbons in airport metres. Shared world UV prevents seams. */
export class Surface {
  private v: number[] = [];
  private uv: number[] = [];
  private ix: number[] = [];
  constructor(private repeat = 25) {}
  vertex([x, z]: XY, y: number): void {
    this.v.push(x, y, z);
    this.uv.push(x / this.repeat, z / this.repeat);
  }
  polygon(path: XY[], y: number): void {
    const start = this.v.length / 3;
    const contour = path.map(([x, z]) => new T.Vector2(x, -z));
    const tris = T.ShapeUtils.triangulateShape(contour, []);
    path.forEach((p) => this.vertex(p, y));
    for (const tri of tris) this.ix.push(...tri.map((i) => i + start));
  }
  rect(x: number, z: number, w: number, d: number, y: number): void {
    const i = this.v.length / 3;
    this.vertex([x - w / 2, z - d / 2], y);
    this.vertex([x - w / 2, z + d / 2], y);
    this.vertex([x + w / 2, z + d / 2], y);
    this.vertex([x + w / 2, z - d / 2], y);
    this.ix.push(i, i + 1, i + 2, i, i + 2, i + 3);
  }
  ribbon(points: XY[], width: number, y: number, offset = 0, pathUV = false, rise = 0): void {
    if (points.length < 2) return;
    const path = points.filter((p, i) => !i || distance(p, points[i - 1]!) > 0.002);
    if (path.length < 2) return;
    let station = 0;
    for (let i = 0; i < path.length; i++) {
      const p = path[i]!,
        a = path[Math.max(0, i - 1)]!,
        b = path[Math.min(i + 1, path.length - 1)]!;
      const dx = b[0] - a[0],
        dz = b[1] - a[1],
        d = Math.hypot(dx, dz) || 1;
      const k = this.v.length / 3;
      if (pathUV) station += distance(a, p) / this.repeat;
      for (const w of [offset - width / 2, offset + width / 2]) {
        this.vertex([p[0] - (w * dz) / d, p[1] + (w * dx) / d], y + (w > offset ? rise : 0));
        if (pathUV) {
          this.uv[this.uv.length - 2] = w < offset ? 0 : 1;
          this.uv[this.uv.length - 1] = station;
        }
      }
      if (i > 0) this.ix.push(k - 2, k - 1, k, k, k - 1, k + 1);
    }
  }
  place(scene: T.Object3D, mat: T.Material, shadow = true): T.Mesh | undefined {
    if (!this.ix.length) return;
    const geo = new T.BufferGeometry();
    geo.setAttribute('position', new T.Float32BufferAttribute(this.v, 3));
    geo.setAttribute('uv', new T.Float32BufferAttribute(this.uv, 2));
    geo.setIndex(this.ix);
    geo.computeVertexNormals();
    const mesh = new T.Mesh(geo, mat);
    mesh.receiveShadow = shadow;
    scene.add(mesh);
    return mesh;
  }
}
type XYZ = [number, number, number];
/** Batch signs into a shared atlas. u points right, v points up in the sign's own frame. */
export class Signage {
  private c = document.createElement('canvas');
  private g = this.c.getContext('2d')!;
  private col = 1;
  private row = 1;
  private atlas = new Map<string, [number, number, number]>();
  private vertices: number[] = [];
  private st: number[] = [];
  private triangles: number[] = [];
  constructor(private size = 2048) {
    this.c.width = this.c.height = size;
  }
  text(
    word: string,
    centre: XYZ,
    u: XYZ,
    v: XYZ,
    ink: string = '#fafaf3',
    background?: string,
    border = false,
  ): void {
    const key = [word, ink, background, border].join('|');
    if (!this.atlas.has(key)) {
      const g = this.g;
      g.font = 'bold 68px Arial, sans-serif';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      const width = Math.min(this.size - 6, Math.ceil(g.measureText(word).width + 32));
      if (this.col + width >= this.size - 1) {
        this.col = 1;
        this.row += 104;
      }
      if (this.row > this.size - 103) return;
      const x = this.col,
        y = this.row;
      if (background) {
        g.fillStyle = background;
        g.fillRect(x, y, width, 96);
      }
      g.fillStyle = ink;
      if (border) {
        g.strokeStyle = ink;
        g.lineWidth = 3;
        g.strokeRect(x + 5, y + 5, width - 10, 86);
      }
      g.fillText(word, x + width / 2, y + 52, width - 14);
      this.atlas.set(key, [x, y, width]);
      this.col += width + 6;
    }
    const [x, y, l] = this.atlas.get(key)!;
    const k = this.vertices.length / 3;
    for (const [a, b] of [
      [-0.5, -0.5],
      [0.5, -0.5],
      [0.5, 0.5],
      [-0.5, 0.5],
    ] as XY[]) {
      for (let j = 0; j < 3; j++) this.vertices.push(centre[j]! + a * u[j]! + b * v[j]!);
      this.st.push((x + (a + 0.5) * l) / this.size, 1 - (y + (0.5 - b) * 96) / this.size);
    }
    this.triangles.push(k, k + 1, k + 2, k, k + 2, k + 3);
  }
  place(scene: T.Object3D): void {
    const geometry = new T.BufferGeometry();
    geometry.setAttribute('position', new T.Float32BufferAttribute(this.vertices, 3));
    geometry.setAttribute('uv', new T.Float32BufferAttribute(this.st, 2));
    geometry.setIndex(this.triangles);
    geometry.computeVertexNormals();
    const mat = new T.MeshStandardMaterial({
      map: texture(this.c),
      alphaTest: 0.42,
      side: T.DoubleSide,
      roughness: 0.72,
    });
    const m = new T.Mesh(geometry, mat);
    m.receiveShadow = true;
    scene.add(m);
  }
}
