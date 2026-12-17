import * as T from 'three';

export function contactFragments(
  scene: T.Scene,
): (age: number, origin: T.Vector3, ground: boolean) => void {
  const material = new T.MeshStandardMaterial({
    color: '#a3a8aa',
    roughness: 0.6,
    metalness: 0.42,
  });
  const hot = new T.MeshBasicMaterial({ color: '#ffbb67', toneMapped: false });
  const shape = new T.BoxGeometry(1, 1, 1);
  const pieces = Array.from({ length: 20 }, (_, i) => {
    const spark = i < 13;
    const mesh = new T.Mesh(shape, spark ? hot : material);
    mesh.visible = false;
    scene.add(mesh);
    const angle = i * 2.39996;
    const spread = spark ? 22 + (i % 6) * 4 : 5 + (i % 4) * 2.8;
    return {
      mesh,
      spark,
      velocity: new T.Vector3(
        Math.cos(angle) * spread,
        1.2 + (i % 5) * 2.3,
        Math.sin(angle) * spread - 8,
      ),
    };
  });
  return (age, origin, ground) => {
    for (const [i, { mesh, spark, velocity }] of pieces.entries()) {
      const life = spark ? 0.23 + (i % 5) * 0.07 : 2.6;
      mesh.visible = age >= 0 && age < life && (!ground || i % 2 === 0);
      if (!mesh.visible) continue;
      mesh.position.copy(origin).addScaledVector(velocity, age * (ground ? 0.24 : 1));
      mesh.position.y -= age * age * (spark ? 2 : 5);
      if (ground && mesh.position.y < 0) mesh.position.y = 0.02;
      mesh.rotation.set(i + age * 12, age * 3, i * 0.4 + age * 8);
      if (spark) mesh.scale.set(0.11, 0.11, 0.9 * (1 - age / life));
      else mesh.scale.set(0.44 + (i % 3) * 0.28, 0.12, 0.85);
    }
  };
}
