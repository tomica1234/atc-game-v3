import { kix, fuk } from '../content/airports/kansai';
import { activeAirport, airportAsset, tileToWorld, worldToTile } from '../content/airports';
import { rainfall, visibility } from './weather';
import { parks } from './trees';
import { streetLights } from './illumination';
import * as T from 'three';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';
import { smooth, type XY } from './itami';
import { districts, type Coverage } from './districts';
import { Instances, seeded, texture } from './geometry';
import { compactTextures, type Quality } from './interface';

// Map the currently selected airport's terrain tiles into its own metric frame.
export function toWorld(u: number, v: number): XY {
  return tileToWorld(activeAirport, u, v);
}
interface Atlas {
  canvas: HTMLCanvasElement;
  left: number;
  top: number;
  width: number;
}
async function tiles(name: string, limit: number): Promise<Atlas> {
  const res = await fetch(airportAsset(activeAirport, name + '.bin'));
  if (!res.ok) throw new Error('terrain ' + res.status);
  const bytes = await res.arrayBuffer();
  const view = new DataView(bytes);
  let offset = 0;
  const next = (): number => {
    const n = view.getUint32(offset, true);
    offset += 4;
    return n;
  };
  const unit = 2 ** (14 - next()),
    left = next() * unit,
    top = next() * unit,
    n = next(),
    width = n * unit;
  const dem = name === 'heights';
  const c = document.createElement('canvas'),
    size = Math.min(256, Math.floor(limit / n));
  c.width = c.height = n * size;
  const g = c.getContext('2d', { willReadFrequently: dem })!;
  g.imageSmoothingEnabled = !dem;
  const jobs: Promise<void>[] = [];
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      const count = next();
      const blob = new Blob([new Uint8Array(bytes, offset, count)], {
        type: dem ? 'image/png' : 'image/jpeg',
      });
      offset += count;
      jobs.push(
        createImageBitmap(blob, { colorSpaceConversion: dem ? 'none' : 'default' }).then(
          (bitmap) => {
            g.drawImage(bitmap, i * size, j * size, size, size);
            bitmap.close();
          },
        ),
      );
      if (jobs.length === 12) {
        await Promise.all(jobs);
        jobs.length = 0;
      }
    }
  await Promise.all(jobs);
  return { canvas: c, left, top, width };
}

