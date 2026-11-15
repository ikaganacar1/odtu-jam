import {makeWildlife} from './insects.js?v=2';
import {GLTFLoader} from './vendor/GLTFLoader.js';
import * as T from './vendor/three.module.js';
import {characterModel} from './character-kenney.js?v=18';
import {loadArtwork, loadBush} from './illustrated-models.js?v=4';

const C = CONSTANTS;
const scale = 0.05;

const canvas = document.getElementById('world');
const scene = new T.Scene();
scene.background = new T.Color('#b7e2c0');
const camera = new T.PerspectiveCamera(50, 1, 0.1, 1000);

const target = new T.Vector3();
const blind = { value: new T.Vector3(0, 0, -1000) };
scene.add(new T.HemisphereLight('#fff3d2', '#507653', 2.4));
const sun = new T.DirectionalLight('#fff0ca', 2.1);
sun.position.set(-15, 25, -10);
scene.add(sun);

function mat(color) {
  const material = new T.MeshStandardMaterial({ color, roughness: 0.84 });
  material.onBeforeCompile = shader => {
    shader.uniforms.blindCenter = blind;
    shader.vertexShader = 'varying vec2 arenaXZ;\n' + shader.vertexShader.replace(
      '#include <project_vertex>', '#include <project_vertex>\nvec4 arenaPosition = vec4(transformed, 1.0);\n#ifdef USE_INSTANCING\narenaPosition = instanceMatrix * arenaPosition;\n#endif\narenaXZ = (modelMatrix * arenaPosition).xz;'
    );
    shader.fragmentShader = 'varying vec2 arenaXZ; uniform vec3 blindCenter;\n' +
      shader.fragmentShader.replace('#include <dithering_fragment>',
        '#include <dithering_fragment>\nif (blindCenter.z > 0.0) gl_FragColor.rgb *= 1.0 - smoothstep(blindCenter.z * 0.77, blindCenter.z, distance(arenaXZ, blindCenter.xy));'
      );
  };
  return material;
}

const colors = new Map();
function paint(color) {
  if (!colors.has(color)) colors.set(color, mat(color));
  return colors.get(color);
}

const sphere = new T.SphereGeometry(1, 12, 9);
const box = new T.BoxGeometry(1, 1, 1);
const cylinder = new T.CylinderGeometry(1, 1, 1, 16);
const ring = new T.RingGeometry(0.93, 1, 128);
const disk = new T.CircleGeometry(1, 20);

function mesh(parent, geometry, color, x, y, z, sx, sy, sz) {
  const object = new T.Mesh(geometry, paint(color));
  object.position.set(x, y, z);
  object.scale.set(sx, sy, sz);
  parent.add(object);
  return object;
}

function mushroom(parent) {
  const root = new T.Group();
  parent.add(root);
  const model = new T.Mesh();
  model.scale.setScalar(1.45);
  root.add(model);
  return { root, setType(type) {
    root.visible = Boolean(type);
    if (!type) return;
    const {geometry, material} = loadArtwork(type, paint);
    model.geometry = geometry;
    model.material = material;
  }};
}

const auraCanvas = document.createElement('canvas');
auraCanvas.width = auraCanvas.height = 128;
const auraContext = auraCanvas.getContext('2d');
const gradient = auraContext.createRadialGradient(64, 64, 0, 64, 64, 64);
gradient.addColorStop(0, 'rgba(255,211,60,0)');
gradient.addColorStop(0.44,'rgba(255,211,60,0)');
gradient.addColorStop(0.57,'rgba(255,216,68,.68)');
gradient.addColorStop(0.72,'rgba(255,200,46,.34)');
gradient.addColorStop(1, 'rgba(255,231,132,0)');
auraContext.fillStyle=gradient;
auraContext.fillRect(0,0,128,128);
const auraTexture=new T.CanvasTexture(auraCanvas);
auraTexture.colorSpace=T.SRGBColorSpace;
const auraMaterial=new T.SpriteMaterial({map:auraTexture,transparent:true,depthWrite:false,opacity:.83});

