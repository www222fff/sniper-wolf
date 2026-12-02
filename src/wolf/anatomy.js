// Gray wolf (Canis lupus) anatomy in its bind pose.
// Frame: metres, y up, the wolf faces -z, origin on the ground under the body.
// Shoulder height ~0.80 m, body length ~0.9 m (chest to rump), tail ~0.45 m.
//
// Shapes are authored in a "design" space and mapped to the model by two warps:
//   W(p): compresses everything behind the withers (z > 0) to wolf proportions;
//   H(p): scales the head about the head joint.
// Coat masks are evaluated in design space so their thresholds stay readable.
import { SDFModel, ellipsoid, roundCone, sphere, carved } from './sdf.js';

const BODY_Z = 0.86;
const HEAD_S = 1.2;
const HEAD_PIVOT = [0, 0.9, -0.655];

const W = ([x, y, z]) => [x, y, z > 0 ? z * BODY_Z : z];
const H = ([x, y, z]) => [
  HEAD_PIVOT[0] + (x - HEAD_PIVOT[0]) * HEAD_S,
  HEAD_PIVOT[1] + (y - HEAD_PIVOT[1]) * HEAD_S,
  HEAD_PIVOT[2] + (z - HEAD_PIVOT[2]) * HEAD_S,
];
const Hinv = ([x, y, z]) => [
  HEAD_PIVOT[0] + (x - HEAD_PIVOT[0]) / HEAD_S,
  HEAD_PIVOT[1] + (y - HEAD_PIVOT[1]) / HEAD_S,
  HEAD_PIVOT[2] + (z - HEAD_PIVOT[2]) / HEAD_S,
];
const hs = (r) => r * HEAD_S;
/** Maps a design-space head point to model space. */
export const headPoint = H;
export const HEAD_SCALE = HEAD_S;

// Lip line, authored in design space and mapped to model space.
const LIP0 = { cornerZ: -0.725, y0: 0.872, slope: 0.02 };
const lipY0 = (z) => LIP0.y0 + (z - LIP0.cornerZ) * LIP0.slope;
export const LIP = { cornerZ: H([0, 0, LIP0.cornerZ])[2], y0: H([0, LIP0.y0, 0])[1], slope: LIP0.slope };
export const lipY = (z) => LIP.y0 + (z - LIP.cornerZ) * LIP.slope;

const EYE0 = { x: 0.04, y: 0.936, z: -0.772 };
const eyeC = H([EYE0.x, EYE0.y, EYE0.z]);
export const EYE = { x: eyeC[0], y: eyeC[1], z: eyeC[2], r: 0.0128 };

export const TAIL = [
  [0, 0.73, 0.5], [0, 0.645, 0.6], [0, 0.53, 0.665], [0, 0.41, 0.695], [0, 0.3, 0.705],
].map(W);

// [name, x, y, z, parent] in design space. Left side is +x; *L bones are mirrored.
const BONE_TABLE = [
  ['root', 0, 0, 0, null],
  ['pelvis', 0, 0.71, 0.36, 'root'],
  ['spine1', 0, 0.72, 0.16, 'pelvis'],
  ['spine2', 0, 0.735, -0.04, 'spine1'],
  ['chest', 0, 0.74, -0.25, 'spine2'],
  ['neck1', 0, 0.75, -0.45, 'chest'],
  ['neck2', 0, 0.82, -0.56, 'neck1'],
  ['head', ...HEAD_PIVOT, 'neck2'],
  ['jaw', 0, 0.885, -0.675, 'head'],
  ['earL', 0.05, 0.972, -0.665, 'head'],
  ['scapulaL', 0.075, 0.76, -0.33, 'chest'],
  ['humerusL', 0.105, 0.6, -0.42, 'scapulaL'],
  ['radiusL', 0.1, 0.43, -0.33, 'humerusL'],
  ['metacarpL', 0.095, 0.13, -0.36, 'radiusL'],
  ['pawL', 0.095, 0.045, -0.38, 'metacarpL'],
  ['femurL', 0.095, 0.655, 0.38, 'pelvis'],
  ['tibiaL', 0.105, 0.42, 0.3, 'femurL'],
  ['metatarsL', 0.1, 0.205, 0.48, 'tibiaL'],
  ['pawHL', 0.1, 0.045, 0.44, 'metatarsL'],
  ['tail1', 0, 0.73, 0.5, 'pelvis'],
  ['tail2', 0, 0.645, 0.6, 'tail1'],
  ['tail3', 0, 0.53, 0.665, 'tail2'],
  ['tail4', 0, 0.41, 0.695, 'tail3'],
];
const HEAD_BONES = new Set(['jaw', 'earL']);

