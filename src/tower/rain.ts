import * as T from 'three';
import { seeded } from './geometry';
import { compactTextures, type Quality } from './interface';
import type { Tower } from './operations';
import { rainfall } from './weather';

export interface WetField {
  surface: (m: T.MeshStandardMaterial, concrete?: boolean) => void;
  reflect: (subjects: T.Object3D[]) => void;
  update: (camera: T.PerspectiveCamera, renderer: T.WebGLRenderer) => void;
}

// Reflect nearby aircraft and buildings only. Neither the 3D city nor the
// ground itself is drawn a second time. The mirror sees layer 1 exclusively.
export function wetField(scene: T.Scene, game: Tower, quality: Quality): WetField {
  const fine = quality === 'fine';
  const target = compactTextures(quality)
    ? undefined
    : new T.WebGLRenderTarget(fine ? 640 : 320, fine ? 400 : 200);
  const mirror = new T.PerspectiveCamera();
  mirror.layers.set(1);
  mirror.matrixAutoUpdate = false;
  const invert = new T.Matrix4().makeScale(1, -1, 1).setPosition(0, -0.2, 0);
  const hand = new T.Matrix4().makeScale(-1, 1, 1);
  const intensity = { value: 0 },
    clock = { value: 0 },
    strength = { value: 0 };
  let reflectionTime = -Infinity;
  const rain = drops(game.day.wind, fine ? 3200 : target ? 1800 : 1100, intensity, clock);
  scene.add(rain);
  const reflect = (subjects: T.Object3D[]): void => {
    if (!target) return;
    for (const obj of subjects)
      obj.traverse((mesh) => {
        if (
          mesh instanceof T.Light ||
          (mesh instanceof T.Mesh &&
            mesh.material instanceof T.Material &&
            mesh.material.depthWrite)
        )
          mesh.layers.enable(1);
      });
  };
  const update = (camera: T.PerspectiveCamera, renderer: T.WebGLRenderer): void => {
    intensity.value = rainfall(game.time);
    clock.value = game.time;
    rain.visible = camera.fov > 7;
    rain.position.copy(camera.position);
    if (!target || camera.position.y > 84) {
      strength.value = 0;
      return;
    }
    // Wet reflections are costly; reuse the last image between updates.
    const now = performance.now();
    if (now - reflectionTime < 80) return;
    reflectionTime = now;
    strength.value = 0;
    // Mirror in world space, then reverse camera X to retain right-handedness.
    mirror.matrix.copy(invert).multiply(camera.matrixWorld).multiply(hand);
    mirror.projectionMatrix.copy(camera.projectionMatrix);
    mirror.projectionMatrixInverse.copy(camera.projectionMatrixInverse);
    mirror.updateMatrixWorld(true);
    const old = renderer.getRenderTarget();
    const shadow = renderer.shadowMap.enabled;
    renderer.shadowMap.enabled = false;
    try {
      renderer.setRenderTarget(target);
      renderer.render(scene, mirror);
      strength.value = 1;
    } finally {
      renderer.setRenderTarget(old);
      renderer.shadowMap.enabled = shadow;
    }
  };
  const surface = (m: T.MeshStandardMaterial, concrete = false): void => {
    const key = m.customProgramCacheKey();
    const base = m.onBeforeCompile.bind(m);
    m.customProgramCacheKey = () => key + '-rain-' + (target ? 'mirror' : 'sky');
    m.onBeforeCompile = (shader, renderer) => {
      base(shader, renderer);
      Object.assign(shader.uniforms, { wetness: intensity, rainTime: clock });
      if (target)
        Object.assign(shader.uniforms, {
          mirrorMap: { value: target.texture },
          mirrorStrength: strength,
        });
      // In linear RGB the concrete atlas is roughly four times as bright as the asphalt.
      const substrate = concrete ? '1.05*(luma-.239)' : '5.4*(luma-.072)';
      const vary = 'varying vec3 apronPoint, mirrorPoint;\n';
      shader.vertexShader =
        vary +
        shader.vertexShader.replace(
          '#include <project_vertex>',
          `
        #include <project_vertex>
        apronPoint=(modelMatrix*vec4(transformed,1.)).xyz;
        mirrorPoint=gl_Position.xyw;
      `,
        );
      shader.fragmentShader =
        vary +
        `
        uniform float wetness, rainTime;
        ${target ? 'uniform sampler2D mirrorMap; uniform float mirrorStrength;' : ''}
      ` +
        shader.fragmentShader
          .replace(
            '#include <roughnessmap_fragment>',
            `
          #include <roughnessmap_fragment>
          // The broad aggregate texture also distributes the pools between
          // slabs. Water darkens the substrate and softens the micro-normal.
          vec2 waterUV = apronPoint.xz;
          vec2 puddles = texture2D(map,waterUV*.029).rg;
          vec2 fineNoise=texture2D(map,waterUV*.27).rg;
          float luma=dot(puddles+fineNoise*.34,vec2(.47,.53));
          float pool = smoothstep(.34,.72, .46 + ${substrate}+.14*wetness);
          diffuseColor.rgb *= mix(vec3(.70,.73,.79),vec3(.38,.425,.48),pool);
          roughnessFactor = mix(.61,.215,pool);
        `,
          )
          .replace(
            '#include <normal_fragment_maps>',
            `
          #include <normal_fragment_maps>
          normal = normalize(mix(normal,nonPerturbedNormal,.17+.63*pool));
        `,
          )
          .replace(
            '#include <opaque_fragment>',
            `
          ${
            target
              ? `
          float nearest = 1.-smoothstep(64.,370.,length(vViewPosition));
          if (nearest*mirrorStrength>0.) {
            vec2 screen = .5+.5*mirrorPoint.xy/mirrorPoint.z*vec2(-1.,1.);
            float grazing = 1.-clamp(normalize(cameraPosition-apronPoint).y,0.,1.);
            float wave = texture2D(map, waterUV*.93+vec2(.008,.017)*rainTime).r-.17;
            vec2 smear = vec2(.0025,.0095) * (1.2-pool*.8);
            screen+=vec2(fineNoise.x-.17,wave)*smear*4.;
            vec3 blurred = texture2D(mirrorMap,screen).rgb*.34;
            blurred += (texture2D(mirrorMap,screen+smear).rgb+texture2D(mirrorMap,screen-smear).rgb)*.20;
            blurred += (texture2D(mirrorMap,screen+smear*2.4).rgb+texture2D(mirrorMap,screen-smear*2.4).rgb)*.13;
            float coat = (.055+.49*pow(grazing,2.35)) * (.31+.69*pool);
            outgoingLight = mix(outgoingLight,blurred,coat*nearest*mirrorStrength);
          }`
              : ''
          }
          #include <opaque_fragment>
        `,
          );
    };
  };
  return { surface, reflect, update };
}

