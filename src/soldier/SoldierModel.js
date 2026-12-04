// Procedural 1938 Imperial Japanese Army infantryman in winter kit (Type 90 helmet, Type 98 wool
// greatcoat, puttees, Arisaka Type 38 with fixed bayonet). The body is one rigidly skinned mesh
// (a single draw call) built from primitives with vertex colours; the rifle is a separate mesh.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const V3 = THREE.Vector3;

/** [name, parent, model-space bind position]. The soldier faces -z, his right is +x. */
const SPEC = [
  ['hips', null, [0, 0.94, 0]],
  ['spine', 'hips', [0, 1.06, 0]],
  ['chest', 'spine', [0, 1.25, 0]],
  ['neck', 'chest', [0, 1.42, 0]],
  ['head', 'neck', [0, 1.5, 0]],
];
for (const [s, x] of [['R', 1], ['L', -1]]) {
  SPEC.push(
    ['upperArm' + s, 'chest', [0.19 * x, 1.39, 0]],
    ['foreArm' + s, 'upperArm' + s, [0.215 * x, 1.12, 0.01]],
    ['hand' + s, 'foreArm' + s, [0.225 * x, 0.88, 0.02]],
    ['thigh' + s, 'hips', [0.095 * x, 0.9, 0]],
    ['shin' + s, 'thigh' + s, [0.1 * x, 0.49, 0.005]],
    ['foot' + s, 'shin' + s, [0.1 * x, 0.085, 0.01]],
  );
}
export const BONE_POS = Object.fromEntries(SPEC.map(([n, , p]) => [n, p]));
const INDEX = Object.fromEntries(SPEC.map(([n], i) => [n, i]));

const COL = {
  coat: 0x6f6142, coatDark: 0x564a31, trouser: 0x6a5c3e, puttee: 0x857553, boot: 0x2e2116,
  leather: 0x4a321d, skin: 0xc49a74, helmet: 0x4b4a33, helmetCover: 0x5c5a3c, star: 0xc9a43a,
  pack: 0x5e5236, blanket: 0x4f4636, canteen: 0x3b3a2a, glove: 0x4d4432, cap: 0x5a5038, hair: 0x1c1712,
};

const _c = new THREE.Color();
/** Adds skinning + colour attributes to a model-space geometry. `blend(p)` -> [[bone, w], ...]. */
function part(geo, bone, color, { jitter = 0.05, blend = null } = {}) {
  geo = geo.index ? geo.toNonIndexed() : geo;
  geo.deleteAttribute('uv');
  const n = geo.attributes.position.count, p = geo.attributes.position;
  const si = new Uint16Array(n * 4), sw = new Float32Array(n * 4), col = new Float32Array(n * 3);
  const base = _c.set(color).clone();
  const v = new V3();
  for (let i = 0; i < n; i++) {
    v.fromBufferAttribute(p, i);
    const w = blend ? blend(v) : [[bone, 1]];
    w.forEach(([b, wt], k) => { si[i * 4 + k] = INDEX[b]; sw[i * 4 + k] = wt; });
    // woven-wool mottling: low-frequency hash on position, per vertex
    const h = Math.sin(v.x * 91.7 + v.y * 37.3 + v.z * 53.1) * 43758.5453;
    const k = 1 + (h - Math.floor(h) - 0.5) * jitter * 2;
    col[i * 3] = base.r * k; col[i * 3 + 1] = base.g * k; col[i * 3 + 2] = base.b * k;
  }
  geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4));
  geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw, 4));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  return geo;
}

const _up = new V3(0, 1, 0);
/** Tapered capsule-ish limb from a to b (radii ra at a, rb at b). */
function limb(a, b, ra, rb = ra, seg = 10) {
  const A = new V3(...a), B = new V3(...b), d = B.clone().sub(A), L = d.length();
  const g = new THREE.CylinderGeometry(rb, ra, L, seg, 2);
  const capA = new THREE.SphereGeometry(ra, seg, 6, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2).translate(0, -L / 2, 0);
  const capB = new THREE.SphereGeometry(rb, seg, 6, 0, Math.PI * 2, 0, Math.PI / 2).translate(0, L / 2, 0);
  const m = mergeGeometries([g.toNonIndexed(), capA.toNonIndexed(), capB.toNonIndexed()]);
  m.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(_up, d.normalize()));
  m.translate(...A.clone().addScaledVector(d, L / 2).toArray());
  return m;
}
const ell = (c, r, seg = 14) => new THREE.SphereGeometry(1, seg, Math.max(6, seg >> 1)).scale(...r).translate(...c);
const box = (c, s, rot = [0, 0, 0]) => new THREE.BoxGeometry(...s).rotateX(rot[0]).rotateY(rot[1]).rotateZ(rot[2]).translate(...c);
const cyl = (c, rt, rb, h, seg = 14, open = false) => new THREE.CylinderGeometry(rt, rb, h, seg, 3, open).translate(...c);