export const BONES = (() => {
  const out = [];
  const mirror = (n) => (n && /L$/.test(n) && n !== 'pelvis' ? n.slice(0, -1) + 'R' : n);
  for (const [name, x, y, z, parent] of BONE_TABLE) {
    const p = HEAD_BONES.has(name) ? H([x, y, z]) : W([x, y, z]);
    out.push({ name, pos: p, parent });
    if (/L$/.test(name) && x !== 0) out.push({ name: mirror(name), pos: [-p[0], p[1], p[2]], parent: mirror(parent) });
  }
  return out;
})();

export const BONE_POS = Object.fromEntries(BONES.map((b) => [b.name, b.pos]));

/** Builds the body SDF; every additive primitive names the bone that carries it. */
export function buildBodyModel() {
  const m = new SDFModel();
  const both = (fn) => { fn(1, 'L'); fn(-1, 'R'); };
  const P = BONE_POS;
  const mx = (p, s) => [p[0] * s, p[1], p[2]];
  // body helpers (design space -> W)
  const E = (c, r, rot, k, bone, tag = 'torso') => m.add(ellipsoid(W(c), r, rot), k, bone, tag);
  const C = (a, b, r1, r2, k, bone, tag = 'torso') => m.add(roundCone(W(a), W(b), r1, r2), k, bone, tag);
  // head helpers (design space -> H)
  const hE = (c, r, rot, k, bone = 'head', tag = 'head') => m.add(ellipsoid(H(c), r.map(hs), rot), k, bone, tag);
  const hC = (a, b, r1, r2, k, bone = 'head', tag = 'head') => m.add(roundCone(H(a), H(b), hs(r1), hs(r2)), k, bone, tag);

  // Torso: deep narrow chest, distinct withers, tucked belly, sloping croup
  E([0, 0.63, -0.12], [0.118, 0.165, 0.17], 0, 0.06, 'spine2');
  E([0, 0.6, -0.3], [0.128, 0.2, 0.2], 0, 0.06, 'chest');
  E([0, 0.56, -0.405], [0.105, 0.15, 0.125], 0, 0.05, 'chest');
  E([0, 0.745, -0.32], [0.092, 0.09, 0.16], 0, 0.05, 'chest');
  both((s, L) => E([0.08 * s, 0.655, -0.37], [0.052, 0.125, 0.088], 0.45, 0.04, 'scapula' + L));
  E([0, 0.665, 0.06], [0.102, 0.112, 0.2], 0, 0.06, 'spine1');
  C([0, 0.718, -0.08], [0, 0.722, 0.3], 0.085, 0.09, 0.05, 'spine1');
  E([0, 0.695, 0.37], [0.104, 0.105, 0.14], 0.12, 0.05, 'pelvis');
  both((s, L) => {
    E([0.08 * s, 0.575, 0.385], [0.064, 0.15, 0.105], 0.3, 0.04, 'femur' + L);
    E([0.06 * s, 0.615, 0.47], [0.06, 0.1, 0.07], 0, 0.035, 'femur' + L);
  });

  // Neck: short and thick
  m.add(roundCone([0, 0.7, -0.42], [0, 0.79, -0.52], 0.14, 0.125), 0.05, 'neck1', 'neck');
  m.add(roundCone([0, 0.79, -0.52], [0, 0.872, -0.615], 0.125, 0.105), 0.04, 'neck2', 'neck');
  m.add(ellipsoid([0, 0.73, -0.53], [0.078, 0.088, 0.1]), 0.04, 'neck1', 'neck');

  // Head: broad skull and cheeks, deep blunt muzzle
  hE([0, 0.935, -0.69], [0.072, 0.068, 0.095], 0, 0.03);
  hE([0, 0.915, -0.635], [0.07, 0.076, 0.065], 0, 0.03);
  both((s) => hE([0.052 * s, 0.902, -0.712], [0.045, 0.05, 0.064], 0, 0.025));
  hE([0, 0.936, -0.758], [0.05, 0.033, 0.042], 0, 0.02);
  hC([0, 0.907, -0.765], [0, 0.889, -0.925], 0.05, 0.035, 0.02, 'head', 'muzzle');
  both((s) => hC([0.028 * s, 0.885, -0.765], [0.019 * s, 0.873, -0.91], 0.035, 0.023, 0.015, 'head', 'muzzle'));
  hC([0, 0.865, -0.725], [0, 0.862, -0.91], 0.034, 0.022, 0.015, 'jaw', 'muzzle');
  both((s) => hC([0.043 * s, 0.877, -0.685], [0.022 * s, 0.866, -0.87], 0.023, 0.016, 0.02, 'jaw', 'muzzle'));

  // Ears: broad-based, rounded tips, cupped fronts
  both((s, L) => {
    const ear = roundCone(H([0.05 * s, 0.968, -0.665]), H([0.07 * s, 1.052, -0.662]), hs(0.036), hs(0.009), 2.5);
    const cup = sphere(H([0.06 * s, 0.995, -0.69]), hs(0.03));
    m.add(carved(ear, cup, 0.008), 0.015, 'ear' + L, 'ear');
  });

  // Forelegs: muscular forearm, strong pasterns
  both((s, L) => {
    const S = mx(P.humerusL, s), El = mx(P.radiusL, s), Ca = mx(P.metacarpL, s), Wr = mx(P.pawL, s);
    m.add(roundCone(S, El, 0.07, 0.055), 0.04, 'humerus' + L, 'leg');
    m.add(ellipsoid([0.097 * s, 0.5, -0.352], [0.05, 0.09, 0.065]), 0.03, 'humerus' + L, 'leg');
    m.add(roundCone(El, Ca, 0.052, 0.034), 0.02, 'radius' + L, 'leg');
    m.add(ellipsoid([0.1 * s, 0.36, -0.335], [0.042, 0.07, 0.045]), 0.025, 'radius' + L, 'leg');
    m.add(sphere([0.1 * s, 0.435, -0.302], 0.03), 0.02, 'radius' + L, 'leg');
    m.add(roundCone(Ca, Wr, 0.031, 0.028), 0.012, 'metacarp' + L, 'leg');
    m.add(ellipsoid([0.095 * s, 0.027, -0.405], [0.034, 0.027, 0.045]), 0.015, 'paw' + L, 'paw');
    for (const [dx, z] of [[-0.021, -0.428], [-0.008, -0.442], [0.008, -0.442], [0.021, -0.428]]) {
      m.add(sphere([(0.095 + dx) * s, 0.017, z], 0.0145), 0.008, 'paw' + L, 'paw');
    }
  });

  // Hind legs: heavy thigh, lean gaskin, long hock
  both((s, L) => {
    const Hp = mx(P.femurL, s), K = mx(P.tibiaL, s), A = mx(P.metatarsL, s), Wr = mx(P.pawHL, s);
    m.add(roundCone(Hp, K, 0.062, 0.048), 0.04, 'femur' + L, 'leg');
    m.add(roundCone(K, A, 0.054, 0.031), 0.02, 'tibia' + L, 'leg');
    m.add(ellipsoid(W([0.1 * s, 0.33, 0.39]), [0.042, 0.085, 0.052], -0.7), 0.025, 'tibia' + L, 'leg');
    m.add(sphere(W([0.1 * s, 0.212, 0.497]), 0.023), 0.012, 'metatars' + L, 'leg');
    m.add(roundCone(A, Wr, 0.028, 0.026), 0.012, 'metatars' + L, 'leg');
    m.add(ellipsoid(W([0.1 * s, 0.026, 0.42]), [0.032, 0.026, 0.042]), 0.015, 'pawH' + L, 'paw');
    for (const [dx, z] of [[-0.02, 0.398], [-0.008, 0.386], [0.008, 0.386], [0.02, 0.398]]) {
      m.add(sphere(W([(0.1 + dx) * s, 0.017, z]), 0.014), 0.008, 'pawH' + L, 'paw');
    }
  });

  // Tail core (the brush comes from long fur)
  const tr = [[0.045, 0.038], [0.038, 0.031], [0.031, 0.024], [0.024, 0.014]];
  for (let i = 0; i < 4; i++) {
    m.add(roundCone(TAIL[i], TAIL[i + 1], tr[i][0], tr[i][1]), i === 0 ? 0.03 : 0.02, 'tail' + (i + 1), 'tail');
  }

  // Almond eye sockets, outer corner raised; lids overlap the eyeball
  both((s) => m.sub(ellipsoid(H([EYE0.x * s, EYE0.y, EYE0.z]), [0.0168, 0.0098, 0.016].map(hs), [0, 0.3 * s, 0.28 * s]), 0.004));

  return m;
}

