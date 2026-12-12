import * as T from 'three';

// Tileable layers for the concrete joints, mown grass, asphalt and terminal glazing.
export function surface(kind: string): T.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 512;
  const g = c.getContext('2d')!;
  let seed = 728;
  const random = (): number => (seed = (seed * 16807) % 2147483647) / 2147483647;
  g.fillStyle = '#eeeeee';
  g.fillRect(0, 0, 512, 512);
  const grass = kind === 'grass';
  for (let i = 0; i < 42000; i++) {
    const size = i < 320 ? 56 : i < 2400 ? 9 : 1.5;
    g.fillStyle = 'rgba(24,35,24,' + random() * (grass ? 0.17 : 0.09) + ')';
    g.fillRect(random() * 512, random() * 512, size, size * (grass ? 0.42 : 1));
  }
  if (grass) {
    for (let y = 0; y < 512; y += 128) {
      g.fillStyle = '#d7eaba36';
      g.fillRect(0, y, 512, 64);
    }
  } else if (kind === 'slab' || kind === 'glass') {
    const step = kind === 'glass' ? 48 : 128;
    for (let x = 0; x < 512; x += step)
      for (let y = 0; y < 512; y += step) {
        g.fillStyle = kind === 'glass' ? '#7994a6' : '#949699';
        g.fillRect(x, y, step, step);
        g.fillStyle =
          'rgba(255,255,255,' +
          (kind === 'glass' ? 0.2 + random() * 0.7 : 0.75 + random() * 0.22) +
          ')';
        g.fillRect(x + 2, y + 2, step - 3, step - 3);
      }
  }
  const map = new T.CanvasTexture(c);
  map.wrapS = map.wrapT = T.RepeatWrapping;
  map.anisotropy = 4;
  return map;
}

