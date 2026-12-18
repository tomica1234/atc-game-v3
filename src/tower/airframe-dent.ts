import * as T from 'three';

/** Keep the airframe's paint while pushing in the skin around the contact point. */
export function dent(
  model: T.Group,
  center: T.Vector3,
  radius: number,
  displacement: T.Vector3,
): { update: (amount: number) => void; dispose: () => void } {
  const targets: number[][] = [];
  const geometries: Pick<T.BufferGeometry, 'dispose'>[] = [];
  const vertex = new T.Vector3();
  const radiusSquared = radius ** 2;
  model.traverse((mesh) => {
    if (!(mesh instanceof T.Mesh) || mesh.morphTargetInfluences?.length) return;
    const geometry: unknown = mesh.geometry;
    if (!(geometry instanceof T.BufferGeometry)) return;
    const position: unknown = geometry.getAttribute('position');
    if (!(
      position instanceof T.BufferAttribute || position instanceof T.InterleavedBufferAttribute
    ))
      return;
    const localDelta = displacement
      .clone()
      .applyMatrix3(new T.Matrix3().setFromMatrix4(mesh.matrixWorld.clone().invert()));
    let deltas: Float32Array | undefined;
    for (let i = 0; i < position.count; i++) {
      vertex.fromBufferAttribute(position, i).applyMatrix4(mesh.matrixWorld);
      const weight = 1 - vertex.distanceToSquared(center) / radiusSquared;
      if (weight <= 0) continue;
      deltas ??= new Float32Array(position.count * 3);
      deltas[i * 3] = localDelta.x * weight ** 2;
      deltas[i * 3 + 1] = localDelta.y * weight ** 2;
      deltas[i * 3 + 2] = localDelta.z * weight ** 2;
    }
    if (!deltas) return;
    const damaged = geometry.clone();
    damaged.morphAttributes.position = [new T.BufferAttribute(deltas, 3)];
    damaged.morphTargetsRelative = true;
    geometries.push(damaged);
    mesh.geometry = damaged;
    mesh.updateMorphTargets();
    if (mesh.morphTargetInfluences) targets.push(mesh.morphTargetInfluences);
  });
  return {
    update(amount) {
      for (const weights of targets) weights[0] = amount;
    },
    dispose() {
      for (const geometry of geometries) geometry.dispose();
    },
  };
}
