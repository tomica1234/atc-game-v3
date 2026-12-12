import * as T from 'three';

// 3.5 metres to one world unit. Batch the repetitive airside details by material.
export const stands = [-250, -175, -100, -25, 50, 115, 190, 265, 340];
export function buildTerminal(scene: T.Scene, evening: boolean): void {
  const groups = new Map<string, T.Matrix4[]>();
  const concrete = '#a9afb0',
    metal = '#747f87',
    white = '#d9d9d2',
    black = '#212b31',
    glass = '#355467',
    amber = '#f9bd58';
  function part(
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    color: string,
    roll = 0,
  ): void {
    const matrices = groups.get(color) ?? [];
    matrices.push(
      new T.Matrix4()
        .makeRotationZ(roll)
        .scale(new T.Vector3(w, h, d))
        .setPosition(x, y, z),
    );
    groups.set(color, matrices);
  }
  const roofs = [-294, -220, -146, -72, 2, 76, 150, 224, 298, 372];
  for (const [j, x] of roofs.entries()) {
    const h = 6.8 + (j % 3) * 0.45;
    part(x, h / 2 - 1, 213, 73.9, h + 2, 25, concrete);
    part(x, h * 0.53, 200.1, 73.8, h * 0.83, 0.9, glass);
    for (let n = 0; n < 40; n++) {
      const dx = x - 36 + n * 1.85;
      const reflect = ['#687a85', '#455e71', '#657c8b', '#536c80'][(n * 71 + j * 37) % 4]!;
      part(dx + 0.91, h * 0.55, 199.61, 1.77, h * 0.69, 0.09, reflect);
      if (n % 5 !== 2)
        part(dx + 0.9, h * 0.69, 199.54, 1.38, 0.055, 0.045, evening ? amber : '#dce8ee');
      if (n % 6 === 0) part(dx, 0.89, 199.18, 1.92, 1.8, 0.51, glass);
    }
    part(x, h - 0.47, 199.2, 74, 0.19, 1.36, metal);
    for (let n = 0; n < 8; n++) part(x - 34 + n * 9, 2.2, 198.1, 0.078, 1.32, 0.14, metal, 0.75);

    part(x, h, 212, 74, 0.32, 28, white);
    for (let i = 0; i < 40; i++) {
      const dx = x - 36 + i * 1.85;
      part(dx, h * 0.5, 199.58, 0.08, h, 0.15, metal);
      part(dx, h + 0.2, 212, 0.06, 0.08, 28, concrete);
      if ((i * 71 + j * 11) % 13 < 3)
        part(dx + 0.8, h * 0.62, 199.61, 1.42, 0.42, 0.06, evening ? amber : '#8097a4');
    }
    for (let i = 1; i <= 5; i++) part(x, (i * h) / 6, 199.52, 74, 0.062, 0.18, black);
    part(x, 2.6, 199, 74, 0.18, 3, white);
    for (let i = 0; i < 10; i++) part(x - 35 + i * 7.4, 1.3, 198, 0.2, 2.6, 0.2, metal);
    for (let n = 0; n < 6; n++) {
      const dx = x - 30 + n * 11;
      part(dx, h + 0.52, 215, 5, 0.8, 3.7, metal);
      for (let m = 0; m < 6; m++) part(dx - 1.95 + m * 0.78, h + 0.94, 215, 0.56, 0.1, 3, black);
    }
  }
  for (const x of stands) {
    // Passenger bridge with glazed side, accordion joint, apron support and stairs.
    part(x + 3.3, 1.8, 195, 1.7, 1.12, 10.5, white);
    part(x + 3.3, 1.85, 195, 1.73, 0.47, 10, glass);
    part(x + 3.3, 0.78, 192, 0.46, 1.56, 0.5, black);
    part(x + 2.1, 1.8, 189.8, 3.4, 1.15, 1.63, metal);
    part(x + 2.34, 1.88, 188.975, 1.24, 0.47, 0.06, glass);
    part(x + 3.31, 2.49, 190.1, 1.47, 0.21, 1.41, white);
    part(x + 3.32, 1.04, 190.3, 0.36, 1.57, 0.37, metal);
    part(x + 3.33, 0.23, 190.3, 1.92, 0.42, 0.52, black);
    part(x + 4.21, 1.79, 189.95, 0.42, 1.22, 2.33, white);
    for (const sign of [-1, 1]) {
      part(x + 4.7 + sign * 0.425, 1.47, 192.3, 0.04, 0.04, 3.05, amber);
      for (let i = 0; i < 4; i++)
        part(
          x + 4.7 + sign * 0.425,
          0.85 + i * 0.19,
          191.3 + i * 0.6,
          0.048,
          1.25 - i * 0.26,
          0.048,
          metal,
        );
    }
    for (let i = 0; i < 12; i++) part(x + 2.6 + i * 0.14, 2.625, 190.08, 0.059, 0.06, 0.76, black);

    for (let j = 0; j < 12; j++) {
      part(x + 3.3, 1.8, 190.5 + j * 0.76, 1.8, 1.1, 0.04, metal);
      part(x + 4.7, 0.13 + j * 0.12, 191 + j * 0.22, 0.82, 0.15 + j * 0.24, 0.26, metal);
    }
    for (let j = 0; j < 7; j++) part(x + 1 + j * 0.12, 1.8, 189.8, 0.055, 1.22, 1.8, black);
    // Service lanes, striped exclusion zones and equipment.
    for (const offset of [-11, 11]) part(x + offset, 0.07, 183, 0.062, 0.025, 26, white);
    for (let j = 0; j < 14; j++) part(x + 8.8, 0.07, 193 - j * 0.48, 3, 0.015, 0.11, '#be5940');
    for (let j = 0; j < 3; j++) {
      const dx = x - 10 + j * 1.14;
      part(dx, 0.42, 191, 0.92, 0.64, 1.4, concrete);
      part(dx, 0.13, 191, 0.96, 0.16, 1.55, black);
    }
    for (const side of [-1, 1]) {
      const dx = x + side * 13.8;
      part(dx, 0.27, 184, 0.73, 0.22, 2.52, black);
      part(dx, 0.59, 184.41, 0.82, 0.74, 1.72, white);
      part(dx, 0.55, 183.19, 0.77, 0.52, 0.74, white);
      part(dx, 0.72, 183.14, 0.78, 0.28, 0.78, glass);
      part(dx, 0.88, 183.18, 0.8, 0.07, 0.86, white);
      part(dx, 0.48, 184.4, 0.84, 0.11, 1.76, '#385991');
      part(dx, 0.93, 183.22, 0.25, 0.085, 0.14, amber);
      part(dx, 0.55, 185.29, 0.055, 0.61, 0.03, metal);
      for (const end of [-1, 1]) {
        part(dx + end * 0.28, 0.33, 185.292, 0.11, 0.16, 0.04, '#c83c2a');
        part(dx + end * 0.28, 0.41, 182.8, 0.15, 0.085, 0.04, white);
      }
    }
    const pole = x - 19;
    part(pole, 5, 192, 0.17, 10, 0.17, metal);
    part(pole, 10, 192, 2.1, 0.8, 0.3, black);
    for (let i = 0; i < 6; i++)
      part(pole - 0.84 + i * 0.335, 10, 191.83, 0.28, 0.58, 0.05, evening ? amber : white);
  }
  for (let i = -330; i < 400; i += 3) part(i, 0.08, 168, 1.45, 0.02, 0.07, white);
  for (const z of [166, 170]) part(35, 0.08, z, 730, 0.02, 0.08, white);
  for (const [color, matrices] of groups) {
    const mat = new T.MeshStandardMaterial({
      color,
      roughness: color === glass ? 0.15 : 0.73,
      metalness: color === glass ? 0.62 : 0.13,
    });
    if (['#687a85', '#455e71', '#657c8b', '#536c80', glass].includes(color)) {
      mat.envMapIntensity = evening ? 1.8 : 3.3;
      mat.roughness = 0.19;
      mat.metalness = 0.47;
    }
    if (color === amber) {
      mat.emissive.set(color);
      mat.emissiveIntensity = 1.8;
    }
    const mesh = new T.InstancedMesh(new T.BoxGeometry(), mat, matrices.length);
    matrices.forEach((m, i) => mesh.setMatrixAt(i, m));
    mesh.castShadow = mesh.receiveShadow = true;
    scene.add(mesh);
  }
}
