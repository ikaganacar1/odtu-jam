import * as T from './vendor/three.module.js';
import {GLTFLoader} from './vendor/GLTFLoader.js';
import {clone} from './vendor/SkeletonUtils.js';

const designs = [
  {model:'female-d', top:'#fbf8ee', pants:'#5599cf', shoe:'#fffdf5', sole:'#eae5dc', skin:'#5599cf', hair:'#e2c97b'},
  {model:'female-b', top:'#8b211b', pants:'#000000', shoe:'#000000', sole:'#100e10', skin:'#ddc497', hair:'#000000', flowers:'#cb6661'},
  {model:'male-d', top:'#64294a', pants:'#7a7d81', shoe:'#161519', sole:'#000000', skin:'#e2c9aa', hair:'#9b743e'},
  {model:'male-d', top:'#7c786f', pants:'#657585', shoe:'#161519', sole:'#000000', skin:'#ddc497', hair:'#221c10'},
  {model:'female-e', top:'#ad89bf', pants:'#58728b', shoe:'#060605', sole:'#161519', skin:'#ddc497', hair:'#312612'},
  {model:'male-f', top:'#ffa362', pants:'#97908b', shoe:'#000000', sole:'#161519', skin:'#ddc497', hair:'#292010', sleeve:'#261e18'},
];
const loader = new GLTFLoader();
const models = new Map();
const bead = new T.SphereGeometry(0.018, 8, 6);

const bob = new T.SphereGeometry(1, 12, 8);
const knit = new T.SphereGeometry(1, 24, 12, 0, Math.PI*2, 0, Math.PI/2);
const cuff = new T.CylinderGeometry(1, 0.98, 1, 28);
const skirt = new T.CylinderGeometry(0.143,0.188,0.13,24,1);
function makeClothCap() {
  // Sweep elliptical sections along a crown that rises, turns sideways and droops.
  const path = new T.CatmullRomCurve3([
    new T.Vector3(0,0,0),new T.Vector3(0,0.30,0),
    new T.Vector3(0.07,0.69,0),new T.Vector3(0.26,0.98,0),
    new T.Vector3(0.56,1.09,0),new T.Vector3(0.83,1.03,0),
    new T.Vector3(0.97,0.88,0),new T.Vector3(0.96,0.76,0),
  ]);
  const radii = [1,1.02,.94,.76,.57,.43,.31,.001];
  const radial=48, vertical=40;
  const geometry=new T.PlaneGeometry(1,1,radial,vertical);
  const positions=geometry.attributes.position;
  for(let row=0;row<=vertical;row++){
    const t=row/vertical;
    const center=path.getPoint(t), tangent=path.getTangent(t);
    const sample=t*(radii.length-1), index=Math.min(Math.floor(sample),radii.length-2);
    const u=sample-index, blend=u*u*(3-2*u);
    const radius=T.MathUtils.lerp(radii[index],radii[index+1],blend);
    for(let i=0;i<=radial;i++){
      const angle=i/radial*Math.PI*2;
      const across=Math.sin(angle)*radius;
      positions.setXYZ(row*(radial+1)+i,center.x+tangent.y*across,
        center.y-tangent.x*across*.70,Math.cos(angle)*radius);
    }
  }
  geometry.computeVertexNormals();
  const normal=geometry.attributes.normal;
  const seam=new T.Vector3();
  for(let row=0;row<=vertical;row++){
    const first=row*(radial+1),last=first+radial;
    seam.set(normal.getX(first)+normal.getX(last),normal.getY(first)+normal.getY(last),
      normal.getZ(first)+normal.getZ(last)).normalize();
    normal.setXYZ(first,seam.x,seam.y,seam.z);
    normal.setXYZ(last,seam.x,seam.y,seam.z);
  }
  return geometry;
}
const longHat = makeClothCap();
const glasses = new T.TorusGeometry(0.043, 0.006, 6, 12);