function baseBoundary(root,color,radius=C.CRATE_RADIUS*scale,opacity=1) {
  const geometry=new T.BufferGeometry(), vertices=[],uv=[],indices=[];
  const segments=96, band=.46;
  for(let i=0;i<=segments;i++){
    const angle=i/segments*Math.PI*2;
    for(const [j,offset] of [[0,-band],[1,0],[2,band]]){
      const x=Math.cos(angle)*(radius+offset),z=Math.sin(angle)*(radius+offset);
      const world=root.localToWorld(new T.Vector3(x,0,z));
      vertices.push(x,groundHeight(world.x,world.z)-root.position.y+.05,z);
      uv.push(i/segments,j/2);
    }
    if(i>0) for(let j=0;j<2;j++){
      const k=i*3+j;
      indices.push(k-3,k,k-2,k-2,k,k+1);
    }
  }
  geometry.setAttribute('position',new T.Float32BufferAttribute(vertices,3));
  geometry.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
  geometry.setIndex(indices);
  const material=new T.ShaderMaterial({
    transparent:true,depthWrite:false,side:T.DoubleSide,
    uniforms:{tint:{value:new T.Color(color).lerp(new T.Color('#f2edc9'),.52)},pulse:{value:0},opacity:{value:opacity}},
    vertexShader:'varying vec2 markerUv; void main(){ markerUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }',
    fragmentShader:`varying vec2 markerUv; uniform vec3 tint; uniform float pulse; uniform float opacity;
      void main(){
        float d=abs(markerUv.y-.5)*2.0;
        float soft=pow(1.0-d,2.4);
        float stitch=smoothstep(.12,.27,fract(markerUv.x*28.0))*(1.0-smoothstep(.66,.90,fract(markerUv.x*28.0)));
        float center=1.0-smoothstep(.035,.20,d);
        gl_FragColor=vec4(tint,(soft*.20+center*stitch*.36)*(1.0+pulse*.55)*opacity);
        #include <colorspace_fragment>
      }`
  });
  const rim=new T.Mesh(geometry,material);
  root.add(rim);
  return rim;
}

function groundRing(parent, radius, color) {
  const object = mesh(parent, ring, color, 0, 0.035, 0, radius, radius, 1);
  object.rotation.x = -Math.PI / 2;
  return object;
}

const landscape = new T.Group();
scene.add(landscape);
let mapRadius;
const flowerAssets = Promise.all(['purplea','redb','yellowa'].map(name =>
  new GLTFLoader().loadAsync(new URL('./art/flowers/flower-'+name+'.glb',import.meta.url).href)
)).catch(error => {console.warn('Flower assets could not load',error);return null;});
let flowerGeneration=0;
let wildlifeGeneration=0, wildlife;
function resetWildlife(radius){
  const generation=++wildlifeGeneration;
  if(wildlife)scene.remove(wildlife);
  wildlife=null;
  if(!radius)return;
  const highest=groundHeight(-.34*radius,-.44*radius);
  makeWildlife(radius,highest).then(group=>{
    if(generation!==wildlifeGeneration)return;
    wildlife=group;scene.add(group);
  }).catch(error=>console.warn('Wildlife could not load',error));
}
const sightRay=new T.Ray(), sightHit=new T.Vector3(), eyeCenter=new T.Vector3();
function fadeBlockingTents(camera,avatar,dt){
  if(avatar)eyeCenter.copy(avatar.position).add(new T.Vector3(0,1.4,0));
  for(const item of crates.values()){
    const tent=item.root.userData.tent;
    if(!tent)continue;
    let blocks=false;
    if(avatar){
      sightRay.origin.copy(camera.position);
      sightRay.direction.copy(eyeCenter).sub(camera.position).normalize();
      const hit=sightRay.intersectBox(tent.userData.sightBounds,sightHit);
      blocks=Boolean(hit && hit.distanceToSquared(camera.position)<eyeCenter.distanceToSquared(camera.position));
    }
    const alpha=T.MathUtils.damp(tent.userData.alpha??1,blocks?.075:1,25,dt);
    tent.userData.alpha=alpha;
    tent.traverse(part=>{if(part.isMesh){part.material.opacity=alpha;part.material.depthWrite=alpha>.97;}});
  }
}

function scatterFlowers(state) {
  const generation=++flowerGeneration;
  flowerAssets.then(assets => {
    if(!assets||generation!==flowerGeneration)return;
    const transform=new T.Object3D();
    let seed=state.mapRadius|0;
    const random=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;};
    assets.forEach(asset=>{
      const model=asset.scene;
      model.updateMatrixWorld(true);
      const bounds=new T.Box3().setFromObject(model,true);
      const height=bounds.max.y-bounds.min.y;
      const locations=[];
      for(let i=0;i<90&&locations.length<20;i++){
        const angle=random()*Math.PI*2;
        const r=Math.sqrt(random())*state.mapRadius*.88;
        const x=Math.cos(angle)*r,z=Math.sin(angle)*r;
        if(r<250||[...state.crates,...terrain.bushes,...terrain.muds].some(o=>Math.hypot(o.x-x,o.y-z)<(o.r||C.CRATE_RADIUS)+45))continue;
        locations.push([x*scale,z*scale,random()*Math.PI*2,(.16+random()*.16)/height]);
      }
      model.traverse(part=>{
        if(!part.isMesh)return;
        const geometry=part.geometry.clone().applyMatrix4(part.matrixWorld);
        geometry.translate(0,-bounds.min.y,0);
        const material=part.material.clone();
        material.onBeforeCompile=paint('#ffffff').onBeforeCompile;
        const batch=new T.InstancedMesh(geometry,material,locations.length);
        batch.userData.disposeGeometry=batch.userData.disposeMaterial=true;
        locations.forEach(([x,z,yaw,unit],i)=>{
          transform.position.set(x,groundHeight(x,z),z);
          transform.rotation.y=yaw;transform.scale.setScalar(unit);transform.updateMatrix();
          batch.setMatrixAt(i,transform.matrix);
        });
        landscape.add(batch);
      });
    });
  });
}