function buildBody() {
  const P = [];
  const add = (g, bone, color, o) => P.push(part(g, bone, color, o));

  // --- legs: wool trousers, puttees wound from ankle to below the knee, hobnailed boots
  for (const [s, x] of [['R', 1], ['L', -1]]) {
    const T = BONE_POS['thigh' + s], K = BONE_POS['shin' + s], F = BONE_POS['foot' + s];
    add(limb(T, K, 0.075, 0.058), 'thigh' + s, COL.trouser);
    add(limb([K[0], K[1] + 0.02, K[2]], [K[0], K[1] - 0.06, K[2] - 0.005], 0.06, 0.056), 'shin' + s, COL.trouser);
    add(limb([K[0], K[1] - 0.05, K[2]], [F[0], F[1] + 0.03, F[2]], 0.052, 0.042), 'shin' + s, COL.puttee, { jitter: 0.12 });
    for (let k = 0; k < 5; k++) {
      const y = F[1] + 0.06 + k * 0.07;
      add(cyl([F[0], y, F[2]], 0.0455 + k * 0.0018, 0.0455 + k * 0.0018, 0.012, 12), 'shin' + s, COL.coatDark);
    }
    add(box([F[0], 0.045, F[2] - 0.05], [0.088, 0.075, 0.25]), 'foot' + s, COL.boot, { jitter: 0.02 });
    add(ell([F[0], 0.05, F[2] - 0.165], [0.044, 0.04, 0.05]), 'foot' + s, COL.boot, { jitter: 0.02 });
    add(cyl([F[0], 0.1, F[2] + 0.01], 0.046, 0.05, 0.07, 12), 'foot' + s, COL.boot, { jitter: 0.02 });
  }

  // --- greatcoat: double-breasted wool coat to the knee, skirt follows the thighs
  add(ell([0, 1.24, 0.005], [0.175, 0.2, 0.125], 18), 'chest', COL.coat);
  add(ell([0, 1.06, 0.0], [0.16, 0.16, 0.118], 16), 'spine', COL.coat);
  const skirt = cyl([0, 0.73, 0], 0.165, 0.225, 0.5, 24, true).scale(1, 1, 0.83).translate(0, 0, 0.005);
  add(skirt, 'hips', COL.coat, {
    blend: (v) => {
      const k = THREE.MathUtils.clamp((0.95 - v.y) / 0.45, 0, 1) * 0.8;
      const right = THREE.MathUtils.smoothstep(v.x, -0.13, 0.13);
      return [['hips', 1 - k], ['thighR', k * right], ['thighL', k * (1 - right)]];
    },
  });
  add(ell([0, 0.95, 0.005], [0.17, 0.08, 0.125], 16), 'hips', COL.coat);
  // collar with fur-lined turn-down and the coat front edges
  add(cyl([0, 1.415, 0.0], 0.085, 0.13, 0.09, 16), 'chest', COL.coatDark);
  for (let k = 0; k < 3; k++) for (const x of [-0.055, 0.055]) add(ell([x, 1.3 - k * 0.1, -0.125], [0.011, 0.011, 0.006], 6), 'chest', 0x7a6a3a, { jitter: 0 });
  // belt, Y-straps, three ammo pouches, bayonet frog and canteen
  add(cyl([0, 0.98, 0.0], 0.172, 0.172, 0.05, 20), 'hips', COL.leather, { jitter: 0.03 });
  for (const x of [-0.1, 0, 0.1]) add(box([x, 0.99, -0.165], [0.075, 0.06, 0.045]), 'hips', COL.leather, { jitter: 0.03 });
  add(box([0.16, 0.86, 0.04], [0.025, 0.2, 0.04]), 'hips', COL.leather);
  add(ell([-0.17, 0.88, 0.07], [0.045, 0.07, 0.03]), 'hips', COL.canteen);
  for (const x of [-1, 1]) add(box([0.075 * x, 1.2, -0.122], [0.03, 0.4, 0.012], [0, 0, 0.18 * x]), 'chest', COL.leather, { jitter: 0.03 });
  // pack with a rolled blanket over it
  add(box([0, 1.2, 0.17], [0.27, 0.27, 0.11]), 'chest', COL.pack);
  add(limb([-0.18, 1.36, 0.15], [0.18, 1.36, 0.15], 0.045), 'chest', COL.blanket);
  add(limb([-0.18, 1.36, 0.15], [-0.15, 1.08, 0.12], 0.04), 'chest', COL.blanket);

  // --- arms: coat sleeves with turned cuffs, wool gloves
  for (const [s, x] of [['R', 1], ['L', -1]]) {
    const S = BONE_POS['upperArm' + s], E = BONE_POS['foreArm' + s], H = BONE_POS['hand' + s];
    add(ell([S[0] * 0.93, S[1] - 0.01, S[2]], [0.075, 0.07, 0.075]), 'upperArm' + s, COL.coat);
    // Let both sleeve pieces follow the elbow near their shared seam.
    const sleeve = (v) => {
      const fore = THREE.MathUtils.smoothstep(E[1] - v.y, -0.06, 0.06);
      return [['upperArm' + s, 1 - fore], ['foreArm' + s, fore]];
    };
    add(limb(S, E, 0.062, 0.052), 'upperArm' + s, COL.coat, { blend: sleeve });
    add(limb(E, [H[0], H[1] + 0.05, H[2]], 0.05, 0.045), 'foreArm' + s, COL.coat, { blend: sleeve });
    add(cyl([H[0], H[1] + 0.07, H[2]], 0.05, 0.052, 0.045, 12), 'foreArm' + s, COL.coatDark);
    add(ell([H[0], H[1] - 0.005, H[2]], [0.036, 0.055, 0.045]), 'hand' + s, COL.glove);
    add(limb([H[0] - 0.02 * x, H[1] + 0.01, H[2] - 0.03], [H[0] - 0.03 * x, H[1] - 0.03, H[2] - 0.05], 0.014), 'hand' + s, COL.glove);
  }

  // --- head: face, ears, Type 90 helmet over a cloth cap with neck flaps
  add(limb([0, 1.42, 0.0], [0, 1.52, -0.005], 0.05), 'neck', COL.skin, { jitter: 0.02 });
  add(ell([0, 1.575, -0.008], [0.083, 0.1, 0.092], 18), 'head', COL.skin, { jitter: 0.02 });
  add(ell([0, 1.56, -0.088], [0.016, 0.02, 0.022], 8), 'head', 0xb88d68, { jitter: 0 });
  add(ell([0, 1.512, -0.07], [0.05, 0.022, 0.03], 10), 'head', 0xb48a66, { jitter: 0 });
  for (const x of [-1, 1]) {
    add(ell([0.03 * x, 1.585, -0.083], [0.013, 0.006, 0.006], 8), 'head', 0x231a14, { jitter: 0 });
    add(ell([0.034 * x, 1.6, -0.083], [0.018, 0.004, 0.006], 8), 'head', COL.hair, { jitter: 0 });
    add(ell([0.084 * x, 1.575, 0.0], [0.012, 0.026, 0.018], 8), 'head', 0xb88d68, { jitter: 0 });
  }
  // neck flaps hang from under the helmet to the collar
  add(cyl([0, 1.535, 0.025], 0.095, 0.115, 0.13, 16, true), 'head', COL.cap);
  // helmet: dome, short flared brim, the five-pointed star on the front
  add(new THREE.SphereGeometry(0.112, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.92, 1.08).translate(0, 1.615, 0.0), 'head', COL.helmet, { jitter: 0.03 });
  add(cyl([0, 1.613, 0.0], 0.118, 0.128, 0.018, 22, true).scale(1, 1, 1.06), 'head', COL.helmet, { jitter: 0.03 });
  add(new THREE.CylinderGeometry(0.022, 0.022, 0.004, 5).rotateX(Math.PI / 2).translate(0, 1.665, -0.112), 'head', COL.star, { jitter: 0 });
  add(limb([-0.07, 1.6, -0.06], [-0.05, 1.5, -0.07], 0.004), 'head', COL.leather, { jitter: 0 });
  add(limb([0.07, 1.6, -0.06], [0.05, 1.5, -0.07], 0.004), 'head', COL.leather, { jitter: 0 });

  return mergeGeometries(P);
}

