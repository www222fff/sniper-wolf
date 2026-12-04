import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { surfaceNets } from './sdf.js';
import { BONES, BONE_POS, LIP, lipY, EYE, buildBodyModel, buildNoseModel, coatAt, headPoint, HEAD_SCALE } from './anatomy.js';
import { createFurMaterial, createFurUniforms } from './furMaterial.js';

const BONE_INDEX = Object.fromEntries(BONES.map((b, i) => [b.name, i]));
const ss = (e0, e1, x) => {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
};

/**
 * Splits the skin along the lip line in front of the mouth corner so the jaw can
 * open. Edge intersection vertices are shared per edge (no T-junctions); in front
 * of the corner each gets an upper and a lower copy.
 */
function cutLips(positions, normals, indices) {
  const P = Array.from(positions), N = Array.from(normals);
  const vcount0 = positions.length / 3;
  const side = new Int8Array(vcount0 * 2 + 1024);
  const sOf = (i) => P[i * 3 + 1] - lipY(P[i * 3 + 2]);
  const edges = new Map();
  const out = [];
  const regionZ = LIP.cornerZ + 0.03;

  const cross = (a, b) => {
    const key = a < b ? a * vcount0 + b : b * vcount0 + a;
    let e = edges.get(key);
    if (e) return e;
    const sa = sOf(a), sb = sOf(b);
    const t = sa / (sa - sb);
    const p = [0, 1, 2].map((k) => P[a * 3 + k] + (P[b * 3 + k] - P[a * 3 + k]) * t);
    const n = [0, 1, 2].map((k) => N[a * 3 + k] + (N[b * 3 + k] - N[a * 3 + k]) * t);
    const nl = Math.hypot(n[0], n[1], n[2]) || 1;
    const add = () => { P.push(...p); N.push(n[0] / nl, n[1] / nl, n[2] / nl); return P.length / 3 - 1; };
    const u = add();
    const l = p[2] < LIP.cornerZ ? add() : u;
    if (l !== u) { side[u] = 1; side[l] = -1; }
    e = { u, l };
    edges.set(key, e);
    return e;
  };

  for (let t = 0; t < indices.length; t += 3) {
    const tri = [indices[t], indices[t + 1], indices[t + 2]];
    const zs = tri.map((i) => P[i * 3 + 2]), ys = tri.map((i) => P[i * 3 + 1]);
    const s = tri.map(sOf);
    const up = s.map((v) => v >= 0);
    if (Math.max(...zs) > regionZ || Math.min(...ys) < 0.8 || (up[0] === up[1] && up[1] === up[2])) {
      out.push(...tri);
      continue;
    }
    const upper = [], lower = [];
    for (let e = 0; e < 3; e++) {
      const a = tri[e], b = tri[(e + 1) % 3];
      (up[e] ? upper : lower).push(a);
      if (up[e] !== up[(e + 1) % 3]) {
        const x = cross(a, b);
        upper.push(x.u);
        lower.push(x.l);
      }
    }
    for (const poly of [upper, lower]) {
      for (let k = 1; k + 1 < poly.length; k++) out.push(poly[0], poly[k], poly[k + 1]);
    }
  }
  return {
    positions: new Float32Array(P),
    normals: new Float32Array(N),
    indices: Uint32Array.from(out),
    lipSide: side.slice(0, P.length / 3),
  };
}