function scenery(radius) {
  for (const object of landscape.children) {
    if (object.isInstancedMesh) object.dispose();
    if (object.userData.disposeGeometry) object.geometry.dispose();
    if (object.userData.disposeMaterial) object.material.dispose();
  }
  landscape.clear();
  mapRadius = radius;
  const fieldSize = 2100;
  const size = radius * 2 + 80;
  const edge = size / 2, outer = fieldSize / 2;
  const distant = new T.Shape();
  distant.moveTo(-outer, -outer);
  distant.lineTo(outer, -outer);
  distant.lineTo(outer, outer);
  distant.lineTo(-outer, outer);
  distant.closePath();
  const opening = new T.Path();
  opening.moveTo(-edge, -edge);
  opening.lineTo(-edge, edge);
  opening.lineTo(edge, edge);
  opening.lineTo(edge, -edge);
  opening.closePath();
  distant.holes.push(opening);
  const surround = new T.ShapeGeometry(distant);
  surround.rotateX(-Math.PI / 2);
  const surroundPositions = surround.attributes.position;
  for (let i = 0; i < surroundPositions.count; i++) {
    surround.attributes.uv.setXY(i, 0.5 + surroundPositions.getX(i) / fieldSize,
      0.5 - surroundPositions.getZ(i) / fieldSize);
  }
  const floor = new T.Mesh(surround, fieldMaterial);
  floor.userData.disposeGeometry = true;
  landscape.add(floor);
  const terrain = new T.PlaneGeometry(size, size, 160, 160);
  terrain.rotateX(-Math.PI / 2);
  const vertices = terrain.attributes.position, uv = terrain.attributes.uv;
  for (let i = 0; i < vertices.count; i++) {
    const x = vertices.getX(i), z = vertices.getZ(i);
    vertices.setY(i, groundHeight(x, z));
    uv.setXY(i, 0.5 + x / fieldSize, 0.5 - z / fieldSize);
  }
  terrain.computeVertexNormals();
  const surface = new T.Mesh(terrain, fieldMaterial);
  surface.userData.disposeGeometry = true;
  landscape.add(surface);
  fieldTexture.repeat.setScalar(12 * fieldSize / (2 * radius));

  addTreeBorder(radius);
  landscape.add(makeGrass(radius));
}

const crownGeometry = new T.SphereGeometry(1, 20, 14);
const crownVertices = crownGeometry.attributes.position;
for (let i = 0; i < crownVertices.count; i++) {
  const x = crownVertices.getX(i), y = crownVertices.getY(i), z = crownVertices.getZ(i);
  const bulge = 1 + 0.065 * Math.sin(x * 9 + y * 4) * Math.cos(z * 8 - y * 4);
  crownVertices.setXYZ(i, x * bulge, y * bulge, z * bulge);
}
crownGeometry.computeVertexNormals();
const trunkGeometry = new T.CylinderGeometry(0.46, 1, 1, 10);

function treeMaterial(part, tint) {
  const base = paint(tint);
  const material = base.clone();
  material.onBeforeCompile = base.onBeforeCompile;
  material.map = new T.TextureLoader().load(new URL('./art/tree-' + part + '.webp', import.meta.url).href);
  material.map.colorSpace = T.SRGBColorSpace;
  material.map.anisotropy = 4;
  return material;
}
const crownMaterial = treeMaterial('crown', '#dce5cd');
const trunkMaterial = treeMaterial('bark', '#d0bfaa');

function addTreeBorder(radius) {
  const count = Math.ceil(2 * Math.PI * (radius + 11) / 5.2);
  const crowns = new T.InstancedMesh(crownGeometry, crownMaterial, count * 2);
  const trunks = new T.InstancedMesh(trunkGeometry, trunkMaterial, count * 2);
  const transform = new T.Object3D();
  for (let row = 0; row < 2; row++) {
    const edge = radius + 3.5 + row * 8.2;
    for (let i = 0; i < count; i++) {
      const angle = (i + row * 0.5) / count * Math.PI * 2;
      const height = 15.5 + row * 5 + Math.sin(i * 2.4) * 1.4;
      const x = Math.cos(angle) * edge, z = Math.sin(angle) * edge;
      const index = row * count + i;
      transform.rotation.y = angle;
      transform.position.set(x, groundHeight(x, z) + height * 0.25, z);
      transform.scale.set(height * 0.052, height * 0.50, height * 0.052);
      transform.updateMatrix();
      trunks.setMatrixAt(index, transform.matrix);
      transform.position.y = groundHeight(x, z) + height * 0.67;
      transform.scale.set(height * 0.37, height * 0.36, height * 0.32);
      transform.updateMatrix();
      crowns.setMatrixAt(index, transform.matrix);
    }
  }
  for (const mesh of [trunks, crowns]) {
    mesh.computeBoundingSphere();
    landscape.add(mesh);
  }
}

