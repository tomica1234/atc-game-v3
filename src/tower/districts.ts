import { activeAirport, airportAsset } from '../content/airports';
import * as T from 'three';
import type { Quality } from './interface';

/** Keep local OSM geometry for streets outside municipal coverage. */
export type Coverage = (x: number, z: number) => boolean;
const block = (x: number, z: number): number => Math.floor(x / 12) + Math.floor(z / 12) * 2048;

function surfaces(evening: boolean): T.MeshLambertMaterial {
  const mat = new T.MeshLambertMaterial();
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader =
      'attribute vec3 variation; varying vec4 street; varying vec3 style;\n' +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        `
   #include <begin_vertex>
   vec2 dir=normalize(vec2(normal.z,-normal.x)+.0001);
   street=vec4(dot(position.xz,dir),position.y,normal.y,normal.z);
   style=variation;
  `,
      );
    shader.fragmentShader =
      'varying vec4 street; varying vec3 style;\n' +
      shader.fragmentShader.replace(
        '#include <color_fragment>',
        `
   #include <color_fragment>
   float r=style.x;
   float office=smoothstep(.13,.41,style.z);
   float depot=step(.78,style.y)*(1.-office);
   float glassTower=step(.45,fract(r*18.71))*office;
   vec3 tint=mix(vec3(.211,.19,.171),vec3(.54,.502,.451),r);
   tint=mix(tint,vec3(.196,.227,.251)+style.y*.22,step(.5,fract(r*21.)));
   tint=mix(tint,vec3(.109,.16,.204),glassTower*.72);
   tint*=.87+.085*street.w;
   float roof=step(.38,abs(street.z));
   vec2 lattice=street.xy/vec2(mix(2.21+fract(r*6.)*1.08,5.15,depot),mix(3.03+office*.42,4.8,depot));
   vec2 w=fract(lattice);
   float freq=max(fwidth(lattice).x,fwidth(lattice).y);
   float blockDetail=1.-smoothstep(.23,.96,freq);
   float jamb=mix(.07+.16*fract(r*9.7),.024,glassTower);
   float sill=mix(.24,.114,office);
   float windowMask=step(jamb,w.x)*step(w.x,1.-jamb)*step(sill,w.y)*step(w.y,.864);
   float warm=step(.79,fract(sin(dot(floor(lattice),vec2(42.13,33.7)))*4152.));
   vec3 reflected=mix(vec3(.027,.045,.072),vec3(.144,.188,.233),r);
   reflected*=.76+.26*smoothstep(0.,86.,street.y)+.1*street.w;
   vec3 win=mix(reflected,vec3(1.63,1.22,.706),warm*${evening ? '1.' : '0.018'});
   float average=(1.-jamb*2.)*(.864-sill);
   float fascia=(.48+.54*glassTower)*step(w.y,.125);
   tint*=.92-fascia*.51*blockDetail;
   tint=mix(tint,win,mix(average,windowMask,blockDetail)*(1.-depot*.52));
   vec3 slate=mix(vec3(.052,.064,.072),vec3(.27,.262,.25),r);
   slate=mix(slate,vec3(.386,.39,.394),depot*.75);
   slate=mix(slate,vec3(.276,.124,.093),step(.92,fract(r*5.73))*.74);
   diffuseColor.rgb*=mix(tint,slate,roof)*(.56+.44*smoothstep(0.,7.,street.y));
  `,
      );
  };
  return mat;
}

/** Quantised, non-indexed PLATEAU roof and wall triangles, partitioned into 650 m sectors. */
export async function districts(
  scene: T.Scene,
  quality: Quality,
  evening: boolean,
  ground?: (x: number, z: number) => number,
): Promise<Coverage> {
  if (quality === 'lite' || typeof DecompressionStream === 'undefined') return () => false;
  const res = await fetch(airportAsset(activeAirport, ground ? 'skyline.bin' : 'urban.bin'));
  if (!res.ok || !res.body) throw new Error('City mesh ' + res.status);
  const buffer = await new Response(
    res.body.pipeThrough(new DecompressionStream('gzip')),
  ).arrayBuffer();
  const d = new DataView(buffer);
  let i = 0;
  const read = (): number => {
    i += 4;
    return d.getUint32(i - 4, true);
  };
  const short = (): number => {
    i += 2;
    return d.getInt16(i - 2, true);
  };
  const version = read();
  if (version !== (ground ? 2 : 1)) throw new Error('Unknown district format');
  const packing = activeAirport.cityPacking;
  if (!packing) throw new Error('Missing city mesh packing definition');
  const [centreX, centreZ, precision] = ground ? packing.skyline : packing.urban;
  const groups = read(),
    covered = new Set<number>();
  const material = surfaces(evening);
  const tallOnly = ground && quality === 'auto' && matchMedia('(pointer:coarse)').matches;
  for (let j = 0; j < groups; j++) {
    const count = read(),
      small = read();
    const begin = i;
    let vertices = 0;
    for (let k = 0; k < count; k++) {
      const points = read() * 3;
      vertices += points;
      i += 8 + points * 6;
    }
    if (tallOnly && small) continue;
    i = begin;
    const pos = new Float32Array(vertices * 3),
      style = new Uint8Array(vertices * 3);
    let off = 0;
    for (let k = 0; k < count; k++) {
      const points = read() * 3,
        x = short(),
        z = short(),
        w = short(),
        depth = short();
      const shade = (Math.imul(x, 761) ^ Math.imul(z, 571)) & 255;
      const variant = Math.min(255, Math.floor(Math.sqrt(w * depth) * 4));
      if (!ground)
        for (let a = x - w * 0.35 - 6; a < x + w * 0.35 + 9; a += 10)
          for (let b = z - depth * 0.35 - 6; b < z + depth * 0.35 + 9; b += 10)
            covered.add(block(a, b));
      const elevation = ground ? ground(x, z) - 0.9 : -0.42;
      const base = off;
      let height = 0;
      for (let n = 0; n < points; n++, off++) {
        pos[off * 3] = short() / precision + centreX;
        pos[off * 3 + 1] = short() / precision + elevation;
        pos[off * 3 + 2] = short() / precision + centreZ;
        height = Math.max(height, pos[off * 3 + 1]! - elevation);
        style[off * 3] = shade;
        style[off * 3 + 1] = variant;
      }
      const heightRatio = Math.min(255, Math.round(height * 2));
      for (let j = base; j < off; j++) style[j * 3 + 2] = heightRatio;
    }
    const geometry = new T.BufferGeometry();
    geometry.setAttribute('position', new T.BufferAttribute(pos, 3));
    geometry.setAttribute('variation', new T.BufferAttribute(style, 3, true));
    geometry.computeVertexNormals();
    geometry.computeBoundingSphere();
    const mesh = new T.Mesh(geometry, material);
    if (small) {
      // Full geometry covers nearby streets. Distant blocks use only the large buildings.
      const lod = new T.LOD();
      lod.position.copy(geometry.boundingSphere!.center);
      mesh.position.copy(lod.position).negate();
      lod.addLevel(mesh, 0);
      const cutoff = ground ? (quality === 'fine' ? 6800 : 4900) : quality === 'fine' ? 4900 : 2700;
      lod.addLevel(new T.Group(), cutoff, 0.1);
      scene.add(lod);
    } else scene.add(mesh);
  }
  return (x, z) => covered.has(block(x, z));
}