export function surroundings(
  scene: T.Scene,
  evening: boolean,
): { sky: T.Mesh; water: T.Mesh<T.PlaneGeometry, T.ShaderMaterial> } {
  const horizon = evening ? '#bd9083' : '#adc1d3';
  scene.fog = new T.FogExp2(horizon, 0.00033);
  const sky = new T.Mesh(
    new T.SphereGeometry(10500, 32, 16),
    new T.ShaderMaterial({
      side: T.BackSide,
      depthWrite: false,
      uniforms: {
        high: { value: new T.Color(evening ? '#484f86' : '#428fcd') },
        low: { value: new T.Color(horizon) },
      },
      vertexShader: `varying vec3 v;void main(){v=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
      fragmentShader: `varying vec3 v;uniform vec3 high;uniform vec3 low;
 void main(){
 vec3 dir=normalize(v);float y=max(dir.y,0.);
 vec3 color=mix(low,high,pow(smoothstep(0.,.75,y),.55));
 float sun=max(0.,dot(dir,normalize(vec3(-.8,.24,-.48))));
 color+=vec3(1.,.82,.5)*(.42*pow(sun,22.)+1.8*pow(sun,2200.));
 gl_FragColor=vec4(color,1.);
 #include <colorspace_fragment>
 }`,
    }),
  );
  scene.add(sky);
  const water = new T.Mesh(
    new T.PlaneGeometry(18000, 18000),
    new T.ShaderMaterial({
      uniforms: {
        skyMap: { value: null },
        loaded: { value: false },
        seconds: { value: 0 },
        skyGain: { value: evening ? 0.55 : 0.75 },
        base: { value: new T.Color(evening ? '#213746' : '#204d61') },
        haze: { value: new T.Color(horizon) },
      },
      vertexShader: `varying vec3 world;void main(){vec4 w=modelMatrix*vec4(position,1.);world=w.xyz;gl_Position=projectionMatrix*viewMatrix*w;}`,
      fragmentShader: `varying vec3 world;uniform vec3 base;uniform vec3 haze;
 uniform sampler2D skyMap;
 uniform bool loaded;
 uniform float skyGain,seconds;
 float hash(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.55);}
 float noise(vec2 p){vec2 f=fract(p);p=floor(p);f=f*f*(3.-2.*f);
 return mix(mix(hash(p),hash(p+vec2(1.,0.)),f.x),mix(hash(p+vec2(0.,1.)),hash(p+1.),f.x),f.y);}
 void main(){
 vec2 p=world.xz;float d=length(cameraPosition-world);
 float wave=noise(p*vec2(.092,.74)+vec2(.11,.18)*seconds);
 float swell=noise(p*vec2(.04,.22)-vec2(.07,.11)*seconds);
 vec3 view=normalize(cameraPosition-world);
 vec3 normal=normalize(vec3(.18*(swell-.5),1.,.24*(wave-.5)));
 vec3 dir=reflect(-view,normal);
 dir.y=max(.012,dir.y);
 vec2 uv=vec2(atan(dir.z,dir.x)*.15915494+.5,asin(dir.y)*.31830988+.5);
 vec3 reflected=loaded?min(texture2D(skyMap,uv).rgb*skyGain,vec3(4.)):haze;
 float f=.04+.76*pow(1.-clamp(dot(view,normal),0.,1.),5.);
 vec3 sea=mix(base*(.74+.41*wave+.14*swell),reflected,f);
 gl_FragColor=vec4(mix(sea,haze,smoothstep(850.,4300.,d)),1.);
 #include <tonemapping_fragment>
 #include <colorspace_fragment>
 }`,
    }),
  );
  water.renderOrder = 2;
  water.position.y = -9;
  water.rotation.x = -Math.PI / 2;
  scene.add(water);
  // Receding headlands with different relief and atmospheric attenuation.
  let seed = 171;
  const random = (): number => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const mountainMap = surface('grass');
  mountainMap.repeat.set(70, 9);
  for (const side of [-1, 1])
    for (let layer = 0; layer < 3; layer++) {
      const ridge = new T.PlaneGeometry(16000, 1400, 440, 11);
      const pos = ridge.getAttribute('position');
      const vertexColors: number[] = [];
      for (let i = 0; i < pos.count; i++) {
        const x = pos.getX(i) + layer * 789 + side * 204;
        const y = pos.getY(i);
        let height = 0;
        for (let octave = 0; octave < 8; octave++) {
          const f = 0.0018 * 2.1 ** octave;
          height += Math.sin(x * f + Math.cos(y * f) * 0.83 + side * octave) * 0.52 ** octave;
        }
        const envelope = Math.max(0, 1 - Math.abs(y) / 700);
        const meters =
          (88 + layer * 90 + height * (38 + layer * 19)) * envelope - 32 + random() * 4;
        pos.setZ(i, meters);
        const tone = 0.62 + 0.21 * Math.sin(x * 0.018 + y * 0.004) + 0.17 * random();
        vertexColors.push(tone, tone, tone);
      }
      ridge.setAttribute('color', new T.Float32BufferAttribute(vertexColors, 3));
      ridge.computeVertexNormals();
      const mountain = new T.Mesh(
        ridge,
        new T.MeshLambertMaterial({
          color: evening ? '#503e50' : '#345567',
          vertexColors: true,
          map: mountainMap,
        }),
      );
      mountain.rotation.x = -Math.PI / 2;
      mountain.position.z = side * (2140 + layer * 690);
      scene.add(mountain);
    }
  const panes = document.createElement('canvas');
  panes.width = 128;
  panes.height = 256;
  const ctx = panes.getContext('2d')!;
  ctx.fillStyle = '#7e8488';
  ctx.fillRect(0, 0, 128, 256);
  for (let j = 0; j < 32; j++) {
    ctx.fillStyle = '#dbd9cf';
    ctx.fillRect(0, j * 8, 128, 1.4);
    for (let i = 0; i < 12; i++) {
      ctx.fillStyle =
        evening && random() < 0.26 ? '#ffd8a1' : random() < 0.6 ? '#363f49' : '#667886';
      ctx.fillRect(i * 11, j * 8 + 2, 9, 5);
    }
  }
  const windows = new T.CanvasTexture(panes);
  const city = new T.InstancedMesh(
    new T.BoxGeometry(),
    new T.MeshLambertMaterial({
      map: windows,
      emissiveMap: windows,
      emissive: evening ? '#96542a' : '#151c24',
    }),
    4900,
  );
  for (let i = 0; i < city.count; i++) {
    const x = (random() - 0.5) * 9400;
    const cluster = Math.pow(0.5 + 0.5 * Math.cos(x * 0.0057), 4);
    const h = 6 + random() * 13 + cluster * Math.pow(random(), 3) * 59;
    const z = (i % 2 ? 1 : -1) * (1290 + random() * 630 + Math.sin(x * 0.003) * 104);
    city.setMatrixAt(
      i,
      new T.Matrix4()
        .makeScale(6 + random() * 16, h, 8 + random() * 12)
        .setPosition(x, h / 2 - 10, z),
    );
    city.setColorAt(i, new T.Color().setHSL(0.52 + random() * 0.11, 0.12, 0.37 + random() * 0.34));
  }
  scene.add(city);
  return { sky, water };
}
