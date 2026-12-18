import * as T from 'three';

/** Find an extremity of the painted airframe within the requested fuselage section. */
export function surfacePoint(
  model: T.Group,
  axis: 'x' | 'y' | 'z',
  direction: 1 | -1,
  inSection: (vertex: T.Vector3) => boolean,
): T.Vector3 {
  const extreme = new T.Vector3();
  extreme[axis] = -Infinity * direction;
  const vertex = new T.Vector3();
  model.updateMatrixWorld(true);
  model.traverse((mesh) => {
    if (!(mesh instanceof T.Mesh)) return;
    const geometry: unknown = mesh.geometry;
    if (!(geometry instanceof T.BufferGeometry)) return;
    const position: unknown = geometry.getAttribute('position');
    if (!(
      position instanceof T.BufferAttribute || position instanceof T.InterleavedBufferAttribute
    ))
      return;
    for (let i = 0; i < position.count; i++) {
      vertex.fromBufferAttribute(position, i).applyMatrix4(mesh.matrixWorld);
      if (vertex[axis] * direction > extreme[axis] * direction && inSection(vertex))
        extreme.copy(vertex);
    }
  });
  if (!Number.isFinite(extreme[axis])) throw new Error(`No contact point on ${model.name}`);
  return extreme;
}