export function buildNoseModel() {
  // rhinarium: a wide, shallow wedge with a flat front pad, side-slit nostrils and a philtrum
  const m = new SDFModel();
  m.add(ellipsoid(H([0, 0.8915, -0.946]), [0.0182, 0.0118, 0.0118].map(hs)), 0, 'head');
  m.add(ellipsoid(H([0, 0.8975, -0.938]), [0.0158, 0.0085, 0.017].map(hs), 0.12), 0.007, 'head');
  m.sub(ellipsoid(H([0, 0.892, -0.9715]), [0.06, 0.05, 0.0105].map(hs), -0.12), 0.004);
  for (const s of [1, -1]) {
    m.sub(ellipsoid(H([0.0085 * s, 0.8895, -0.9585]), [0.0052, 0.0026, 0.0048].map(hs), [0.15, 0.35 * s, 0.55 * s]), 0.002);
    m.sub(ellipsoid(H([0.0145 * s, 0.8865, -0.954]), [0.0036, 0.0014, 0.004].map(hs), [0, 0.5 * s, 0.25 * s]), 0.0015);
  }
  m.sub(ellipsoid(H([0, 0.881, -0.9595]), [0.0013, 0.0075, 0.006].map(hs)), 0.0012);
  return m;
}

// ---------------------------------------------------------------------------
// Coat: colour, fur length, comb direction and guard-hair tip darkness,
// evaluated once per vertex in the bind pose.

