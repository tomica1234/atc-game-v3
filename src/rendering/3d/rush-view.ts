import * as T from 'three';
import type { Rush } from '../../core/rush';
import { buildAircraftModel } from './airport-scene';

export function rushView(canvas: HTMLCanvasElement, game: Rush): () => void {
  const renderer = new T.WebGLRenderer({ canvas, antialias: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  const scene = new T.Scene();
  scene.background = new T.Color('#97cbdc');
  scene.fog = new T.FogExp2('#ccdfeb', 0.00087);
  const sun = new T.DirectionalLight('#fff0cd', 2.6);
  sun.position.set(-300, 400, 100);
  scene.add(sun, new T.HemisphereLight('#deeeff', '#cab399', 1.8));
  const camera = new T.PerspectiveCamera(35, 1, 1, 5000);
  const cube = new T.BoxGeometry();
  function block(
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    color: string,
  ): void {
    const mesh = new T.Mesh(cube, new T.MeshLambertMaterial({ color }));
    mesh.position.set(x, y, z);
    mesh.scale.set(w, h, d);
    scene.add(mesh);
  }
  block(0, -3, 0, 6000, 4, 6000, '#618160');
  block(0, -0.6, 0, 620, 1, 42, '#333942');
  block(0, -0.8, 78, 620, 1, 32, '#636b72');
  block(-226, -0.8, 41, 30, 1, 76, '#636b72');
  block(0, 0, 78, 610, 0.2, 1, '#ffba39');
  for (const z of [-19, 19]) block(0, 0, z, 620, 0.2, 1, '#fff6e3');
  for (let x = -264; x < 290; x += 26) block(x, 0, 0, 14, 0.2, 1.3, '#ffffff');
  for (let z = -15; z <= 15; z += 4)
    for (const x of [-289, 289]) block(x, 0, z, 21, 0.2, 2, '#ffffff');
  for (let i = 0; i < 70; i++) {
    const h = 12 + ((i * 31) % 57);
    block(
      ((i % 24) - 12) * 72,
      h / 2 - 1,
      -340 - Math.floor(i / 24) * 120,
      56,
      h,
      63,
      i % 2 ? '#89959c' : '#bdc9c8',
    );
  }
  for (let i = -2; i <= 2; i++) {
    block(i * 94, 9, -146, 90, 20, 62, '#bbc6ca');
    block(i * 94, 16, -114, 88, 5, 2, '#29485c');
    block(i * 94, 20, -146, 93, 2, 66, '#e3e4d9');
  }
  block(135, 31, -94, 14, 64, 14, '#b1b6b4');
  block(135, 61, -94, 28, 12, 25, '#253a52');
  block(135, 68, -94, 31, 2, 28, '#e8ebed');
  const jets = game.flights.map((f) => {
    const jet = buildAircraftModel(f.arrival ? '#175dad' : '#ca3038');
    jet.scale.setScalar(f.duration === 10 ? 1.35 : 1);
    scene.add(jet);
    return jet;
  });
  let frame = 0;
  function draw(): void {
    const w = canvas.clientWidth,
      h = canvas.clientHeight;
    if (w && h) {
      if (
        canvas.width !== Math.floor(w * renderer.getPixelRatio()) ||
        canvas.height !== Math.floor(h * renderer.getPixelRatio())
      )
        renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.position.set(60, 225, Math.max(355, 535 / camera.aspect));
      camera.lookAt(0, 0, -28);
      camera.updateProjectionMatrix();
      let queue = 0;
      game.flights.forEach((f, i) => {
        const jet = jets[i]!;
        jet.visible = f.status !== 'done' && game.time >= f.ready;
        if (!jet.visible) return;
        const progress = Math.max(0, Math.min(1, (game.time - f.start) / f.duration));
        let x = -226,
          z = 0,
          height = 0;
        jet.rotation.set(0, -Math.PI / 2, 0);
        if (f.arrival) {
          const remaining = Math.max(0, f.due - game.time) * (f.speedFactor ?? 1);
          x =
            -190 -
            remaining * 23 +
            (f.status === 'rolling' ? 440 * (2 * progress - progress * progress) : 0);
          height = remaining * 5;
          if (f.missedAt !== undefined && game.time - f.missedAt < 5) {
            const climb = game.time - f.missedAt;
            x = -190 + climb * 130;
            height = 12 + climb * 32;
            jet.rotateX(0.2);
          }
        } else if (f.status === 'rolling') {
          x += 568 * progress * progress;
          height = Math.max(0, progress - 0.72) * 220;
          jet.rotation.x = 0;
          jet.rotateX(height > 0 ? 0.16 : 0);
        } else {
          x += queue++ * 62;
          z = 78;
          jet.rotation.y = Math.PI / 2;
        }
        jet.position.set(x, height + 4.3 * jet.scale.x, z);
        jet.getObjectByName('gear')!.visible = height < 12;
      });
      renderer.render(scene, camera);
    }
    frame = requestAnimationFrame(draw);
  }
  draw();
  return () => {
    cancelAnimationFrame(frame);
    scene.traverse((obj) => {
      if (obj instanceof T.InstancedMesh) obj.dispose();
      if (obj instanceof T.Mesh) {
        (obj.geometry as T.BufferGeometry).dispose();
        (obj.material as T.Material).dispose();
      }
    });
    renderer.dispose();
  };
}