// World-anchored drops wrap around the observer. A radial fade conceals the
// wrap boundary. Sample from simulation time so freezing the replay freezes rain.
function drops(
  wind: [number, number],
  count: number,
  amount: { value: number },
  time: { value: number },
): T.LineSegments {
  const vertices: number[] = [],
    params: number[] = [];
  const random = seeded(6414);
  const direction = T.MathUtils.degToRad(wind[0] - 320);
  const breeze = wind[1] * 0.514444;
  const drift = new T.Vector3(-Math.cos(direction) * breeze, -8, -Math.sin(direction) * breeze);
  for (let i = 0; i < count; i++) {
    const v = [random() * 30, random() * 30, random() * 30];
    const speed = 0.78 + random() * 0.5,
      scale = 0.38 + random() * 0.62;
    vertices.push(...v, ...v);
    params.push(0, speed, scale, 1, speed, scale);
  }
  const geo = new T.BufferGeometry();
  geo.setAttribute('position', new T.Float32BufferAttribute(vertices, 3));
  geo.setAttribute('rainInfo', new T.Float32BufferAttribute(params, 3));
  const mat = new T.ShaderMaterial({
    uniforms: { time, amount, drift: { value: drift } },
    vertexShader: `
      uniform vec3 drift;
      uniform float time, amount;
      attribute vec3 rainInfo;
      varying float alpha;
      void main(){
        vec3 delta = drift * rainInfo.y;
        vec3 local = mod(position+delta*time-cameraPosition+15.,30.)-15.;
        float radius = length(local);
        alpha=(.32+.68*amount)*(.4+.6*rainInfo.x)*rainInfo.z;
        alpha*=smoothstep(.4,2.7,radius)*(1.-smoothstep(9.,15.,radius));
        alpha*=smoothstep(0.,.3,cameraPosition.y+local.y);
        local+=delta*(rainInfo.x-.5)*(.017+.010*amount);
        gl_Position=projectionMatrix*modelViewMatrix*vec4(local,1.);
      }`,
    fragmentShader: `
      varying float alpha;
      void main(){
        gl_FragColor=vec4(.815,.879,.946,alpha*.15);
      }`,
    depthWrite: false,
    transparent: true,
    toneMapped: false,
  });
  const streaks = new T.LineSegments(geo, mat);
  streaks.frustumCulled = false;
  streaks.renderOrder = 12;
  return streaks;
}