function decorate(model, id, team, paint) {
  const head = model.getObjectByName('head');
  const headMesh = model.getObjectByName('head-mesh');
  if (!head || !headMesh) return;
  const bounds = new T.Box3().setFromObject(headMesh, true);
  const center = bounds.getCenter(new T.Vector3());
  const size = bounds.getSize(new T.Vector3());
  const brim = bounds.max.y - 0.118;
  headMesh.userData.capCut = team ? brim - 0.013 : 10;
  function part(geometry, color, x, y, z, sx, sy, sz) {
    const mesh = new T.Mesh(geometry, paint(color));
    mesh.position.copy(head.worldToLocal(new T.Vector3(x,y,z)));
    mesh.scale.set(sx,sy,sz);
    head.add(mesh);
    // Fold the upper decorative locks into the cap while keeping the lower hair visible.
    if (team && y > brim - 0.056) {
      mesh.visible = false;
    }
    return mesh;
  }
  const design = designs[id];
  const hair = design.hair;
  const width = Math.min(size.x * 0.51, 0.24);
  const depth = Math.min(size.z * 0.49, 0.19);
  if ([0,1,4].includes(id)) {
    const length = id === 4 ? 0.21 : 0.17;
    part(bob, hair, center.x, bounds.min.y+0.10, center.z-depth*0.62, width, length, depth*0.75);
    for (const sign of [-1,1]) {
      for (let row=0; row<(id === 4 ? 3 : 2); row++) {
        part(bob,hair, center.x+sign*(width*0.78+row*0.009), center.y-row*0.069,
          center.z-depth*0.35, 0.070, id===4?0.067:0.089, 0.085);
      }
    }
  }
  if ([0,2,3,5].includes(id)) {
    const strands = id === 3 ? 2 : id === 5 ? 6 : 4;
    for (let i=0; i<strands; i++) {
      const x = (i-(strands-1)/2)*0.053;
      const height = id === 5 ? 0.052 : 0.035;
      const lock = part(bob,hair,center.x+x,bounds.max.y-0.045+0.024*Math.cos(i*0.8),
        center.z+depth*(0.55+0.19*Math.sin(i)),0.060,height,0.076);
      lock.rotation.z = id === 5 ? i*0.25 : -0.45;
    }
  }
  if (id === 2) {
    part(bob,hair,center.x,bounds.max.y-0.033,center.z-depth*0.08,width*0.70,0.053,depth*0.76);

  }
  if (id === 0) {
    for (const side of [-1,1]) {
      part(bob,hair,center.x+side*width*0.83,bounds.min.y-0.072,center.z-0.022,0.055,0.085,0.056);
    }
  }
  if (id === 4) {
    for (const x of [-0.125,-0.092]) {
      const clip = part(bob,'#e76ae1',center.x+x,bounds.max.y-0.084,center.z+depth*0.92,0.013,0.040,0.015);
      clip.rotation.z = 0.42;
    }
    for (const x of [-width,width]) {
      part(glasses,'#d5ab58',center.x+x*0.77,bounds.min.y+0.066,center.z+0.045,0.48,0.64,0.42);
    }
    const y=bounds.max.y-0.11, z=center.z+depth*0.93;
    for(let i=0;i<5;i++) {
      const angle=i*Math.PI*2/5;
      const point=part(bob,'#f0d482',center.x+0.13+Math.sin(angle)*0.011,y+Math.cos(angle)*0.011,z,0.007,0.017,0.007);
      point.rotation.z=-angle;
    }
  }
  if (!team && id !== 5 && id !== 2) {
    const cap = part(knit,hair,center.x,bounds.max.y-0.132,center.z-0.005,
      width*0.97,id===3?0.086:0.132,depth*0.98);
    cap.rotation.z = id === 3 ? 0 : -0.07;
  }
  function surfaceZ(x,y) {
    model.updateWorldMatrix(true,true);
    const ray = new T.Raycaster(new T.Vector3(x,y,bounds.max.z+1),new T.Vector3(0,0,-1));
    return ray.intersectObjects([headMesh,...head.children],false)[0]?.point.z ?? center.z+depth*0.68;
  }
  if (id === 1) {
    const placements = [[-0.119,0.75],[-0.043,0.85],[0.04,0.85],[0.119,0.75],[0.145,0.56]];
    for (const [x,h] of placements) {
      const y = bounds.min.y+size.y*h;
      const z = surfaceZ(center.x+x,y)+0.006;
      for (let i=0; i<5; i++) {
        const angle=i*Math.PI*2/5;
        part(bead,design.flowers,center.x+x+Math.cos(angle)*0.015,y+Math.sin(angle)*0.015,z,0.66,0.66,0.66);
      }
      part(bead,'#f6d396',center.x+x,y,z+0.009,0.49,0.49,0.49);
    }
  }
  if (id === 5) {
    for (const [x,y] of [[-0.105,0.018],[-0.035,0.033],[0.07,0.012]]) {
      const curl = part(glasses,'#a4a09b',center.x+x,bounds.max.y-0.055+y,
        surfaceZ(center.x+x,bounds.max.y-0.055+y)+0.003,0.44,0.36,0.58);
      curl.rotation.z = x*4;
    }
  }
  if (id === 2) {
    part(glasses,'#c7a45b',center.x+width*0.95,bounds.min.y+0.075,
      center.z+0.025,0.27,0.36,0.38).rotation.y = Math.PI/3;
  }
  const torso = model.getObjectByName('torso');
  const onTorso = (geometry,color,x,y,z,sx,sy,sz) => {
    const mesh = new T.Mesh(geometry,paint(color));
    mesh.position.copy(torso.worldToLocal(new T.Vector3(x,y,z)));
    mesh.scale.set(sx,sy,sz);
    torso.add(mesh);
    return mesh;
  };
  if (id === 0 || id === 1) {
    onTorso(skirt,id===0?'#fbf8ee':'#141216',0,0.139,-0.016,1.08,1,0.79);
  }
  if (id === 0) {
    for (const x of [-0.069,0.069]) {
      onTorso(bob,'#fbf8ee',x,0.345,0.058,0.045,0.063,0.033);
    }
    for (const name of ['leg-left','leg-right']) {
      const leg = model.getObjectByName(name);
      const heel = new T.Mesh(bob,paint('#fffdf5'));
      heel.position.set(0,-0.157,-0.028);
      heel.scale.set(0.040,0.014,0.036);
      leg.add(heel);
    }
  }
  if (id === 1) {
    const chain = onTorso(glasses,'#151318',0,0.323,0.105,1.31,0.49,0.48);
    chain.rotation.x = -0.23;
    onTorso(bob,'#151318',0,0.306,0.113,0.012,0.012,0.006);
  }
  if (id === 2) {
    const arm = model.getObjectByName('arm-right');
    for (let i=0;i<7;i++) {
      const ink = new T.Mesh(bob,paint('#65534d'));
      ink.position.set(-0.15 - (i%3)*0.021, (i%2)*0.017-0.008, 0.043);
      ink.scale.set(0.017,0.006,0.003);
      ink.rotation.z = (i%3-1)*0.66;
      arm.add(ink);
    }
  }
  if (team) {
    const y = brim;
    const z = center.z - 0.015;
    const capWidth = (Math.max(width,size.x*0.54)+0.014)*0.86;
    const capDepth = (Math.max(depth,size.z*0.56)+0.025)*0.87;
    const cap = part(longHat,team,center.x,y,z,capWidth,0.205,capDepth);
    cap.visible = true;
    cap.material = cap.material.clone();
    cap.material.side = T.DoubleSide;
    cap.material.onBeforeCompile = paint(team).onBeforeCompile;
    const hem = new T.Color(team).multiplyScalar(.83);
    part(cuff,'#'+hem.getHexString(),center.x,y+0.002,z,capWidth*1.012,0.037,capDepth*1.012).visible = true;
  }
}