/** Arisaka Type 38 with Type 30 bayonet. Local frame: grip (wrist of the stock) at the origin, muzzle toward -z. */
function buildRifle() {
  const P = [];
  const add = (g, color, jitter = 0.04) => {
    g = g.index ? g.toNonIndexed() : g;
    g.deleteAttribute('uv');
    const n = g.attributes.position.count, col = new Float32Array(n * 3), c = _c.set(color);
    for (let i = 0; i < n; i++) { const k = 1 + (Math.random() - 0.5) * jitter; col[i * 3] = c.r * k; col[i * 3 + 1] = c.g * k; col[i * 3 + 2] = c.b * k; }
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    P.push(g);
  };
  const wood = 0x6b4426, metal = 0x26272a, steel = 0x8d9195;
  add(box([0, -0.035, 0.19], [0.042, 0.1, 0.3], [-0.12, 0, 0]), wood);
  add(box([0, -0.085, 0.33], [0.044, 0.13, 0.02], [-0.12, 0, 0]), metal);
  add(box([0, -0.004, -0.3], [0.036, 0.042, 0.62]), wood);
  add(box([0, 0.02, -0.25], [0.03, 0.02, 0.36]), wood);
  add(cyl([0, 0.024, 0.0], 0.0145, 0.0145, 0.17, 12).rotateX(Math.PI / 2).translate(0, 0, -0.06), metal, 0.02);
  add(cyl([0, 0, 0], 0.009, 0.009, 0.78, 10).rotateX(Math.PI / 2).translate(0, 0.024, -0.47), metal, 0.02);
  add(limb([0.0, 0.03, 0.035], [0.055, 0.0, 0.04], 0.005), metal, 0.02);
  add(ell([0.058, -0.004, 0.04], [0.011, 0.011, 0.011], 8), metal, 0.02);
  add(box([0, -0.035, -0.1], [0.02, 0.03, 0.06]), metal);
  for (const z of [-0.42, -0.6]) add(cyl([0, 0, 0], 0.022, 0.022, 0.016, 10).rotateX(Math.PI / 2).translate(0, 0.005, z), metal, 0.02);
  // bayonet: grip ring on the muzzle, hilt, long single-edged blade
  add(box([0, 0.0, -0.84], [0.016, 0.03, 0.06]), metal);
  add(box([0, 0.005, -1.07], [0.004, 0.024, 0.4]), steel, 0.08);
  add(box([0, 0.005, -1.275], [0.004, 0.012, 0.03], [0.6, 0, 0]), steel, 0.08);
  return mergeGeometries(P);
}

