import * as T from 'three';
import { seeded } from './geometry';
import { distance, lerp, type XY } from './itami';

// Use the same UV and PBR maps on both sides of the turf outline. An
// irregular mesh skirt fades the field back into the surveyed imagery.
export function verge(
  scene: T.Scene,
  points: XY[],
  grass: T.MeshStandardMaterial,
  repeat: number,
): void {
  const random = seeded(451);
  const normal = (a: XY, b: XY): XY => [
    (b[1] - a[1]) / distance(a, b),
    (a[0] - b[0]) / distance(a, b),
  ];
  const offsets = points.map((v, i): XY => {
    const a = normal(points[(i + points.length - 1) % points.length]!, v),
      b = normal(v, points[(i + 1) % points.length]!);
    const k = Math.max(0.45, 1 + a[0] * b[0] + a[1] * b[1]);
    return [(a[0] + b[0]) / k, (a[1] + b[1]) / k];
  });
  const vertices: number[] = [],
    colors: number[] = [],
    uv: number[] = [],
    triangles: number[] = [];
  for (let i = 0; i < points.length; i++) {
    const j = (i + 1) % points.length,
      a = points[i]!,
      b = points[j]!;
    const steps = Math.ceil(distance(a, b) / 13);
    for (let n = 0; n < steps; n++) {
      const [x, z] = lerp(a, b, n / steps);
      const [vx, vz] = lerp(offsets[i]!, offsets[j]!, n / steps);
      const d = 19 + random() * 17;
      for (const k of [0, 0.34, 1]) {
        const u = x + vx * d * k,
          v = z + vz * d * k;
        vertices.push(u, -0.26, v);
        uv.push(u / repeat, v / repeat);
        colors.push(1, 1, 1, k === 0 ? 1 : k === 1 ? 0 : 0.47 + random() * 0.31);
      }
    }
  }
  const count = vertices.length / 3;
  for (let i = 0; i < count; i += 3) {
    const j = (i + 3) % count;
    for (let n = 0; n < 2; n++)
      triangles.push(i + n, j + n, i + n + 1, i + n + 1, j + n, j + n + 1);
  }
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(vertices, 3));
  g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
  g.setAttribute('color', new T.Float32BufferAttribute(colors, 4));
  g.setIndex(triangles);
  g.computeVertexNormals();
  const mat = grass.clone();
  mat.vertexColors = mat.transparent = true;
  mat.depthWrite = false;
  mat.onBeforeCompile = (shader, renderer) => grass.onBeforeCompile(shader, renderer);
  const mesh = new T.Mesh(g, mat);
  mesh.receiveShadow = true;
  mesh.renderOrder = -2;
  scene.add(mesh);
}

export function turfDetail(mat: T.MeshStandardMaterial): void {
  mat.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <map_fragment>',
      `
     #include <map_fragment>
     vec2 bed=vMapUv;
     vec3 varied=texture2D(map,mat2(.223,.171,-.171,.223)*bed).rgb;
     float byGround=dot(varied,vec3(.2,.7,.1));
     float cut=.5+.5*sin(47.*bed.y+.17*sin(bed.x*1.3));
     float dry=smoothstep(.075,.31,byGround);
     diffuseColor.rgb*=mix(vec3(.94,.98,.95),vec3(1.27,1.13,1.09),dry)*(.883+cut*.079);
    `,
    );
  };
}

// Recessed interior details are projected behind the glazing in its own
// vertical plane, giving the gallery some depth as the camera travels past.
export function curtainWall(evening: boolean): T.MeshStandardMaterial {
  const mat = new T.MeshStandardMaterial({
    roughness: 0.185,
    metalness: 0.39,
    envMapIntensity: 1.58,
  });
  mat.customProgramCacheKey = () => (evening ? 'glass-evening' : 'glass-day');
  mat.onBeforeCompile = (shader) => {
    const vary = 'varying vec3 wallPos; varying vec3 faceDir;\n';
    shader.vertexShader =
      vary +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        `
       #include <begin_vertex>
       wallPos=(modelMatrix*instanceMatrix*vec4(position,1.)).xyz;
       faceDir=normalize(mat3(modelMatrix)*mat3(instanceMatrix)*normal);
    `,
      );
    shader.fragmentShader =
      vary +
      shader.fragmentShader.replace(
        '#include <color_fragment>',
        `
      #include <color_fragment>
      vec3 viewVec=normalize(cameraPosition-wallPos);
      vec2 tangentDir=normalize(vec2(-faceDir.z,faceDir.x)+.0001);
      vec2 exterior=vec2(dot(tangentDir,wallPos.xz),wallPos.y-5.55);
      float cosine=max(.21,abs(dot(viewVec,faceDir)));
      vec2 ray=vec2(dot(tangentDir,viewVec.xz),viewVec.y)/cosine;
      vec2 room=exterior-2.85*ray;
      vec2 paneUV=vec2(exterior.x/2.86,exterior.y/4.22);
      vec2 bay=floor(paneUV);
      float tint=fract(sin(dot(bay,vec2(32.51,17.33)))*2587.);
      float warmth=smoothstep(.23,.76,fract(sin(dot(floor(bay/vec2(4.,1.)),vec2(10.33,66.1)))*238.));
      float visible=1.-smoothstep(.18,.85,max(fwidth(room).x,fwidth(room).y));
      vec2 interior=fract(room/vec2(4.3,4.22));
      float lamp=step(.19,interior.x)*step(interior.x,.78)*smoothstep(.812,.84,interior.y)*(1.-smoothstep(.872,.906,interior.y));
      float upright=step(.934,interior.x);
      float blind=step(.81,tint)*smoothstep(.52,.59,fract(paneUV.y));
      float shade=.77+.33*tint+.19*warmth-.13*upright*visible;
      diffuseColor.rgb*=shade;
      diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.52,.46,.37),blind*.22);
      float light=${evening ? '1.' : '0.046'};
      float desks=smoothstep(.08,.22,interior.y)*(1.-smoothstep(.51,.76,interior.y));
      diffuseColor.rgb+=vec3(.86,.64,.36)*light*(.025+warmth*.28)*(.23+desks)*cosine;
      diffuseColor.rgb+=vec3(1.1,.933,.642)*(.11+light*1.38)*warmth*lamp*visible;
    `,
      );
  };
  return mat;
}

export function galleryRoof(): T.MeshStandardMaterial {
  const map = new T.TextureLoader().load('./environment/concrete_floor_02_diff.jpg');
  map.wrapS = map.wrapT = T.RepeatWrapping;
  map.anisotropy = 4;
  map.colorSpace = T.SRGBColorSpace;
  const mat = new T.MeshStandardMaterial({ map, roughness: 0.81 });
  mat.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <map_fragment>',
      `
      #include <map_fragment>
      vec2 bay=vMapUv*vec2(8.,1.8);
      vec2 f=fract(bay);
      float seam=min(f.x,f.y);
      float rib=1.-smoothstep(.005,.017+min(.12,fwidth(seam)),seam);
      float patina=fract(sin(dot(floor(bay),vec2(22.175,45.98)))*1286.);
      float age=dot(diffuseColor.rgb,vec3(.21,.715,.075));
      diffuseColor.rgb=(vec3(.211,.222,.227)+age*.33)*(1.+patina*.085-.23*rib);
    `,
    );
  };
  return mat;
}