function computeSkinWeights(model, positions, lipSide) {
  const vcount = positions.length / 3;
  const skinIndex = new Uint16Array(vcount * 4);
  const skinWeight = new Float32Array(vcount * 4);
  const boneSigma = {};
  for (const e of model.adds) {
    const s = e.tag === 'torso' || e.tag === 'neck' ? 0.03 : e.tag === 'tail' ? 0.02 : 0.013;
    boneSigma[e.bone] = Math.max(boneSigma[e.bone] || 0, s);
  }
  const D = new Map();
  for (let v = 0; v < vcount; v++) {
    const x = positions[v * 3], y = positions[v * 3 + 1], z = positions[v * 3 + 2];
    D.clear();
    let dmin = Infinity;
    for (const e of model.adds) {
      const b = e.box;
      if (x < b[0] - 0.05 || y < b[1] - 0.05 || z < b[2] - 0.05 || x > b[3] + 0.05 || y > b[4] + 0.05 || z > b[5] + 0.05) continue;
      const d = Math.max(e.prim.eval(x, y, z), 0);
      const prev = D.get(e.bone);
      if (prev === undefined || d < prev) D.set(e.bone, d);
      if (d < dmin) dmin = d;
    }
    let list = [];
    for (const [bone, d] of D) {
      const w = Math.exp(-(d - dmin) / boneSigma[bone]);
      if (w > 0.01) list.push([bone, w]);
    }

    // Head/jaw split is decided by the lip line in front of the mouth corner.
    if (z < LIP.cornerZ + 0.006) {
      let hw = 0;
      list = list.filter(([b, w]) => { if (b === 'head' || b === 'jaw') { hw += w; return false; } return true; });
      if (hw > 0) {
        const lower = lipSide[v] === -1 || (lipSide[v] === 0 && y < lipY(z));
        const jaw = lower ? ss(LIP.cornerZ + 0.006, LIP.cornerZ - 0.012, z) : 0;
        if (jaw < 1) list.push(['head', hw * (1 - jaw)]);
        if (jaw > 0) list.push(['jaw', hw * jaw]);
      }
    }

    list.sort((a, b) => b[1] - a[1]);
    list = list.slice(0, 4);
    const sum = list.reduce((a, [, w]) => a + w, 0) || 1;
    for (let k = 0; k < 4; k++) {
      if (k < list.length) {
        skinIndex[v * 4 + k] = BONE_INDEX[list[k][0]];
        skinWeight[v * 4 + k] = list[k][1] / sum;
      }
    }
  }
  return { skinIndex, skinWeight };
}

const geometryCache = new Map();

/** Builds (or reuses) the skinned body geometry for a mesh resolution in metres. */
export function buildWolfGeometry(resolution = 0.006) {
  if (geometryCache.has(resolution)) return geometryCache.get(resolution);
  const t0 = performance.now();
  const model = buildBodyModel();
  const nets = surfaceNets(model, resolution);
  const cut = cutLips(nets.positions, nets.normals, nets.indices);
  const { positions, normals, indices, lipSide } = cut;
  const vcount = positions.length / 3;

  const color = new Float32Array(vcount * 3);
  const furLen = new Float32Array(vcount);
  const comb = new Float32Array(vcount * 3);
  const tipDark = new Float32Array(vcount);
  for (let v = 0; v < vcount; v++) {
    const c = coatAt(
      positions[v * 3], positions[v * 3 + 1], positions[v * 3 + 2],
      normals[v * 3], normals[v * 3 + 1], normals[v * 3 + 2],
    );
    color.set(c.color, v * 3);
    comb.set(c.comb, v * 3);
    furLen[v] = c.fur;
    tipDark[v] = c.tip;
  }
  const { skinIndex, skinWeight } = computeSkinWeights(model, positions, lipSide);

  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  g.setAttribute('color', new THREE.BufferAttribute(color, 3));
  g.setAttribute('furLen', new THREE.BufferAttribute(furLen, 1));
  g.setAttribute('comb', new THREE.BufferAttribute(comb, 3));
  g.setAttribute('tipDark', new THREE.BufferAttribute(tipDark, 1));
  g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(skinIndex, 4));
  g.setAttribute('skinWeight', new THREE.BufferAttribute(skinWeight, 4));
  g.setIndex(new THREE.BufferAttribute(indices, 1));
  g.computeBoundingSphere();
  g.computeBoundingBox();

  const nose = surfaceNets(buildNoseModel(), 0.0012);
  const noseGeo = new THREE.BufferGeometry();
  noseGeo.setAttribute('position', new THREE.BufferAttribute(nose.positions, 3));
  noseGeo.setAttribute('normal', new THREE.BufferAttribute(nose.normals, 3));
  noseGeo.setIndex(new THREE.BufferAttribute(nose.indices, 1));

  const result = {
    geometry: g,
    noseGeometry: noseGeo,
    model,
    stats: { vertices: vcount, triangles: indices.length / 3, buildMs: performance.now() - t0 },
  };
  geometryCache.set(resolution, result);
  return result;
}

