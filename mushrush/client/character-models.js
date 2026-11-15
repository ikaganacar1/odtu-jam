import * as T from './vendor/three.module.js';
import profiles from './art/characters/profiles.js';

const loader = new T.TextureLoader();
const textures = new Map();
const height = 2.85;
const geometry = new T.PlaneGeometry(1, height, 36, 64);
geometry.translate(0, height / 2, 0);

function textureFor(id, view) {
  const name = id + '-' + ['front','side','back'][view];
  if (!textures.has(name)) {
    const texture = loader.load(new URL('./art/characters/' + name + '.webp', import.meta.url).href);
    texture.colorSpace = T.SRGBColorSpace;
    texture.anisotropy = 4;
    textures.set(name, texture);
  }
  return textures.get(name);
}

export function characterModel(id, paint) {
  const base = paint('#ffffff');
  const material = new T.MeshBasicMaterial({map:textureFor(id, 2), alphaTest:0.22});
  const mesh = new T.Mesh(geometry, material);
  const stride = {value:0};
  const joints = {value:new T.Vector4()};
  const profile = {value:0};
  material.onBeforeCompile = shader => {
    base.onBeforeCompile(shader);
    shader.uniforms.characterStride = stride;
    shader.uniforms.characterJoints = joints;
    shader.uniforms.characterProfile = profile;
    shader.vertexShader = `
      uniform float characterStride;
      uniform vec4 characterJoints;
      uniform float characterProfile;

      vec2 hinge(vec2 p, vec2 pivot, float angle) {
        float c = cos(angle), s = sin(angle);
        vec2 d = p - pivot;
        return pivot + vec2(c*d.x - s*d.y, s*d.x + c*d.y);
      }
    ` + shader.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
      vec2 p = vec2(position.x, position.y / 2.85);
      float side = p.x < 0.0 ? -1.0 : 1.0;
      float phase = characterStride * mix(side, 1.0, characterProfile);
      float hip = characterJoints.x;
      float knee = characterJoints.y;
      float shoulder = characterJoints.z;
      float elbow = characterJoints.w;
      float hipX = mix(side * 0.13, 0.05, characterProfile);
      float shoulderX = mix(side * 0.27, 0.09, characterProfile);
      float legWeight = 1.0 - smoothstep(hip - 0.035, hip + 0.008, p.y);
      float armWeight = (1.0 - smoothstep(shoulder - 0.04, shoulder, p.y))
        * smoothstep(hip - 0.025, hip + 0.035, p.y)
        * mix(smoothstep(0.20, 0.35, abs(p.x)), 1.0 - smoothstep(0.10, 0.22, abs(p.x - shoulderX)), characterProfile);
      vec2 leg = hinge(p, vec2(hipX, knee), -phase * 0.40 * (1.0 - smoothstep(knee - 0.04, knee, p.y)));
      leg = hinge(leg, vec2(hipX, hip), phase * mix(0.21, 0.72, characterProfile));
      leg.y += 0.035 * max(0.0, phase) * (1.0 - smoothstep(0.0, hip, p.y));
      vec2 arm = hinge(p, vec2(shoulderX, elbow), -phase * 0.22 * (1.0 - smoothstep(elbow - 0.05, elbow, p.y)));
      arm = hinge(arm, vec2(shoulderX, shoulder), -phase * 0.34);
      vec2 posed = p + (leg - p) * legWeight + (arm - p) * armWeight;
      transformed.xy = vec2(posed.x, posed.y * 2.85);
    `);
  };
  const offset = new T.Vector3();
  let view = -1;
  let flip = 1;
  mesh.userData.updatePose = (eye, step) => {
    mesh.parent.worldToLocal(offset.copy(eye));
    const angle = Math.atan2(offset.x, offset.z);
    const absolute = Math.abs(angle);
    const next = absolute > 2.22 ? 0 : absolute < 0.64 ? 2 : 1;
    const boundary = absolute > 1.57 ? 2.22 : 0.64;
    if (next !== view && (view < 0 || Math.abs(absolute-boundary) > 0.075)) {
      view = next;
      material.map = textureFor(id, view);
    }
    if (view === 1) flip = angle < 0 ? -1 : 1;
    else flip = 1;
    // Keep exactly one authored view visible at any azimuth.
    const authoredAngle = view === 0 ? Math.PI : view === 2 ? 0 : Math.PI / 2;
    const offsetAngle = absolute - authoredAngle;
    mesh.rotation.y = angle - Math.sign(angle) * offsetAngle * 0.43;
    const jointHeights = [
      [0.24, 0.12, 0.53, 0.39],
      [0.23, 0.11, 0.61, 0.46],
      [0.21, 0.10, 0.61, 0.43],
      [0.20, 0.10, 0.61, 0.43],
      [0.20, 0.10, 0.56, 0.41],
      [0.22, 0.11, 0.61, 0.42],
    ];
    joints.value.fromArray(jointHeights[id]);
    profile.value = view === 1 ? 1 : 0;
    mesh.scale.set(height * profiles[id][view].aspect * flip, 1, 1);
    stride.value = step;
  };
  return mesh;
}