function applyBodyPalette(mesh, design, id) {
  const source = mesh.geometry;
  const indexed = source.clone();
  // These two Kenney outfits ship with a separate buckle in front of the waist.
  // Remove its triangles before converting to vertex colors; the leg mesh is untouched.
  const buckle = id === 4 ? [0.1612,0.2298,0.0703,0.1005]
    : id === 5 ? [0.1662,0.2348,0.0753,0.1255] : null;
  if (buckle && indexed.index) {
    const {position} = indexed.attributes;
    const keep = [];
    for (let i = 0; i < indexed.index.count; i += 3) {
      const triangle = [indexed.index.getX(i),indexed.index.getX(i+1),indexed.index.getX(i+2)];
      const isBuckle = triangle.every(v => Math.abs(position.getX(v)) < 0.0351 &&
        position.getY(v) >= buckle[0] && position.getY(v) <= buckle[1] &&
        position.getZ(v) >= buckle[2] && position.getZ(v) <= buckle[3]);
      if (!isBuckle) keep.push(...triangle);
    }
    indexed.setIndex(keep);
  }
  const geometry = indexed.index ? indexed.toNonIndexed() : indexed;
  const {position, skinIndex, skinWeight} = geometry.attributes;
  const colors = new Float32Array(position.count * 3);
  const waistBlend = new Float32Array(position.count);
  const color = new T.Color();
  for (let i = 0; i < position.count; i += 3) {
    const y = (position.getY(i)+position.getY(i+1)+position.getY(i+2))/3;
    const x = (position.getX(i)+position.getX(i+1)+position.getX(i+2))/3;
    const z = (position.getZ(i)+position.getZ(i+1)+position.getZ(i+2))/3;
    let arm = 0;
    for (let vertex=i; vertex<i+3; vertex++) {
      for (let influence=0; influence<4; influence++) {
        const joint = skinIndex.getComponent(vertex,influence);
        if (joint === 4 || joint === 5) arm += skinWeight.getComponent(vertex,influence);
      }
    }
    let swatch = design.top;
    if (arm > 1.5) {
      swatch = Math.abs(x) > 0.32 || (id === 2 && Math.abs(x) > 0.235) ? design.skin
        : id === 0 ? design.skin
        : id === 5 && Math.abs(x) > 0.245 ? design.sleeve : design.top;
    } else if (y < 0.026) swatch = design.sole;
    else if (y < 0.082) swatch = design.shoe;
    if (arm <= 1.5 && y >= 0.082) {
      waistBlend.fill(1,i,i+3);
    }
    if (id === 0 && arm < 1.5 && y > 0.285 && Math.abs(x) < 0.035 && z > 0.03) swatch = design.skin;
    if (id === 3 && z > 0.064 && y > 0.27 && Math.abs(x) > 0.023 && Math.abs(x) < 0.058) swatch = '#44413c';
    color.set(swatch);
    for (let v=i; v<i+3; v++) color.toArray(colors, v*3);
  }
  geometry.setAttribute('color', new T.BufferAttribute(colors,3));
  geometry.setAttribute('waistBlend',new T.BufferAttribute(waistBlend,1));
  mesh.geometry = geometry;
  mesh.material = new T.MeshStandardMaterial({vertexColors:true, roughness:0.9});
  mesh.userData.waist = {line:id===0?0.135:0.204, color:design.pants};
}