const windGeometry = (() => {
  const points = [new T.Vector3(-1.1, 0.04, 0.1), new T.Vector3(-0.65, 0.025, 0.04)];
  for (let i = 0; i <= 22; i++) {
    const t = i / 22;
    const angle = -Math.PI / 2 + t * Math.PI * 2.05;
    const radius = 0.34 * (1 - t * 0.9);
    points.push(new T.Vector3(-0.22 + Math.cos(angle) * radius, 0, 0.34 + Math.sin(angle) * radius));
  }
  return new T.TubeGeometry(new T.CatmullRomCurve3(points), 30, 0.022, 5);
})();

function makeGrass(radius) {
  let seed = 48271;
  const random = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  const positions = [], colors = [], indices = [];
  const base = new T.Color('#739552'), tip = new T.Color('#a5bd72');
  const color = new T.Color();
  const count = Math.min(2400, Math.round(radius * radius * 0.27));
  for (let patch = 0; patch < count; patch++) {
    const angle = random() * Math.PI * 2;
    const distance = (radius - 1) * Math.sqrt(random());
    const centerX = Math.cos(angle) * distance;
    const centerZ = Math.sin(angle) * distance;
    const coverage = 0.5 + 0.25 * Math.sin(centerX * 0.25) + 0.22 * Math.cos(centerZ * 0.41 + centerX * 0.16);
    if (random() > 0.35 + coverage * 0.65) continue;
    const blades = 4 + Math.floor(random() * 4);
    for (let blade = 0; blade < blades; blade++) {
      const x = centerX + (random() - 0.5) * 0.75;
      const z = centerZ + (random() - 0.5) * 0.75;
      const yaw = random() * Math.PI * 2;
      const height = 0.12 + random() * 0.27;
      const lean = height * (0.25 + random() * 0.55);
      const width = 0.018 + random() * 0.032;
      const tone = 0.94 + random() * 0.14;
      const first = positions.length / 3;
      for (let row = 0; row <= 5; row++) {
        const t = row / 5;
        const bend = lean * t * t;
        const half = width * Math.max(0.015, Math.sin(Math.PI * (0.17 + 0.83 * t)));
        color.copy(base).lerp(tip, t).multiplyScalar(tone);
        for (const side of [-1, 1]) {
          positions.push(x + Math.cos(yaw) * bend - Math.sin(yaw) * half * side,
            groundHeight(x, z) + 0.012 + height * t, z + Math.sin(yaw) * bend + Math.cos(yaw) * half * side);
          colors.push(color.r, color.g, color.b);
        }
        if (row > 0) {
          const i = first + row * 2;
          indices.push(i - 2, i - 1, i, i, i - 1, i + 1);
        }
      }
    }
  }
  const geometry = new T.BufferGeometry();
  geometry.setAttribute('position', new T.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new T.Float32BufferAttribute(colors, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  const grass = new T.Mesh(geometry, grassMaterial);
  grass.userData.disposeGeometry = true;
  return grass;
}

const grassMaterial = paint('#ffffff').clone();
grassMaterial.onBeforeCompile = paint('#ffffff').onBeforeCompile;
grassMaterial.vertexColors = true;
grassMaterial.side = T.DoubleSide;

function batchScenery() {
  const groups = new Map();
  for (const object of landscape.children) {
    if (object.isInstancedMesh) continue;
    const key = object.geometry.id + ':' + object.material.id;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(object);
  }
  for (const group of groups.values()) {
    if (group.length < 2) continue;
    const batch = new T.InstancedMesh(group[0].geometry, group[0].material, group.length);
    group.forEach((object, index) => {
      object.updateMatrix();
      batch.setMatrixAt(index, object.matrix);
      landscape.remove(object);
    });
    batch.computeBoundingSphere();
    landscape.add(batch);
  }
}

const fieldTexture = new T.TextureLoader().load(new URL('./art/grass-new.png', import.meta.url).href);
fieldTexture.colorSpace = T.SRGBColorSpace;
fieldTexture.anisotropy = 8;
fieldTexture.wrapS = fieldTexture.wrapT = T.MirroredRepeatWrapping;
fieldTexture.repeat.set(12, 12);
const fieldMaterial = paint('#ffffff').clone();
fieldMaterial.onBeforeCompile = paint('#ffffff').onBeforeCompile;
fieldMaterial.map = fieldTexture;

function groundHeight(x, z) {
  return MOVEMENT.groundHeight(x / scale, z / scale, mapRadius / scale) * scale;
}

const beaniePalette = ['#7798c5','#d49872','#c6ae70','#79a6a1','#c67e85','#a0ad7b'];
const teamBeanies = ['#c57c82','#80aa88'];

function player(color, character, beanie = color) {
  const root = new T.Group();
  const avatar = new T.Group();
  scene.add(root);
  root.add(avatar);
  const shadow = mesh(avatar, disk, '#547d47', 0, 0.021, 0, 0.88, 0.65, 1);
  shadow.rotation.x = -Math.PI / 2;
  const blue = '#379bd4', white = '#f5f3dc';

  const body = new T.Group();
  avatar.add(body);
  mesh(body, sphere, white, 0, 0.85, 0, 0.55, 0.54, 0.42);
  mesh(body, sphere, blue, 0, 1.24, 0, 0.55, 0.55, 0.43);
  mesh(body, sphere, blue, 0, 1.97, -0.02, 0.57, 0.54, 0.49);
  mesh(body, sphere, blue, 0, 1.91, -0.48, 0.19, 0.15, 0.20);
  for (const x of [-0.2, 0.2]) {
    mesh(body, sphere, white, x, 2.04, -0.43, 0.14, 0.17, 0.08);
    mesh(body, sphere, '#142e3b', x, 2.03, -0.5, 0.055, 0.075, 0.036);
  }
  mesh(body, sphere, color, 0, 2.38, 0, 0.54, 0.12, 0.47);
  mesh(body, sphere, color, 0.07, 2.53, 0.04, 0.59, 0.22, 0.49).rotation.z = -0.18;
  mesh(body, sphere, color, 0.08, 2.72, 0.05, 0.07, 0.08, 0.07);
  mesh(body, sphere, color, 0, 1.45, 0.06, 0.57, 0.12, 0.44);
  const arms = [], feet = [];
  for (const side of [-1, 1]) {
    arms.push(mesh(body, sphere, blue, side * 0.62, 1.12, 0, 0.18, 0.40, 0.18));
    feet.push(mesh(body, sphere, white, side * 0.3, 0.27, -0.13, 0.26, 0.26, 0.40));
  }
  let illustrated = null;
  if (Number.isInteger(character) && character >= 0 && character < 6) {
    const fallback = [...body.children];
    illustrated = characterModel(character, paint, () => {
      for (const part of fallback) part.visible = false;
    }, beanie);
    body.add(illustrated);
    groundRing(avatar, 0.83, color);
  }
  const cargo = mushroom(root);
  cargo.root.position.set(0.42, 1.1, -0.70);
  cargo.root.scale.setScalar(1.88);
  const effects = Object.keys(C.MUSHROOMS).map((type, i) => ({
    type, object: groundRing(avatar, 1.02 + i * 0.12, C.MUSHROOMS[type].color),
  }));
  const trail = Array.from({length:6}, () => {
    const material = new T.MeshBasicMaterial({color:'#e8f3d8', transparent:true, depthWrite:false, opacity:0});
    material.onBeforeCompile = paint('#ffffff').onBeforeCompile;
    const mark = new T.Mesh(windGeometry, material);
    mark.rotation.x = -Math.PI / 2;
    mark.visible = false;
    root.add(mark);
    return {mark, position:new T.Vector3(), yaw:0, born:-Infinity};
  });
  return {root, avatar, body, arms, feet, cargo, effects, illustrated, trail, trailIndex:0, nextMark:0};

}

const tentAsset = new GLTFLoader().loadAsync(new URL('./art/camp/quaternius-tent.glb',import.meta.url).href)
  .catch(error => { console.warn('Tent asset could not load',error); return null; });

function addTent(root, color) {
  tentAsset.then(asset => {
    if (!asset) return;
    const model = asset.scene.clone(true);
    const bounds = new T.Box3().setFromObject(model,true);
    const size = bounds.getSize(new T.Vector3());
    const center = bounds.getCenter(new T.Vector3());
    const unit = 18.6 / Math.max(size.x,size.z);
    model.scale.setScalar(unit);
    const behind=-((mapRadius-C.TENT_EDGE_MARGIN*scale)-Math.hypot(root.position.x,root.position.z));
    const world=root.localToWorld(new T.Vector3(0,0,behind));
    model.position.set(-center.x*unit,groundHeight(world.x,world.z)-root.position.y-bounds.min.y*unit-.06,behind-center.z*unit);
    model.traverse(part => {
      if (!part.isMesh) return;
      const name = part.material.name;
      if (name === 'Green' || name === 'LightGreen') {
        const canvas = new T.Color(color);
        if (name === 'LightGreen') canvas.lerp(new T.Color('#f2e1ab'),0.22);
        part.material = paint('#'+canvas.getHexString());
      } else {
        part.material = paint(name === 'DarkWood'?'#6d4b32':'#263128');
      }
    });
    root.add(model);
    model.traverse(part=>{if(part.isMesh){
      const original=part.material;
      part.material=original.clone();
      part.material.onBeforeCompile=original.onBeforeCompile;
      part.material.transparent=true;
    }});
    model.updateWorldMatrix(true,true);
    model.userData.sightBounds=new T.Box3().setFromObject(model,true);
    root.userData.tent=model;
  });
}

const basketAsset = new GLTFLoader().loadAsync(new URL('./art/camp/picnic-basket.glb',import.meta.url).href)
  .catch(error=>{console.warn('Basket asset could not load',error);return null;});

function addBasket(root) {
  basketAsset.then(asset=>{
    if(!asset)return;
    const basket=asset.scene.clone(true);
    basket.name='BaseBasket';
    const bounds=new T.Box3().setFromObject(basket,true);
    const size=bounds.getSize(new T.Vector3());
    const center=bounds.getCenter(new T.Vector3());
    const unit=Math.min(3.75/Math.max(size.x,size.z),2.96/size.y);
    basket.scale.setScalar(unit);
    basket.position.set(-center.x*unit,-bounds.min.y*unit,-center.z*unit);
    basket.traverse(part=>{if(part.isMesh){
      const original=part.material;
      part.material=original.clone();
      part.material.onBeforeCompile=paint('#ffffff').onBeforeCompile;
    }});
    root.add(basket);
  });
}

function crate(data) {
  const root = new T.Group();
  scene.add(root);
  root.position.set(data.x * scale, groundHeight(data.x * scale, data.y * scale), data.y * scale);
  const team = data.color;
  root.rotation.y = Math.atan2(-data.x, -data.y);
  addTent(root, team);
  addBasket(root);
  const stock = Array.from({length: state.winCount}, (_, i) => {
    const item = mushroom(root);
    item.root.position.set((i % 3 - 1) * 0.89, .76, (Math.floor(i / 3) - 0.5) * 0.62);
    item.root.scale.setScalar(0.53);
    return item;
  });
  const shield = baseBoundary(root, team);
  return {root,stock,shield,inside:false,entered:-Infinity};
}

const players = new Map(), crates = new Map(), mushrooms = new Map();
function sync(map, entries, create, update) {
  const seen = new Set();
  for (const [id, data] of entries) {
    seen.add(id);
    if (!map.has(id)) map.set(id, create(data));
    update(map.get(id), data, id);
  }
  for (const [id, item] of map) {
    if (seen.has(id)) continue;
    scene.remove(item.root);
    item.shield?.geometry.dispose();
    item.shield?.material.dispose();
    for(const stamp of item.trail || []) stamp.mark.material.dispose();
    map.delete(id);
  }
}


let match = null;
let followYaw = 0;
let desiredYaw = 0;
const pitch = 0.49;
function turnTowards(current, desired, rate, maxStep, dt) {
  const difference = desired - current;
  const shortest = Math.atan2(Math.sin(difference), Math.cos(difference));
  return current + T.MathUtils.clamp(shortest * (1 - Math.exp(-rate * dt)), -maxStep * dt, maxStep * dt);
}
try {
  const renderer = new T.WebGLRenderer({ canvas, antialias: true, powerPreference: 'low-power' });
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 1.5));
  renderer.outputColorSpace = T.SRGBColorSpace;
  function resize() {
    camera.aspect = innerWidth / innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(innerWidth, innerHeight, false);
  }
  resize();
  addEventListener('resize', resize);
  const projected = new T.Vector3();
  window.projectArena = (x, y, height) => {
    projected.set(x * scale, groundHeight(x * scale, y * scale) + height, y * scale).project(camera);
    if (projected.z < -1 || projected.z > 1 || Math.abs(projected.x) > 1 || Math.abs(projected.y) > 1) return null;
    return { x: (projected.x + 1) * innerWidth / 2, y: (1 - projected.y) * innerHeight / 2 };
  };
  window.arenaCameraYaw = () => followYaw;
  window.rotateArenaCamera = dx => {
    const sensitivity = 2.6 / Math.max(320, innerHeight);
    desiredYaw -= dx * sensitivity;
  };
  window.renderArena = (state, me, positions, dt, time, mode, sx, sy) => {
    const own = me && positions[network.id];
    const active = state && mode !== 'lobby';
    canvas.style.visibility = active ? 'visible' : 'hidden';
    if (!active) { if(match){flowerGeneration++;resetWildlife(0);} match = null; return; }
    if (match !== (state.roundId || positions)) {
      for (const map of [players, crates, mushrooms]) {
        for (const item of map.values()) { scene.remove(item.root); item.shield?.geometry.dispose(); item.shield?.material.dispose(); for(const stamp of item.trail || []) stamp.mark.material.dispose(); }
        map.clear();
      }
      scenery(state.mapRadius * scale);
      resetWildlife(state.mapRadius*scale);
      for (const m of terrain.muds) {
        const outline = [];
        const phase = m.x * 0.013 + m.y * 0.017;
        for (let i = 0; i < 96; i++) {
          const a = i / 96 * Math.PI * 2;
          const edge = 0.91 + 0.054 * Math.sin(3 * a + phase) + 0.032 * Math.cos(5 * a - 2 * phase) + 0.014 * Math.sin(7 * a + phase);
          const x = Math.cos(a) * edge, y = Math.sin(a) * edge;
          outline.push([x, y]);
        }
        const mudPositions = [], mudIndices = [];
        const radius = m.r * scale, cx = m.x * scale, cz = m.y * scale;
        for (let ringIndex = 0; ringIndex <= 8; ringIndex++) {
          for (let i = 0; i < outline.length; i++) {
            const [x, z] = outline[i];
            const px = cx + x * radius * ringIndex / 8;
            const pz = cz + z * radius * ringIndex / 8;
            mudPositions.push(px, groundHeight(px, pz) + 0.027, pz);
            if (!ringIndex) continue;
            const previous = (i + outline.length - 1) % outline.length;
            const base = ringIndex * outline.length;
            mudIndices.push(base + previous, base + previous - outline.length, base + i,
              base + i, base + previous - outline.length, base + i - outline.length);
          }
        }
        const mudGeometry = new T.BufferGeometry();
        mudGeometry.setAttribute('position', new T.Float32BufferAttribute(mudPositions, 3));
        mudGeometry.setIndex(mudIndices);
        mudGeometry.computeVertexNormals();
        const puddle = mesh(landscape, mudGeometry, '#826040', 0, 0, 0, 1, 1, 1);
        puddle.userData.disposeGeometry = true;
      }
      terrain.bushes.forEach((b, index) => {
        const name = index % 2 ? 'bush2' : 'bush1';
        const {geometry, material} = loadBush(name, paint);
        const seed=(Math.sin(b.x*12.9898+b.y*78.233)*43758.5453)%1;
        const variation=seed-Math.floor(seed);
        const tint=material.color.clone().lerp(new T.Color('#e1d7aa'),variation*.12)
          .lerp(new T.Color('#a8c9a1'),(1-variation)*.10);
        const finish=material.clone();
        finish.color.copy(tint);
        finish.onBeforeCompile=material.onBeforeCompile;
        const bush=new T.Mesh(geometry,finish);
        bush.userData.disposeMaterial=true;
        const radius = b.r * scale;
        bush.position.set(b.x * scale, groundHeight(b.x * scale, b.y * scale) + radius * 0.53, b.y * scale);
        bush.scale.set(radius*(.93+variation*.08),radius*(.55+variation*.07),radius*(1.01-variation*.08));
        bush.rotation.y = index * 1.31;
        landscape.add(bush);
      });
      scatterFlowers(state);
      const clearing=baseBoundary(landscape,'#d9be71',C.HOT_RADIUS*scale,.29);
      clearing.userData.disposeGeometry=clearing.userData.disposeMaterial=true;
      batchScenery();
    }
    sync(players, Object.entries(state.players), p => player(playerColor(p), p.character, state.mode === 'teams' ? teamBeanies[p.side] : beaniePalette[p.slot]), (item, p, id) => {
      const pos = positions[id] || p;
      const x = pos.x * scale, z = pos.y * scale;
      const dx = item.x === undefined ? 0 : x - item.x;
      const dz = item.z === undefined ? 0 : z - item.z;
      item.x = x;
      item.z = z;
      const impact = combatReaction[id];
      const hitAge = impact ? time - impact.at / 1000 : Infinity;
      const recoil = hitAge < 0.32 ? Math.sin(Math.PI * Math.max(0, hitAge) / 0.32) : 0;
      if (impact?.victim && impact.dash && item.root.userData.impact !== impact) {
        item.root.userData.impact = impact;
        item.impactFrom = item.root.position.clone();
      }
      const blend = impact?.victim && impact.dash && item.impactFrom
        ? T.MathUtils.smoothstep(hitAge, 0, 0.24) : 1;
      item.root.position.set(
        T.MathUtils.lerp(item.impactFrom?.x ?? x, x, blend), groundHeight(x, z),
        T.MathUtils.lerp(item.impactFrom?.z ?? z, z, blend)
      );
      const travel = Math.hypot(dx, dz);
      if (travel > 0.002) item.heading = Math.atan2(-dx, -dz);
      if (item.heading === undefined) {
        const angle = id === network.id && !p.moving ? Math.atan2(-p.y, -p.x) : p.angle;
        item.heading = -angle - Math.PI / 2;
      }
      item.root.rotation.y = match !== (state.roundId || positions) ? item.heading :
        turnTowards(item.root.rotation.y, item.heading, 14, 7.5, dt);
      item.gait = (item.gait || 0) + travel * 3.15;
      const moving = Math.min(1, travel / Math.max(0.001, dt * 5));
      item.strength = T.MathUtils.damp(item.strength || 0, moving, 17, dt);
      const stride = Math.sin(item.gait) * item.strength;
      item.body.position.y = Math.abs(stride) * 0.15;
      if (item.illustrated) {
        item.illustrated.userData.animate(dt, travel / Math.max(0.001, dt), p.dashing, Boolean(p.carrying));
        if (item.illustrated.children.length) item.body.position.y = 0;
      }
      item.body.rotation.x = T.MathUtils.damp(item.body.rotation.x, p.dashing ? 0.48 : impact?.victim ? -recoil * 0.40 + moving * 0.08 : recoil * 0.26 + moving * 0.08, 18, dt);
      item.body.rotation.z = T.MathUtils.damp(item.body.rotation.z,
        (p.stun ? Math.sin(time * 23) * 0.2 : stride * 0.09) + (impact?.victim ? recoil * 0.26 : 0), 18, dt);
      item.feet.forEach((foot, i) => {
        const step = stride * (i ? -1 : 1);
        foot.position.z = -0.13 + step * 0.45;
        foot.position.y = 0.27 + Math.max(0, step) * 0.19;
        item.arms[i].rotation.x = step * 0.82 - (i === 1 && !impact?.victim ? recoil * 1.8 : 0);
      });
      const viewer = mode === 'playing' ? me : null;
      const hidden = isHidden(viewer, id, { ...p, x: pos.x, y: pos.y });
      item.avatar.visible = !hidden && (!p.effects.ghost || id === network.id || viewer?.side === p.side);
      item.cargo.setType(hidden ? null : p.carrying);
      if (p.carrying && item.avatar.visible) {
        const hand = item.illustrated?.userData.handPosition(item.cargo.root.position);
        if (hand) {
          item.root.worldToLocal(hand);
          hand.y -= 0.54;
          hand.z -= 0.24;
        } else {
          item.cargo.root.position.set(0,.88 + item.body.position.y,-.94);
        }
      }
      item.root.updateWorldMatrix(true,false);
      if (p.dashing && item.avatar.visible && time >= item.nextMark) {
        const sample = item.trail[item.trailIndex++ % item.trail.length];
        sample.position.set(0, 1.44, 0.75);
        item.root.localToWorld(sample.position);
        sample.yaw = item.root.rotation.y;
        sample.born = time;
        item.nextMark = time + 0.043;
      }
      for (const stamp of item.trail) {
        const age = time - stamp.born;
        stamp.mark.visible = item.avatar.visible && age < 0.32;
        if (!stamp.mark.visible) continue;
        item.root.worldToLocal(stamp.mark.position.copy(stamp.position));
        stamp.mark.rotation.y = stamp.yaw - item.root.rotation.y;
        stamp.mark.material.opacity = 0.72 * (1 - age / 0.32);
      }
      item.effects.forEach(({type, object}) => { object.visible = Boolean(p.effects[type]); });
    });
    sync(crates, state.crates.map(c => [c.side, c]), crate, (item, c) => {
      const inside=mode==='playing' && own && Math.hypot(own.x-c.x,own.y-c.y)<=C.CRATE_RADIUS;
      if (inside && !item.inside) item.entered=time;
      item.inside=inside;
      item.shield.material.uniforms.pulse.value=Math.max(0,1-(time-item.entered)/.42);
      item.stock.forEach((stock, i) => stock.setType(c.mushrooms[i]));
    });
    sync(mushrooms, state.mushrooms.map(m => [m.id, m]), m => {
      const item = mushroom(scene);
      item.setType(m.type);
      item.root.scale.setScalar(2.04);
      item.aura = new T.Sprite(auraMaterial);
      item.aura.position.y=0.78;
      item.root.add(item.aura);
      return item;
    }, (item, m) => {
      item.root.position.set(m.x * scale, groundHeight(m.x * scale, m.y * scale) + 0.08 + (1 + Math.sin(time * 3 + m.x)) * 0.075, m.y * scale);
      item.root.rotation.y = (m.id % 5 - 2) * 0.13;
      const pulse=1+Math.sin(time*2.5+m.id)*.035;
      item.aura.scale.set(3.25*pulse,2.70*pulse,1);
    });
    if (own) {
      const avatar = players.get(network.id).root;
      const { x, z } = avatar.position;
      if (match !== (state.roundId || positions)) {
        followYaw = desiredYaw = avatar.rotation.y;
      }
      followYaw = T.MathUtils.damp(followYaw, desiredYaw, 18, dt);
      const backX = Math.sin(followYaw), backZ = Math.cos(followYaw);
      const close = mode === 'playing' && me.effects.blind;
      const arm = 15.5;
      const distance = Math.cos(pitch) * arm;
      const ahead = 2.5;
      blind.value.set(x, z, close ? C.BLIND_RADIUS * scale : -1);
      camera.position.set(x + backX * distance + backZ * sx * 0.025, avatar.position.y + 1.4 + Math.sin(pitch) * arm + sy * 0.025, z + backZ * distance - backX * sx * 0.025);
      target.set(x - backX * ahead, avatar.position.y + 1.55, z - backZ * ahead);
    } else {
      blind.value.z = -1;
      camera.position.set(0, mapRadius * Math.max(2.6, 2.6 / camera.aspect), mapRadius * 0.65);
      target.set(0, 0, 0);
    }
    match = state.roundId || positions;
    camera.lookAt(target);
    fadeBlockingTents(camera,own ? players.get(network.id)?.root : null,dt);
    wildlife?.userData.update(dt,time,camera.position,groundHeight);
    scene.updateMatrixWorld(true);
    renderer.render(scene, camera);
  };
} catch (error) {
  console.warn('3D WebGL açılamadı, 2D istemci kullanılacak.', error);
  document.getElementById('lobbyMsg').textContent = 'WebGL açılamadı. Oyun 2D olarak çalışacak.';
}
















