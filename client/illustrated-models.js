import * as T from './vendor/three.module.js';
import profiles from './art/profiles.js';

const loader = new T.TextureLoader();
const assets = new Map();

// Build a rounded surface from horizontal slices of the original silhouette.
export function loadArtwork(name, materialFor) {
  if (assets.has(name)) return assets.get(name);
  const {aspect, rows} = profiles[name];
  const positions = [], uv = [], indices = [];
  const segments = 24;
  const depth = {
    speed: 0.88, slow: 0.83, reverse: 0.86, blind: 0.86,
    ghost: 0.72, dizzy: 0.68, bush1: 0.72, bush2: 0.72,
  }[name];
  for (let i = 0; i < rows.length; i++) {
    const [left, right] = rows[i];
    const center = (left + right) / 2;
    const radius = (right - left) / 2;
    const v = 1 - i / (rows.length - 1);
    for (let j = 0; j <= segments; j++) {
      const angle = j / segments * Math.PI * 2;
      const u = center + radius * Math.cos(angle);
      positions.push((u - 0.5) * aspect, v, Math.sin(angle) * radius * aspect * depth);
      uv.push(u, v);
      if (i > 0 && j > 0) {
        const d = i * (segments + 1) + j, c = d - 1;
        const b = d - segments - 1, a = b - 1;
        indices.push(a, b, c, b, d, c);
      }
    }
  }
  const geometry = new T.BufferGeometry();
  geometry.setAttribute('position', new T.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();

  const material = materialFor('#ffffff').clone();
  material.onBeforeCompile = materialFor('#ffffff').onBeforeCompile;
  material.alphaTest = 0.22;
  if (!name.startsWith('bush')) {
    material.emissive.set('#ffffff');
    material.emissiveIntensity = 0.32;
    material.color.setScalar(0.58);
  }
  material.side = T.DoubleSide;
  material.roughness = 1;
  material.map = loader.load(new URL('./art/' + name + '.png?v=2', import.meta.url).href);
  material.map.colorSpace = T.SRGBColorSpace;
  if (!name.startsWith('bush')) material.emissiveMap = material.map;
  material.map.anisotropy = 4;
  const asset = { geometry, material };
  assets.set(name, asset);
  return asset;
}


// A continuous canopy keeps the original painted foliage on an opaque surface.
export function loadBush(name, materialFor) {
  if (assets.has(name)) return assets.get(name);
  const geometry = new T.SphereGeometry(1, 48, 32);
  const position = geometry.attributes.position;
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i), y = position.getY(i), z = position.getZ(i);
    const shape = name === 'bush1'
      ? Math.sin(x * 10 + y * 4) * Math.cos(z * 10 - y * 3)
      : Math.sin(x * 14 + z * 8) * Math.cos(y * 9 - z * 5);
    const radius = 1 + 0.105 * shape + 0.035 * Math.sin((x + y + z) * 17);
    position.setXYZ(i, x * radius, y * radius, z * radius);
  }
  geometry.computeVertexNormals();
  const material = materialFor('#c6cead').clone();
  material.onBeforeCompile = materialFor('#c6cead').onBeforeCompile;
  material.map = loader.load(new URL('./art/' + name + '-wrap.webp', import.meta.url).href);
  material.map.colorSpace = T.SRGBColorSpace;
  material.map.anisotropy = 4;
  const asset = {geometry, material};
  assets.set(name, asset);
  return asset;
}