function recolorFace(mesh, design, id) {
  const material = mesh.material.clone();
  const map = material.map;
  const image = map.image;
  const canvas = document.createElement('canvas');
  canvas.width = image.width;
  canvas.height = image.height;
  const context = canvas.getContext('2d', {willReadFrequently:true});
  context.drawImage(image,0,0);
  const pixels = context.getImageData(0,0,canvas.width,canvas.height);
  const rgb = hex => hex.slice(1).match(/../g).map(channel => parseInt(channel,16));
  const hair = rgb(design.hair), skin = rgb(design.skin);
  for (let i=0; i<pixels.data.length; i+=4) {
    const [r,g,b] = pixels.data.subarray(i,i+3);
    const warm = r > 105 && r > g * 1.13 && g > b * 1.04;
    const darkHair = (id === 4 || id === 5) && r >= 42 && r <= 85 && Math.abs(r-g)<5 && b-r<16;
    if (!warm && !darkHair) continue;
    const isHair = darkHair || (id !== 4 && id !== 5 && g/r < 0.638);
    const target = isHair ? hair : skin;
    const shade = darkHair ? r/68 : T.MathUtils.clamp(r/(isHair ? 222 : 235),0.80,1.10);
    for (let c=0;c<3;c++) pixels.data[i+c] = target[c]*shade;
  }
  context.putImageData(pixels,0,0);
  material.map = new T.CanvasTexture(canvas);
  material.map.flipY = false;
  material.map.colorSpace = map.colorSpace;
  material.map.minFilter = map.minFilter;
  material.map.magFilter = map.magFilter;
  mesh.material = material;
}