function elevation(dem: Atlas) {
  const n = dem.canvas.width;
  const pixels = dem.canvas.getContext('2d')!.getImageData(0, 0, n, n).data;
  const z = (i: number, j: number): number => {
    const t = (Math.floor(i) + Math.floor(j) * n) * 4;
    return pixels[t]! * 256 + pixels[t + 1]! + pixels[t + 2]! / 256 - 32768;
  };
  return (u: number, v: number) => {
    const i = ((u - dem.left) * n) / dem.width - 0.5,
      j = ((v - dem.top) * n) / dem.width - 0.5,
      du = i % 1,
      dv = j % 1;
    return (
      (1 - dv) * ((1 - du) * z(i, j) + du * z(i + 1, j)) +
      dv * ((1 - du) * z(i, j + 1) + du * z(i + 1, j + 1))
    );
  };
}
function relief(
  dem: Atlas,
  base: Atlas,
  near: Atlas,
  mid: Atlas,
  quality: Quality,
  evening: boolean,
): {
  earth: T.Mesh<T.BufferGeometry, T.MeshBasicMaterial>;
  enhance: (layer: 0 | 1, image: Atlas) => void;
  ground: (x: number, z: number) => number;
} {
  const height = elevation(dem);
  const terrain = activeAirport.terrain;
  const altitude = (x: number, z: number, u: number, v: number): number =>
    terrain
      ? (height(u, v) - terrain.elevation) *
          smooth(
            (Math.hypot(x - terrain.center[0], z - terrain.center[1]) - terrain.flatRadius) /
              terrain.blend,
          ) -
        0.36
      : height(u, v) - 0.36;
  function ground(x: number, z: number): number {
    // Invert the same projection used by the terrain mesh around each building's footprint.
    const [u, v] = worldToTile(activeAirport, x, z);
    return altitude(x, z, u, v);
  }
  const hi = quality === 'fine' ? 24 : quality === 'lite' ? 7 : 13;
  const axis = (start: number, major: number): number[] => {
    const cuts: number[] = [];
    for (let j = start; j < start + base.width; j++) {
      const freq = j >= major - 1 && j < major + mid.width + 1 ? hi : Math.ceil(hi / 2);
      for (let k = 0; k < freq; k++) cuts.push(j + k / freq);
    }
    cuts.push(start + base.width);
    return cuts;
  };
  const U = axis(base.left, mid.left),
    V = axis(base.top, mid.top);
  const vertices: number[] = [],
    uv: number[] = [],
    indices: number[] = [];
  for (const [j, v] of V.entries())
    for (const [i, u] of U.entries()) {
      const [x, z] = toWorld(u, v);
      // The airport datum is flat. Blend in the sampled relief outside the modelled streets.
      const y = altitude(x, z, u, v);
      vertices.push(x, y, z);
      uv.push((u - base.left) / base.width, 1 - (v - base.top) / base.width);
      if (i && j) {
        const k = i + j * U.length;
        indices.push(k - U.length - 1, k - 1, k, k, k - U.length, k - U.length - 1);
      }
    }
  const geo = new T.BufferGeometry();
  geo.setAttribute('position', new T.Float32BufferAttribute(vertices, 3));
  geo.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
  geo.setIndex(indices);
  const mat = new T.MeshBasicMaterial({
    map: texture(base.canvas),
    color: evening ? '#bfada1' : '#e6e7ec',
    side: T.DoubleSide,
  });
  const high = texture(near.canvas),
    medium = texture(mid.canvas);
  const transform = (a: Atlas): T.Vector3 =>
    new T.Vector3(
      (base.left - a.left) / a.width,
      1 - (base.top + base.width - a.top) / a.width,
      base.width / a.width,
    );
  // Share the existing sampler until the two optional approach atlases arrive.
  // The negative offset leaves the main imagery visible during loading or on failure.
  const areas = Array.from({ length: 2 }, () => ({
    image: { value: medium },
    uv: { value: new T.Vector3(-1, -1, 0) },
  }));
  const enhance = (i: 0 | 1, atlas: Atlas): void => {
    areas[i]!.image.value = texture(atlas.canvas);
    areas[i]!.uv.value = transform(atlas);
  };
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, {
      approach: areas[0]!.image,
      downtown: areas[1]!.image,
      approachUV: areas[0]!.uv,
      downtownUV: areas[1]!.uv,
      region: { value: medium },
      detail: { value: high },
      regionUV: { value: transform(mid) },
      detailUV: { value: transform(near) },
    });
    shader.fragmentShader =
      `
   uniform sampler2D region,detail,approach,downtown;
   uniform vec3 regionUV,detailUV,approachUV,downtownUV;
   vec4 layer(vec4 under,sampler2D photo,vec2 st){
    vec2 edge=min(st,1.-st);
    if(min(edge.x,edge.y)<=0.)return under;
    return mix(under,texture2D(photo,st),smoothstep(0.,.081,min(edge.x,edge.y)));
   }
   ` +
      shader.fragmentShader.replace(
        '#include <map_fragment>',
        `
   vec4 ortho=texture2D(map,vMapUv);
   ortho=layer(ortho,region,regionUV.xy+vMapUv*regionUV.z);
   ortho=layer(ortho,downtown,downtownUV.xy+vMapUv*downtownUV.z);
   ortho=layer(ortho,approach,approachUV.xy+vMapUv*approachUV.z);
   diffuseColor*=layer(ortho,detail,detailUV.xy+vMapUv*detailUV.z);
   `,
      );
  };
  return { earth: new T.Mesh(geo, mat), enhance, ground };
}