const ss = (e0, e1, x) => {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
};
const mix = (a, b, t) => a + (b - a) * t;
const mix3 = (a, b, t) => [mix(a[0], b[0], t), mix(a[1], b[1], t), mix(a[2], b[2], t)];

function hash3(x, y, z) {
  const s = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453;
  return s - Math.floor(s);
}
function noise3(x, y, z) {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
  const xf = x - xi, yf = y - yi, zf = z - zi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf), w = zf * zf * (3 - 2 * zf);
  let r = 0;
  for (let c = 0; c < 8; c++) {
    const dx = c & 1, dy = (c >> 1) & 1, dz = (c >> 2) & 1;
    const h = hash3(xi + dx, yi + dy, zi + dz);
    r += h * (dx ? u : 1 - u) * (dy ? v : 1 - v) * (dz ? w : 1 - w);
  }
  return r;
}

const srgb = (hex) => {
  const c = [(hex >> 16) & 255, (hex >> 8) & 255, hex & 255].map((v) => v / 255);
  return c.map((v) => (v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4)));
};
export const PALETTE = {
  coat: srgb(0xa8957d),
  grizzle: srgb(0xd8cdbb),
  saddle: srgb(0x4b443d),
  cream: srgb(0xefe7d8),
  warm: srgb(0xc29a70),
  cinnamon: srgb(0xb68b5e),
  head: srgb(0xa89884),
  dark: srgb(0x2a231d),
  black: srgb(0x100d0c),
  earBack: srgb(0xa07c58),
};

function distToSegment(px, py, pz, a, b) {
  const abx = b[0] - a[0], aby = b[1] - a[1], abz = b[2] - a[2];
  const apx = px - a[0], apy = py - a[1], apz = pz - a[2];
  const t = Math.max(0, Math.min(1, (apx * abx + apy * aby + apz * abz) / (abx * abx + aby * aby + abz * abz)));
  const dx = apx - abx * t, dy = apy - aby * t, dz = apz - abz * t;
  return { d: Math.sqrt(dx * dx + dy * dy + dz * dz), t };
}