function paintFace(mesh, id, shader) {
  const bounds = new T.Box3().setFromBufferAttribute(mesh.geometry.attributes.position);
  const center = bounds.getCenter(new T.Vector3());
  shader.uniforms.capCut = {value:mesh.userData.capCut ?? 10};
  shader.uniforms.faceCenter = {value:new T.Vector3(center.x,bounds.min.y+0.137,center.z)};
  shader.uniforms.faceInk = {value:new T.Color(id === 2 ? '#286cab' : '#131116')};
  shader.uniforms.faceSkin = {value:new T.Color(designs[id].skin)};
  shader.uniforms.faceStyle = {value:id};
  shader.vertexShader = 'varying vec3 faceRest; varying vec3 faceNormal;\n' + shader.vertexShader.replace(
    '#include <begin_vertex>','#include <begin_vertex>\nfaceRest=position; faceNormal=normal;'
  );
  shader.fragmentShader = `
    varying vec3 faceRest; varying vec3 faceNormal;
    uniform vec3 faceCenter; uniform vec3 faceInk; uniform vec3 faceSkin; uniform float faceStyle; uniform float capCut;
  ` + shader.fragmentShader.replace('#include <map_fragment>',`#include <map_fragment>
    if (faceRest.y > capCut) discard;
    vec3 faceOffset = faceRest-faceCenter;
    vec2 p = faceOffset.xy;
    if (faceOffset.z > 0.041 && faceNormal.z > 0.42 && abs(p.x)<0.153 && p.y>-0.098 && p.y<0.076) {
      float edge = (1.0-smoothstep(0.135,0.152,abs(p.x)))
        * smoothstep(-0.098,-0.083,p.y) * (1.0-smoothstep(0.066,0.076,p.y));
      diffuseColor.rgb = mix(diffuseColor.rgb,faceSkin,edge);
      float dx=abs(p.x)-0.068;
      float eyeY=0.027 + 0.003*cos(faceStyle*1.9);
      float eye = 1.0-smoothstep(.89,1.04,length(vec2(dx/(.016+.002*sin(faceStyle)),(p.y-eyeY)/.017)));
      float width=.043 + .006*sin(faceStyle*1.8);
      float curve=-.054 + (0.009 + .003*cos(faceStyle*2.1))*pow(abs(p.x)/width,2.0);
      float smile=(1.0-smoothstep(.003,.006,abs(p.y-curve)))*(1.0-smoothstep(width-.006,width,abs(p.x)));
      diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.009,.007,.008),smile);
      diffuseColor.rgb=mix(diffuseColor.rgb,faceInk,eye);
      if (faceStyle==1.0 || faceStyle==4.0) {
        float rim=1.0-smoothstep(.073,.13,abs(length(vec2(dx/.048,(p.y-eyeY)/.030))-1.0));
        float bridge=(1.0-smoothstep(.016,.021,abs(p.x)))*(1.0-smoothstep(.003,.005,abs(p.y-eyeY)));
        diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.007,.006,.007),max(rim,bridge));
      }
    }`);
}

function paintWaist(mesh, shader) {
  shader.uniforms.waistLine = {value:mesh.userData.waist.line};
  shader.uniforms.trouserColor = {value:new T.Color(mesh.userData.waist.color)};
  shader.vertexShader = 'attribute float waistBlend; varying vec2 waistData;\n' + shader.vertexShader.replace(
    '#include <begin_vertex>','#include <begin_vertex>\nwaistData=vec2(position.y,waistBlend);'
  );
  shader.fragmentShader = 'uniform float waistLine; uniform vec3 trouserColor; varying vec2 waistData;\n' +
    shader.fragmentShader.replace('#include <color_fragment>',`#include <color_fragment>
      if (waistData.y>.99 && waistData.x<waistLine) diffuseColor.rgb=trouserColor;
    `);
}