function irisTexture() {
  const W = 512, H = 256;
  const cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  const ctx = cv.getContext('2d');
  const img = ctx.createImageData(W, H);
  const pupil = 0.13, iris = 0.33;
  let seed = 3;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const fibres = Array.from({ length: W }, () => rnd());
  for (let x = 1; x < W; x++) fibres[x] = fibres[x] * 0.6 + fibres[x - 1] * 0.4;
  for (let y = 0; y < H; y++) {
    const v = y / H;
    for (let x = 0; x < W; x++) {
      let r, g, b;
      if (v < pupil) {
        r = g = b = 4;
      } else if (v < iris) {
        const t = (v - pupil) / (iris - pupil);
        const f = fibres[x] * 0.5 + fibres[(x * 7) % W] * 0.5;
        const inner = [215, 150, 40], outer = [160, 95, 22];
        const k = Math.min(1, t * 1.1);
        r = inner[0] + (outer[0] - inner[0]) * k;
        g = inner[1] + (outer[1] - inner[1]) * k;
        b = inner[2] + (outer[2] - inner[2]) * k;
        const fl = 0.7 + 0.6 * f;
        r *= fl; g *= fl; b *= fl;
        if (t < 0.12) { const d = 1 - t / 0.12; r *= 1 - 0.5 * d; g *= 1 - 0.5 * d; b *= 1 - 0.5 * d; }
        if (t > 0.85) { const d = (t - 0.85) / 0.15; r *= 1 - 0.75 * d; g *= 1 - 0.75 * d; b *= 1 - 0.75 * d; }
      } else {
        r = 38; g = 24; b = 18;
      }
      const o = (y * W + x) * 4;
      img.data[o] = r; img.data[o + 1] = g; img.data[o + 2] = b; img.data[o + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

// Leathery rhinarium: cobblestone bumps from an object-space Worley field, applied as
// screen-space derivative bump mapping (no UVs needed).
function createNoseMaterial(color) {
  const mat = new THREE.MeshPhysicalMaterial({ color, roughness: 0.5, clearcoat: 0.12, clearcoatRoughness: 0.45 });
  mat.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vNoseP;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvNoseP = position;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
varying vec3 vNoseP;
vec3 nHash(vec3 p) { p = fract(p * vec3(0.1031, 0.1030, 0.0973)); p += dot(p, p.yxz + 33.33); return fract((p.xxy + p.yxx) * p.zyx); }
float cobble(vec3 p) {
  vec3 i = floor(p), f = fract(p); float d1 = 8.0, d2 = 8.0;
  for (int z = -1; z <= 1; z++) for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec3 g = vec3(x, y, z); vec3 r = g + nHash(i + g) - f; float d = dot(r, r);
    if (d < d1) { d2 = d1; d1 = d; } else if (d < d2) d2 = d;
  }
  return smoothstep(0.0, 0.35, sqrt(d2) - sqrt(d1));
}`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
{
  float hgt = cobble(vNoseP * 520.0);
  vec3 vSigmaX = dFdx(-vViewPosition), vSigmaY = dFdy(-vViewPosition);
  vec3 R1 = cross(vSigmaY, normal), R2 = cross(normal, vSigmaX);
  float fDet = dot(vSigmaX, R1) * faceDirection;
  vec3 vGrad = sign(fDet) * (dFdx(hgt) * R1 + dFdy(hgt) * R2) * 0.0005;
  normal = normalize(abs(fDet) * normal - vGrad);
  roughnessFactor = mix(roughnessFactor, 0.7, 1.0 - hgt);
}`);
  };
  mat.customProgramCacheKey = () => 'wolf-nose';
  return mat;
}

let sharedAssets = null;
function getSharedAssets() {
  if (sharedAssets) return sharedAssets;
  const srgb = (hex) => new THREE.Color().setHex(hex, THREE.SRGBColorSpace);
  sharedAssets = {
    fur: createFurUniforms(),
    eyeGeo: new THREE.SphereGeometry(EYE.r, 40, 28).rotateX(-Math.PI / 2),
    eyeMat: new THREE.MeshPhysicalMaterial({
      map: irisTexture(), roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.02, ior: 1.376,
    }),
    shineGeo: new THREE.CircleGeometry(EYE.r * 0.45, 24),
    noseMat: createNoseMaterial(srgb(0x141113)),
    toothMat: new THREE.MeshPhysicalMaterial({
      color: srgb(0xe9e1cc), roughness: 0.32, clearcoat: 0.6, clearcoatRoughness: 0.15,
    }),
    tongueMat: new THREE.MeshPhysicalMaterial({
      color: srgb(0xb3545e), roughness: 0.38, clearcoat: 0.5, clearcoatRoughness: 0.2, sheen: 0.3,
    }),
  };
  return sharedAssets;
}

/**
 * Creates one wolf. The returned object is self-contained: `object` goes into the
 * scene, `bones` are driven by WolfAnimator, `update(camera)` refreshes eyeshine.
 */
export function createWolf({ resolution = 0.006, shells = 28 } = {}) {
  const geo = buildWolfGeometry(resolution);
  const assets = getSharedAssets();
  const object = new THREE.Group();
  object.name = 'Wolf';
  object.rotation.order = 'YXZ';

  const bones = {};
  const boneList = BONES.map((b) => {
    const bone = new THREE.Bone();
    bone.name = b.name;
    bones[b.name] = bone;
    return bone;
  });
  BONES.forEach((b, i) => {
    const bone = boneList[i];
    if (b.parent) {
      const pp = BONE_POS[b.parent];
      bone.position.set(b.pos[0] - pp[0], b.pos[1] - pp[1], b.pos[2] - pp[2]);
      bones[b.parent].add(bone);
    } else {
      bone.position.set(...b.pos);
      object.add(bone);
    }
  });
  object.updateMatrixWorld(true);
  const skeleton = new THREE.Skeleton(boneList);

  const makeLayer = (h, order) => {
    const mesh = new THREE.SkinnedMesh(geo.geometry, createFurMaterial(h, assets.fur));
    mesh.bind(skeleton, new THREE.Matrix4());
    mesh.frustumCulled = false;
    mesh.renderOrder = order;
    mesh.receiveShadow = true;
    object.add(mesh);
    return mesh;
  };
  const skin = makeLayer(0, 0);
  skin.castShadow = true;

  let shellMeshes = [];
  let lod = 0;
  let lodDirty = true;
  const setShellCount = (n) => {
    for (const s of shellMeshes) { object.remove(s); s.material.dispose(); }
    shellMeshes = [];
    // At 1.0 nearly every strand is discarded; reserve all passes for visible slices.
    for (let i = 1; i <= n; i++) shellMeshes.push(makeLayer(0.94 * i / n, i));
    lodDirty = true;
  };
  setShellCount(shells);

  const attach = (boneName, obj, worldPos) => {
    const bp = BONE_POS[boneName];
    obj.position.set(worldPos[0] - bp[0], worldPos[1] - bp[1], worldPos[2] - bp[2]);
    bones[boneName].add(obj);
    return obj;
  };

  // Nose
  const nose = new THREE.Mesh(geo.noseGeometry, assets.noseMat);
  nose.castShadow = true;
  attach('head', nose, [0, 0, 0]);

  // Eyes with tapetum eyeshine
  const eyes = [];
  for (const s of [1, -1]) {
    const eye = new THREE.Mesh(assets.eyeGeo, assets.eyeMat);
    eye.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, -1), new THREE.Vector3(0.32 * s, 0.04, -1).normalize());
    attach('head', eye, [EYE.x * s, EYE.y, EYE.z]);
    const shineMat = new THREE.MeshBasicMaterial({
      color: 0x000000, transparent: true, blending: THREE.AdditiveBlending,
      depthWrite: false, toneMapped: false, fog: false, side: THREE.DoubleSide,
    });
    const shine = new THREE.Mesh(assets.shineGeo, shineMat);
    shine.position.set(0, 0, -EYE.r - 0.0004);
    shine.renderOrder = 100;
    eye.add(shine);
    eyes.push({ eye, shine });
  }

  // Teeth and tongue, placed against the inside of the lips
  const halfWidth = (z, y) => {
    if (geo.model.eval(0, y, z) > 0) return 0;
    let lo = 0, hi = 0.08;
    for (let i = 0; i < 22; i++) {
      const mid = (lo + hi) / 2;
      if (geo.model.eval(mid, y, z) < 0) lo = mid; else hi = mid;
    }
    return lo;
  };
  // Teeth are authored in design-space head coordinates (z along the muzzle).
  const hz = (z) => headPoint([0, 0, z])[2];
  const S = HEAD_SCALE;
  const toothGeo = new THREE.ConeGeometry(1, 1, 8);
  const smallParts = [];
  const teeth = { head: [], jaw: [] };
  // ConeGeometry's apex is +y: lower teeth point up as built, upper teeth are flipped.
  const addTooth = (bone, x, z0, len, rad, lower) => {
    const z = hz(z0);
    const y = lipY(z);
    const root = lower ? y - 0.005 : y + 0.005;
    const [bx, by, bz] = BONE_POS[bone];
    teeth[bone].push(toothGeo.clone().scale(rad * S, len * S, rad * S * 0.85)
      .rotateX(lower ? 0 : Math.PI)
      .translate(x - bx, root + (lower ? 1 : -1) * len * S / 2 - by, z - bz));
  };
  const inset = (z0, dy, d) => Math.max(0.006, halfWidth(hz(z0), lipY(hz(z0)) + dy) - d);
  for (const s of [1, -1]) {
    for (let i = 0; i < 3; i++) {
      const z = -0.92 + i * 0.004;
      const x = (0.0045 + i * 0.0048) * S * s;
      addTooth('head', x, z, 0.007, 0.0022, false);
      addTooth('jaw', x * 0.95, z + 0.003, 0.006, 0.002, true);
    }
    addTooth('head', inset(-0.9, 0.008, 0.005) * s, -0.9, 0.02, 0.0042, false);
    addTooth('jaw', inset(-0.906, -0.008, 0.005) * s, -0.906, 0.017, 0.0038, true);
    for (let i = 0; i < 5; i++) {
      const z = -0.884 + i * 0.024;
      const big = i === 4;
      addTooth('head', inset(z, 0.008, 0.006) * s, z, big ? 0.012 : 0.007, big ? 0.0045 : 0.003, false);
      addTooth('jaw', inset(z + 0.008, -0.008, 0.006) * s, z + 0.008, big ? 0.01 : 0.0065, big ? 0.004 : 0.0028, true);
    }
  }
  for (const [bone, parts] of Object.entries(teeth)) {
    const mouth = new THREE.Mesh(mergeGeometries(parts), assets.toothMat);
    bones[bone].add(mouth);
    smallParts.push(mouth);
  }
  const tongue = new THREE.Mesh(new THREE.SphereGeometry(1, 28, 16), assets.tongueMat);
  tongue.scale.set(0.021, 0.007, 0.068);
  attach('jaw', tongue, [0, lipY(hz(-0.84)) - 0.013, hz(-0.835)]);
  smallParts.push(tongue);

  const _p = new THREE.Vector3(), _f = new THREE.Vector3(), _q = new THREE.Quaternion();
  const shineColor = new THREE.Color(0.75, 1.0, 0.45);
  const state = { eyeshine: 1, tongueOut: 0, lod: true };
  const tongueBase = tongue.position.clone();

  // Schmitt thresholds avoid toggling tiers while breath sway moves around a boundary.
  const cutoffs = [0.30, 0.14, 0.055, 0.022];
  function applyLod(camera) {
    let tier = 0;
    if (state.lod && camera.isPerspectiveCamera) {
      object.getWorldPosition(_p);
      const halfH = camera.position.distanceTo(_p) * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2) / camera.zoom;
      const cover = 0.8 / (2 * halfH);
      tier = lod;
      while (tier < cutoffs.length && cover < cutoffs[tier] * 0.93) tier++;
      while (tier > 0 && cover > cutoffs[tier - 1] * 1.07) tier--;
    }
    if (tier === lod && !lodDirty) return;
    lod = tier;
    lodDirty = false;
    const n = shellMeshes.length;
    const count = [n, Math.ceil(n / 2), Math.ceil(n / 4), Math.min(n, 2), 0][tier];
    for (const m of shellMeshes) m.visible = false;
    // Spend the sparse tiers on slices within the dense part of the fur, not just tips.
    for (let i = 0; i < count; i++) shellMeshes[Math.floor((i + 0.5) * n / count)].visible = true;
    for (const m of smallParts) m.visible = tier <= 1;
  }

  function update(camera) {
    applyLod(camera);
    for (const { eye, shine } of eyes) {
      eye.getWorldPosition(_p);
      eye.getWorldQuaternion(_q);
      _f.set(0, 0, -1).applyQuaternion(_q);
      const k = Math.pow(Math.max(0, _f.dot(_p.sub(camera.position).negate().normalize())), 5) * state.eyeshine;
      shine.material.color.copy(shineColor).multiplyScalar(k * 3.5);
      shine.visible = k > 0.002;
    }
    tongue.position.copy(tongueBase);
    tongue.position.z -= state.tongueOut * 0.05;
    tongue.position.y -= state.tongueOut * 0.012;
  }

  return {
    object, bones, skeleton, skin,
    get shells() { return shellMeshes; },
    setShellCount,
    furUniforms: assets.fur,
    eyes, tongue, nose,
    state,
    update,
    stats: geo.stats,
    model: geo.model,
  };
}