function neighbourhood(
  city: [number, number, number, number, number, number][],
  evening: boolean,
  quality: Quality,
  covered: Coverage,
): T.Group {
  const group = new T.Group();
  const blocks = new Instances(940),
    roof = new Instances(660);
  const rand = seeded(7562);
  const colors = [
    '#b2ada2',
    '#d7d1be',
    '#e9e7de',
    '#8f969b',
    '#b6babf',
    '#bcb6ad',
    '#ecded1',
    '#858589',
  ];
  for (const [x, z, w, d, h, angle] of city) {
    if (quality === 'lite' && w * d < 300 && Math.abs(z) > 900) continue;
    if (covered(x, z)) continue;
    const rotation = (-angle * Math.PI) / 180;
    blocks.box(
      x,
      h * 0.5 - 0.35,
      z,
      w,
      h,
      d,
      colors[Math.floor(rand() * colors.length)]!,
      rotation,
    );
    if (w * d > 560 && Math.abs(z) < 1550) {
      roof.box(
        x,
        h - 0.23,
        z,
        w + 0.65,
        0.4,
        d + 0.65,
        rand() < 0.3 ? '#859098' : '#b3b5b1',
        rotation,
      );
      roof.box(x, h + 0.47, z, w * 0.44, 1.15, d * 0.25, '#9b9a96', rotation);
    }
  }
  // Procedural glass, fenestration and ambient occlusion, repeated in metres per facade.
  const walls = new T.MeshLambertMaterial();
  walls.onBeforeCompile = (shader) => {
    shader.vertexShader =
      'varying vec3 facade;\n' +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        `
   #include <begin_vertex>
   vec3 s=vec3(length(instanceMatrix[0].xyz),length(instanceMatrix[1].xyz),length(instanceMatrix[2].xyz));
   facade=vec3((position.y+.5)*s.y,(position.x+.5)*s.x+(position.z+.5)*s.z,abs(normal.y));
  `,
      );
    shader.fragmentShader =
      'varying vec3 facade;\n' +
      shader.fragmentShader.replace(
        '#include <color_fragment>',
        `
   #include <color_fragment>
   float variant=fract(diffuseColor.r*73.);
   vec2 win=fract(facade.yx/vec2(2.75+1.47*variant,2.94+.49*variant));
   float windows=step(.2,win.x)*step(win.x,.86)*step(.32,win.y)*step(win.y,.88)*(1.-facade.z);
   windows=mix(windows,.38,smoothstep(1000.,3400.,length(vViewPosition)))*(1.-facade.z);
   diffuseColor.rgb*=.93-.19*step(win.y,.093)*(1.-facade.z);
   float light=step(.76,fract(sin(floor(facade.y/3.35)*24.19+floor(facade.x/3.25)*37.3)*932.1));
   diffuseColor.rgb=mix(diffuseColor.rgb,mix(vec3(.07,.088,.117),vec3(1.7,1.32,.72),light*${evening ? '1.0' : '0.045'}),windows*.72);
   diffuseColor.rgb*=(.47+.39*smoothstep(0.,5.,facade.x))*(1.-.38*facade.z);
  `,
      );
  };
  blocks.place(group, walls, false);
  roof.place(group, new T.MeshLambertMaterial(), false);
  return group;
}
export function skyAndTerrain(
  scene: T.Scene,
  hour: number,
  quality: Quality,
  changed: () => void,
  rainy = false,
): (progress: number, focusX: number) => void {
  const evening = hour >= 17;
  const bg = new T.Color(rainy ? '#afb9c3' : evening ? '#e4b49c' : '#c3d3db');
  const sunset = new T.Color('#dca486'),
    blue = new T.Color('#5a6780');
  const haze = bg.clone().convertLinearToSRGB();
  let material: T.MeshBasicMaterial | undefined;
  let photo: T.MeshBasicMaterial | undefined;
  scene.background = bg;
  const fog = new T.FogExp2(bg, evening ? 0.000139 : 0.000116);
  scene.fog = fog;
  const path =
    './environment/' +
    (rainy
      ? 'kloofendal_overcast_puresky'
      : evening
        ? 'kloppenheim_06_puresky'
        : 'kloofendal_48d_partly_cloudy_puresky') +
    '.hdr';
  const hdr = new HDRLoader().loadAsync(path).then((t) => {
    t.mapping = T.EquirectangularReflectionMapping;
    scene.environment = t;
    // Match the atmospheric colour at the geometric horizon. The HDR stays
    // unmodified for the metallic and glass reflection probes.
    const dome = new T.MeshBasicMaterial({
      map: t,
      fog: false,
      side: T.BackSide,
      depthWrite: false,
    });
    material = dome;
    dome.color.setScalar(evening ? 0.44 : 0.76);
    dome.onBeforeCompile = (shader) => {
      shader.uniforms.air = { value: haze };
      shader.vertexShader =
        'varying float altitude;\n' +
        shader.vertexShader.replace(
          '#include <begin_vertex>',
          '#include <begin_vertex>\n altitude = normalize(position).y;',
        );
      shader.fragmentShader =
        'uniform vec3 air; varying float altitude;\n' +
        shader.fragmentShader.replace(
          '#include <fog_fragment>',
          'gl_FragColor.rgb=mix(air,gl_FragColor.rgb,smoothstep(.0,.175,altitude));',
        );
    };
    const sky = new T.Mesh(new T.SphereGeometry(51200, 56, 36), dome);
    sky.rotation.y = evening ? 1.22 : -0.7;
    sky.frustumCulled = false;
    sky.renderOrder = -100;
    sky.onBeforeRender = (_gl, _sc, cam) => {
      sky.position.copy(cam.position);
      sky.updateMatrixWorld();
    };
    scene.add(sky);
    scene.environmentIntensity = evening ? 0.35 : 0.32;
    scene.backgroundIntensity = evening ? 0.64 : 0.72;
    scene.backgroundRotation.y = scene.environmentRotation.y = evening ? 1.22 : -0.7;
    changed();
  });
  let loadApproach: (() => Promise<void>) | undefined;
  if (!kix && !fuk) {
    const meshes = districts(scene, quality, evening).catch((e: unknown): Coverage => {
      console.warn('City mesh', e);
      return () => false;
    });
    const planting = parks(scene, quality).then(changed);
    const city = fetch(airportAsset(activeAirport, 'city.json'))
      .then((r) => r.json())
      .then(async (data) => {
        if (evening) streetLights(scene, data as number[][]);
        scene.add(
          neighbourhood(
            data as Parameters<typeof neighbourhood>[0],
            evening,
            quality,
            await meshes,
          ),
        );
        changed();
      });
    const flat = new T.Mesh(
      new T.PlaneGeometry(120000, 120000),
      new T.MeshBasicMaterial({ color: '#7e8972' }),
    );
    flat.rotation.x = -Math.PI / 2;
    flat.position.y = -2;
    scene.add(flat);
    const compact = compactTextures(quality);
    const max = quality === 'lite' ? 1536 : compact ? 2048 : 4096;
    const terrain = Promise.all([
      tiles('heights', 1024),
      tiles('kansai', 2048),
      quality === 'lite'
        ? tiles('airfield', 1536)
        : tiles('detail', compact ? 2048 : quality === 'auto' ? 3072 : 4096),
      tiles('osaka', max),
    ]).then(([dem, base, near, mid]) => {
      const result = relief(dem, base, near, mid, quality, evening);
      photo = result.earth.material;
      scene.add(result.earth);
      flat.position.y = -150;
      changed();
      return result;
    });
    void Promise.allSettled([hdr, city, terrain, planting]).then((results) => {
      for (const r of results)
        if (r.status === 'rejected') console.warn('Airport scenery', r.reason);
    });

    loadApproach = async (): Promise<void> => {
      const { enhance, ground } = await terrain;
      const limit = quality === 'fine' ? 3328 : compact ? 1612 : 2600;
      const image = async (name: string, layer: 0 | 1): Promise<void> => {
        enhance(layer, await tiles(name, limit));
        changed();
      };
      const parts = await Promise.allSettled([
        image('approach', 0),
        image('downtown', 1),
        districts(scene, quality, evening, ground).then(changed),
      ]);
      for (const p of parts)
        if (p.status === 'rejected') console.warn('Approach scenery', p.reason);
    };
  } else void hdr.catch(() => {});
  const skyTone = new T.Color(evening ? '#ebd7d6' : '#ffffff'),
    nightSky = new T.Color('#7893cd');
  const groundTone = new T.Color('#c5b29f'),
    nightGround = new T.Color('#646c8a');
  let approachRequested = kix || fuk;
  return (progress, focusX) => {
    if (loadApproach && !approachRequested && quality !== 'lite' && focusX < -670) {
      approachRequested = true;
      void loadApproach().catch((e: unknown) => console.warn('Approach scenery', e));
    }
    if (rainy) {
      const t = progress * 1800;
      const wet = rainfall(t);
      fog.density = 1.96 / visibility(t);
      bg.setRGB(0.53 - wet * 0.19, 0.58 - wet * 0.19, 0.635 - wet * 0.19);
      haze.copy(bg).convertLinearToSRGB();
      fog.color.copy(bg);
      material?.color.setRGB(0.8, 0.89, 1).multiplyScalar(0.55 - wet * 0.22);
      photo?.color.setRGB(0.51, 0.58, 0.65).multiplyScalar(1 - 0.21 * wet);
      scene.environmentIntensity = 0.48 - wet * 0.18;
      return;
    }
    if (!evening) return;
    const f = hour === 18 ? 0.36 + 0.64 * progress : 0.06 + 0.27 * progress;
    bg.copy(sunset).lerp(blue, f);
    scene.fog!.color.copy(bg);
    haze.copy(bg).convertLinearToSRGB();
    material?.color
      .copy(skyTone)
      .lerp(nightSky, f)
      .multiplyScalar(0.71 - 0.59 * f);
    photo?.color.copy(groundTone).lerp(nightGround, f);
    scene.environmentIntensity = 0.31 - 0.17 * f;
  };
}