function loadDesign(id) {
  if (!models.has(id)) {
    const design = designs[id];
    models.set(id, loader.loadAsync(new URL('./art/kenney/' + design.model + '.glb', import.meta.url).href)
      .then(asset => {
        const body = asset.scene.getObjectByName('body-mesh');
        applyBodyPalette(body, design, id);
        recolorFace(asset.scene.getObjectByName('head-mesh'), design, id);
        return asset;
      }));
  }
  return models.get(id);
}

export function characterModel(id, paint, onReady, team) {
  const group = new T.Group();
  let mixer, rightHand, leftHand, rightGrip, leftGrip;
  const otherHand = new T.Vector3();
  let carryWeight = 0;
  group.userData.handPosition = target => {
    if (!rightHand || !leftHand) return null;
    rightHand.localToWorld(target.set(-0.265,0,0));
    leftHand.localToWorld(otherHand.set(0.265,0,0));
    return target.lerp(otherHand,.5);
  };
  let idle, walk, sprint;
  group.userData.animate = (dt, speed, dash, carrying = false) => {
    if (!mixer) return;
    const moving = T.MathUtils.smoothstep(speed, 0.08, 0.9);
    const fast = dash ? 1 : T.MathUtils.smoothstep(speed, 4.6, 7.3);
    idle.weight = T.MathUtils.damp(idle.weight, (1-moving)*(1-fast), 13, dt);
    walk.weight = T.MathUtils.damp(walk.weight, moving*(1-fast), 13, dt);
    sprint.weight = 1 - idle.weight - walk.weight;
    walk.timeScale = T.MathUtils.clamp(speed / 3.8, 0.5, 1.4);
    mixer.update(dt);
    carryWeight = T.MathUtils.damp(carryWeight, carrying ? 1 : 0, 20, dt);
    if (rightGrip && rightHand) rightHand.quaternion.slerp(rightGrip,carryWeight);
    if (leftGrip && leftHand) leftHand.quaternion.slerp(leftGrip,carryWeight);
  };
  loadDesign(id).then(asset => {
    const model = clone(asset.scene);
    const bounds = new T.Box3().setFromObject(model, true);
    const scale = 2.72 / (bounds.max.y - bounds.min.y);
    decorate(model, id, team, paint);
    model.scale.setScalar(scale);
    model.position.y = -bounds.min.y * scale;
    model.rotation.y = Math.PI;
    model.traverse(part => {
      if (!part.isMesh) return;
      const arenaPaint = paint('#ffffff').onBeforeCompile;
      if (part.name === 'head-mesh') part.material = part.material.clone();
      if (part.name === 'head-mesh' || part.userData.waist) {
        part.material.onBeforeCompile = shader => {
          arenaPaint(shader);
          if (part.name === 'head-mesh') paintFace(part,id,shader);
          else paintWaist(part,shader);
        };
        part.material.customProgramCacheKey = () => part.name === 'head-mesh' ? 'character-face' : 'character-waist';
      } else {
        part.material.onBeforeCompile = arenaPaint;
      }
      part.frustumCulled = false;
    });
    group.add(model);
    rightHand=model.getObjectByName('arm-right');
    leftHand=model.getObjectByName('arm-left');
    const tracks=T.AnimationClip.findByName(asset.animations,'holding-both')?.tracks ?? [];
    const pose=name=>{
      const track=tracks.find(item=>item.name===name+'.quaternion');
      return track ? new T.Quaternion().fromArray(track.values) : null;
    };
    rightGrip=pose('arm-right');
    leftGrip=pose('arm-left');
    mixer = new T.AnimationMixer(model);
    idle = mixer.clipAction(T.AnimationClip.findByName(asset.animations, 'idle')).play();
    walk = mixer.clipAction(T.AnimationClip.findByName(asset.animations, 'walk')).play();
    sprint = mixer.clipAction(T.AnimationClip.findByName(asset.animations, 'sprint')).play();
    walk.weight = sprint.weight = 0;
    mixer.update(0);
    onReady();
  }).catch(error => console.warn('Kenney character could not load', error));
  return group;
}
