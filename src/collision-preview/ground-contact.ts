import * as T from 'three';
import { getAircraftDefinition } from '../content/aircraft/catalog';
import { aircraftDetails } from '../tower/aircraft-details';
import { contactAt } from './sound';

function surfacePoint(
  model: T.Group,
  direction: 1 | -1,
  height: number,
  tolerance: number,
): T.Vector3 {
  const extreme = new T.Vector3(0, height, 0);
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
      if (
        Math.abs(vertex.x) < 1.3 &&
        Math.abs(vertex.y - height) < tolerance &&
        vertex.z * direction > extreme.z * direction
      )
        extreme.copy(vertex);
    }
  });
  return extreme;
}

function taxiway(parent: T.Group): void {
  const loader = new T.TextureLoader();
  const pavement = (
    width: number,
    length: number,
    file: string,
    color: string,
    y: number,
  ): void => {
    const map = loader.load(`${import.meta.env.BASE_URL}environment/${file}`);
    map.wrapS = map.wrapT = T.RepeatWrapping;
    map.repeat.set(width / 12, length / 12);
    map.colorSpace = T.SRGBColorSpace;
    map.anisotropy = 4;
    const mesh = new T.Mesh(
      new T.PlaneGeometry(width, length),
      new T.MeshStandardMaterial({ map, color, roughness: 0.95 }),
    );
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.y = y;
    mesh.receiveShadow = true;
    parent.add(mesh);
  };
  pavement(4600, 4600, 'aerial_grass_rock_diff.jpg', '#768064', -0.02);
  pavement(44, 500, 'worn_asphalt_diff.jpg', '#9b9690', 0);
  const paint = new T.MeshStandardMaterial({ color: '#b99230', roughness: 0.85 });
  for (const x of [-19.5, -19.12, 0, 19.12, 19.5]) {
    const stripe = new T.Mesh(new T.PlaneGeometry(x === 0 ? 0.23 : 0.14, 500), paint);
    stripe.rotation.x = -Math.PI / 2;
    stripe.position.set(x, 0.012, 0);
    stripe.receiveShadow = true;
    parent.add(stripe);
  }
}

export function groundContact(
  scene: T.Scene,
  following: T.Group,
  leading: T.Group,
): { group: T.Group; point: T.Vector3; update: (time: number) => void } {
  const followingDefinition = getAircraftDefinition('B788');
  const followingHeight = followingDefinition.ground;
  const leadingHeight = getAircraftDefinition('DH8D').ground;
  const tail = surfacePoint(leading, 1, 2.9 - leadingHeight, 1.3);
  const height = tail.y + leadingHeight;
  const nose = surfacePoint(following, -1, height - followingHeight, 0.49);
  const undercarriage = aircraftDetails('B788').getObjectByName('gear')!;
  undercarriage.scale.setScalar(followingDefinition.length / 38);
  undercarriage.getObjectByName('taxilight')!.visible = false;
  following.add(undercarriage);
  const group = new T.Group();
  taxiway(group);
  group.add(following, leading);
  scene.add(group);
  const point = new T.Vector3(0, height, 0);
  return {
    group,
    point,
    update(time) {
      const age = time - contactAt;
      const motion = 1 - Math.exp(-5 * Math.max(age, 0));
      const shake = Math.sin(Math.max(age, 0) * 22) * Math.exp(-7 * Math.max(age, 0));
      leading.position.set(-tail.x, leadingHeight, -tail.z - 0.75 * motion);
      leading.rotation.y = -0.014 * motion;
      following.position.set(
        -nose.x,
        followingHeight,
        -nose.z + (age < 0 ? -age * 5.5 : -0.55 * motion),
      );
      following.rotation.set(-0.012 * shake, 0.018 * motion, -0.009 * shake, 'YXZ');
    },
  };
}