function tailInfo(x, y, z) {
  let best = { d: Infinity, u: 0, dir: [0, 0, 1] };
  for (let i = 0; i < TAIL.length - 1; i++) {
    const r = distToSegment(x, y, z, TAIL[i], TAIL[i + 1]);
    if (r.d < best.d) {
      const a = TAIL[i], b = TAIL[i + 1];
      const l = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
      best = { d: r.d, u: (i + r.t) / (TAIL.length - 1), dir: [(b[0] - a[0]) / l, (b[1] - a[1]) / l, (b[2] - a[2]) / l] };
    }
  }
  return best;
}

/** Returns { color:[r,g,b] linear, fur: metres, comb:[x,y,z], tip: 0..1 } for a model-space vertex. */
export function coatAt(mx_, my_, mz_, nx, ny, nz) {
  const tail = tailInfo(mx_, my_, mz_);
  // design-space coordinates: head masks use the unscaled head, body masks the unwarped body
  const inHead = mz_ < -0.6 && my_ > 0.8;
  const [x, y, z] = inHead ? Hinv([mx_, my_, mz_]) : [mx_, my_, mz_ > 0 ? mz_ / BODY_Z : mz_];
  const ax = Math.abs(x);
  const n1 = noise3(x * 6 + 1.3, y * 6, z * 6);
  const n2 = noise3(x * 38, y * 38 + 7, z * 38);

  const tailF = (1 - ss(0.035, 0.07, tail.d)) * ss(0.42, 0.46, mz_);
  const head = ss(-0.6, -0.665, z) * ss(0.8, 0.86, y);
  const muzzle = ss(-0.755, -0.79, z) * head;
  const legLow = ss(0.45, 0.3, y) * (1 - tailF);
  const pawF = ss(0.075, 0.045, y);
  const torsoBand = ss(0.4, 0.48, y) * (1 - head) * (1 - tailF);
  const under = ss(-0.05, -0.6, ny) * ss(0.75, 0.6, y) * torsoBand;
  const dorsal = ss(0.1, 0.65, ny) * ss(0.64, 0.75, y) * (1 - head) * (1 - tailF);
  const saddle = dorsal * ss(-0.5, -0.32, z) * ss(0.52, 0.36, z);
  const chestFront = ss(-0.36, -0.5, z) * ss(0.84, 0.62, y) * ss(0.05, -0.55, nz) * ss(0.12, 0.05, ax) * (1 - head);
  const mane = ss(-0.3, -0.4, z) * ss(-0.72, -0.63, z) * ss(0.6, 0.72, y) * (1 - muzzle);
  const cheek = head * ss(0.03, 0.056, ax) * ss(0.94, 0.888, y) * ss(-0.785, -0.735, z);
  const ear = ss(0.966, 0.985, y) * ss(0.018, 0.032, ax) * ss(-0.62, -0.64, z) * ss(-0.72, -0.7, z);
  const earInner = ear * ss(-0.1, -0.5, nz);
  const lipD = Math.abs(y - lipY0(z));
  const lipW = mix(0.0018, 0.0011, ss(-0.84, -0.93, z));
  const lip = (1 - ss(lipW, lipW * 2, lipD)) * ss(LIP0.cornerZ - 0.004, LIP0.cornerZ - 0.016, z) * head;
  const eyeD = Math.hypot(ax - EYE0.x, (y - EYE0.y) * 1.3, z - EYE0.z);
  const eyeLine = 1 - ss(0.0165, 0.0205, eyeD);
  const brow = 1 - ss(0.005, 0.011, Math.hypot(ax - 0.03, y - 0.957, z + 0.762));
  const noseZone = ss(-0.942, -0.95, z) * head * ss(0.874, 0.882, y);
  const pad = ss(0.014, 0.006, my_) * ss(-0.3, -0.7, ny);
  const foreStripe = legLow * ss(-0.25, -0.3, z) * ss(-0.45, -0.75, nz) * ss(0.12, 0.16, y) * ss(0.4, 0.34, y);
  const legInner = legLow * ss(0.0, -0.6, nx * Math.sign(x || 1));

  // Colour
  let c = mix3(PALETTE.coat, PALETTE.grizzle, ss(0.4, 0.8, n2) * 0.5);
  c = mix3(c, PALETTE.saddle, saddle * 0.62);
  c = mix3(c, PALETTE.saddle, mane * dorsal * 0.35);
  c = mix3(c, PALETTE.warm, ss(-0.2, 0.35, -ny) * torsoBand * 0.35);
  c = mix3(c, PALETTE.cream, Math.max(under, chestFront) * 1.0);
  c = mix3(c, PALETTE.cinnamon, legLow * 0.45);
  c = mix3(c, PALETTE.cream, legInner * 0.75);
  c = mix3(c, PALETTE.dark, foreStripe * 0.55);
  c = mix3(c, PALETTE.warm, pawF * 0.5);
  c = mix3(c, PALETTE.black, ss(0.62, 0.9, n2) * Math.max(dorsal, mane * 0.6) * 0.35);
  c = mix3(c, mix3(PALETTE.head, PALETTE.grizzle, ss(0.5, 0.8, n2) * 0.5), head * (1 - cheek));
  c = mix3(c, PALETTE.cream, cheek * 0.95);
  c = mix3(c, PALETTE.warm, muzzle * ss(0.875, 0.905, y) * 0.4);
  c = mix3(c, PALETTE.cream, muzzle * ss(0.888, 0.874, y));
  c = mix3(c, PALETTE.cream, brow * head * 0.9);
  c = mix3(c, PALETTE.earBack, ear * (1 - earInner));
  c = mix3(c, PALETTE.cream, earInner * 0.85);
  c = mix3(c, PALETTE.dark, ear * ss(1.03, 1.05, y));
  c = mix3(c, mix3(PALETTE.coat, PALETTE.grizzle, n2 * 0.6), tailF);
  c = mix3(c, PALETTE.saddle, tailF * ss(0.3, 0.8, ny) * ss(0.08, 0.14, tail.u) * ss(0.32, 0.24, tail.u));
  c = mix3(c, PALETTE.cream, tailF * ss(-0.3, -0.8, nz) * 0.45);
  c = mix3(c, PALETTE.black, tailF * ss(0.74, 0.84, tail.u));
  c = mix3(c, PALETTE.black, eyeLine * head);
  c = mix3(c, PALETTE.black, Math.max(lip, noseZone));
  c = mix3(c, PALETTE.black, pad);
  const tone = 0.93 + 0.14 * n1;
  c = [c[0] * tone, c[1] * tone, c[2] * tone];

  // Fur length (m)
  let f = 0.032;
  f = mix(f, 0.044, saddle);
  f = mix(f, 0.08, mane);
  f = mix(f, 0.06, chestFront);
  f = mix(f, 0.028, under * (1 - chestFront));
  f = mix(f, 0.014, legLow);
  f = mix(f, 0.006, pawF);
  f = mix(f, 0.012, head);
  const crown = ss(0.905, 0.95, y) * ss(-0.55, -0.62, z) * (1 - ear);
  f = mix(f, 0.015, crown);
  f = mix(f, 0.045, cheek * ss(-0.775, -0.73, z));
  f = mix(f, 0.0045, muzzle * (1 - cheek));
  f = mix(f, 0.008, ear);
  f = mix(f, 0.013, earInner);
  f = mix(f, 0.06 + 0.028 * Math.sin(Math.PI * Math.min(1, tail.u * 1.1)), tailF);
  f *= 1 - Math.max(lip * 0.8, noseZone, pad, eyeLine * 0.85);
  f *= 0.9 + 0.2 * n1;

  // Comb direction (projected onto the tangent plane)
  let cb = [0, -0.35, 1];
  cb = mix3(cb, [0, -1, 0.08], legLow);
  cb = mix3(cb, [0, -0.5, 1], mane);
  cb = mix3(cb, [0, 0.25, 1], head);
  cb = mix3(cb, [0, -0.1, 1], ss(0.905, 0.95, y) * ss(-0.55, -0.62, z));
  cb = mix3(cb, [Math.sign(x) * 0.6, -0.35, 1], cheek);
  cb = mix3(cb, [0, 1, 0.1], ear);
  cb = mix3(cb, tail.dir, tailF);
  const dn = cb[0] * nx + cb[1] * ny + cb[2] * nz;
  cb = [cb[0] - nx * dn, cb[1] - ny * dn, cb[2] - nz * dn];
  const cl = Math.hypot(cb[0], cb[1], cb[2]) || 1;
  cb = [cb[0] / cl, cb[1] / cl, cb[2] / cl];

  const tip = Math.min(1, 0.1 + saddle * 0.8 + mane * dorsal * 0.45 + tailF * 0.5 + head * 0.12);

  return { color: c, fur: f, comb: cb, tip };
}