let BODY = null, RIFLE = null;
const bodyMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.93, metalness: 0 });
const rifleMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.35 });

/** Grip points on the rifle (rifle-local) for the two hands. */
export const RIFLE_GRIP = { R: new V3(0, -0.02, 0.03), L: new V3(0, -0.012, -0.27), muzzle: new V3(0, 0.024, -0.86), butt: new V3(0, -0.06, 0.33) };

export function createSoldier() {
  // Primitives already carry smooth normals on wool/skin and hard edges on boxes.
  if (!BODY) { BODY = buildBody(); RIFLE = buildRifle(); }
  const object = new THREE.Group();
  const mesh = new THREE.SkinnedMesh(BODY, bodyMat);
  mesh.castShadow = true;
  mesh.frustumCulled = false;
  const bones = {};
  for (const [name, parent, p] of SPEC) {
    const b = new THREE.Bone();
    b.name = name;
    const pp = parent ? BONE_POS[parent] : [0, 0, 0];
    b.position.set(p[0] - pp[0], p[1] - pp[1], p[2] - pp[2]);
    (parent ? bones[parent] : mesh).add(b);
    bones[name] = b;
  }
  mesh.updateMatrixWorld(true);
  mesh.bind(new THREE.Skeleton(SPEC.map(([n]) => bones[n])));
  object.add(mesh);
  const rifle = new THREE.Mesh(RIFLE, rifleMat);
  rifle.castShadow = true;
  rifle.frustumCulled = false;
  object.add(rifle);
  return {
    object, mesh, bones, rifle,
    state: { eyeshine: 0 },
    stats: { triangles: BODY.attributes.position.count / 3 + RIFLE.attributes.position.count / 3 },
    update() {},
  };
}
