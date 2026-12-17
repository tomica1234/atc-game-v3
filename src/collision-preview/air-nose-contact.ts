import * as T from 'three';
import { surfacePoint } from './contact-points';
import { contactAt } from './sound';

/** Keep the airframe's paint while pushing in the skin around the contact point. */
function dent(
  model: T.Group,
  center: T.Vector3,
  radius: number,
  displacement: T.Vector3,
): (amount: number) => void {
  const targets: number[][] = [];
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
    mesh.geometry = damaged;
    mesh.updateMorphTargets();
    if (mesh.morphTargetInfluences) targets.push(mesh.morphTargetInfluences);
  });
  return (amount) => {
    for (const weights of targets) weights[0] = amount;
  };
}

export function airNoseContact(
  scene: T.Scene,
  following: T.Group,
  leading: T.Group,
): { group: T.Group; update: (time: number) => void } {
  const nose = surfacePoint(
    following,
    'z',
    -1,
    (point) => Math.abs(point.x) < 1.1 && Math.abs(point.y - 0.5) < 1.45,
  );
  const aftBody = surfacePoint(
    leading,
    'y',
    1,
    (point) => point.z > 7 && point.z < 9.7 && Math.abs(point.x) < 0.8 && point.y < 2.7,
  );
  const dentNose = dent(following, nose, 3.65, new T.Vector3(0.5, 0.25, 1.6));
  const dentAftBody = dent(leading, aftBody, 3.1, new T.Vector3(-0.22, -0.85, -0.46));
  const followingAttitude = new T.Euler(-0.4, 0.32, -0.025, 'YXZ');
  const followingAtContact = nose.clone().applyEuler(followingAttitude).negate();
  const leadingAtContact = aftBody.clone().negate();
  const followingApproach = new T.Vector3(-7.6, -9.1, -23);
  const group = new T.Group();
  group.add(following, leading);
  scene.add(group);
  return {
    group,
    update(time) {
      const age = time - contactAt;
      const after = Math.max(age, 0);
      const reaction = 1 - Math.exp(-3.4 * after);
      const crush = Math.min(after / 0.13, 1);
      following.position.copy(followingAtContact);
      following.rotation.copy(followingAttitude);
      leading.position.copy(leadingAtContact);
      leading.position.z -= 14 * age;
      dentNose(crush);
      dentAftBody(crush);
      if (age < 0) {
        following.position.addScaledVector(followingApproach, age);
        leading.rotation.set(0, 0, 0, 'YXZ');
        return;
      }
      following.position.x += after * 8.7;
      following.position.y += 5.2 * reaction - 2.1 * after ** 2;
      following.position.z -= after * 12.6;
      following.rotation.x += reaction * 0.14;
      following.rotation.y -= reaction * 0.23;
      following.rotation.z += reaction * 0.44;
      leading.position.x -= after * 8.3;
      leading.position.y -= 4.8 * reaction + 3.2 * after ** 2;
      leading.rotation.set(-0.23 * reaction, 0.22 * reaction, -0.62 * reaction, 'YXZ');
    },
  };
}
