import * as T from 'three';
import { stands } from './terminal';

// Soft contact darkening for objects below the resolution of the sun's shadow map.
export function groundShade(): T.Mesh<T.PlaneGeometry, T.MeshBasicMaterial> {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d')!;
  const fade = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  fade.addColorStop(0, '#fff');
  fade.addColorStop(0.45, '#ffffff88');
  fade.addColorStop(1, '#ffffff00');
  g.fillStyle = fade;
  g.fillRect(0, 0, 128, 128);
  const m = new T.Mesh(
    new T.PlaneGeometry(1, 1),
    new T.MeshBasicMaterial({
      map: new T.CanvasTexture(c),
      color: '#161c29',
      transparent: true,
      depthWrite: false,
      opacity: 0.45,
    }),
  );
  m.rotation.x = -Math.PI / 2;
  return m;
}

export function apronDetails(scene: T.Scene): void {
  const tiles = document.createElement('canvas');
  tiles.width = tiles.height = 1024;
  const ctx = tiles.getContext('2d')!;
  let seed = 13;
  const rand = (): number => (seed = (seed * 48271) % 2147483647) / 2147483647;
  for (let i = 0; i < 1200; i++) {
    const x = 512 + (rand() - 0.5) * 380,
      y = 70 + rand() * 680;
    ctx.fillStyle = 'rgba(25,27,33,' + (0.01 + rand() * 0.04) + ')';
    ctx.fillRect(x, y, rand() * 5, rand() * 75);
  }
  for (const x of [427, 597, 512]) {
    for (let i = 0; i < 54; i++) {
      ctx.beginPath();
      ctx.moveTo(x + rand() * 32 - 16, 530 + rand() * 64);
      ctx.quadraticCurveTo(x + rand() * 40 - 20, 805, x + rand() * 80 - 40, 1010);
      ctx.lineWidth = 1 + rand() * 2.7;
      ctx.strokeStyle = '#271e1710';
      ctx.stroke();
    }
  }
  for (let i = 0; i < 90; i++) {
    const x = 512 + (rand() - 0.5) * 500,
      y = 500 + (rand() - 0.5) * 312;
    const spot = ctx.createRadialGradient(x, y, 0, x, y, 5 + rand() * 24);
    spot.addColorStop(0, '#342c2473');
    spot.addColorStop(1, '#44352a00');
    ctx.fillStyle = spot;
    ctx.fillRect(x - 40, y - 40, 80, 80);
  }
  const grime = new T.Mesh(
    new T.PlaneGeometry(22, 24),
    new T.MeshBasicMaterial({
      map: new T.CanvasTexture(tiles),
      transparent: true,
      depthWrite: false,
    }),
  );
  grime.rotation.x = -Math.PI / 2;
  const shade = groundShade();
  const occlusion = new T.InstancedMesh(shade.geometry, shade.material, stands.length * 6);
  let count = 0;
  function shadow(x: number, z: number, width: number, length: number): void {
    occlusion.setMatrixAt(
      count++,
      new T.Matrix4()
        .makeRotationX(-Math.PI / 2)
        .scale(new T.Vector3(width, length, 1))
        .setPosition(x, 0.085, z),
    );
  }
  const tires = new T.InstancedMesh(
    new T.CylinderGeometry(0.155, 0.155, 0.124, 16).rotateZ(Math.PI / 2),
    new T.MeshStandardMaterial({ color: '#191d22' }),
    stands.length * 8,
  );
  let wheel = 0;
  for (const x of stands) {
    const patch = grime.clone();
    patch.position.set(x, 0.014, 185);
    scene.add(patch);
    shadow(x + 3.3, 194, 5, 11);
    shadow(x - 9, 191, 5, 3);
    shadow(x, 199, 94, 5);
    shadow(x + 4.7, 192, 1.6, 3);
    for (const side of [-1, 1]) {
      const dx = x + side * 13.8;
      shadow(dx, 184, 1.94, 4.3);
      for (const axle of [-1, 1])
        for (const end of [-1, 1]) {
          tires.setMatrixAt(
            wheel++,
            new T.Matrix4().makeTranslation(dx + axle * 0.349, 0.131, 184 + end * 0.84),
          );
        }
    }
  }
  scene.add(occlusion, tires);
}
