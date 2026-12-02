// Signed-distance primitives, a composable model, and a surface-nets mesher.
// Everything works on plain numbers so a full-body evaluation stays allocation-free.

export function smin(a, b, k) {
  if (k <= 0) return a < b ? a : b;
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - h * h * k * 0.25;
}

/** Smooth subtraction: a minus b. */
export function ssub(a, b, k) {
  return -smin(-a, b, k);
}

/** rot: rotation about x in radians, or [rx, ry, rz] Euler angles (XYZ order, like three.js). */
export function ellipsoid([cx, cy, cz], [rx, ry, rz], rot = 0) {
  const [ex, ey, ez] = Array.isArray(rot) ? rot : [rot, 0, 0];
  const rotated = ex !== 0 || ey !== 0 || ez !== 0;
  // rows of R^T (world -> local), R = Rx * Ry * Rz
  const a = Math.cos(ex), b = Math.sin(ex), c = Math.cos(ey), d = Math.sin(ey), e = Math.cos(ez), f = Math.sin(ez);
  const R = [
    c * e, -c * f, d,
    a * f + b * e * d, a * e - b * f * d, -b * c,
    b * f - a * e * d, b * e + a * f * d, a * c,
  ];
  const m = Math.max(rx, ry, rz);
  const box = !rotated
    ? [cx - rx, cy - ry, cz - rz, cx + rx, cy + ry, cz + rz]
    : [cx - m, cy - m, cz - m, cx + m, cy + m, cz + m];
  const rmin = Math.min(rx, ry, rz);
  return {
    box,
    eval(x, y, z) {
      let px = x - cx, py = y - cy, pz = z - cz;
      if (rotated) {
        const lx = R[0] * px + R[3] * py + R[6] * pz;
        const ly = R[1] * px + R[4] * py + R[7] * pz;
        const lz = R[2] * px + R[5] * py + R[8] * pz;
        px = lx; py = ly; pz = lz;
      }
      const ax = px / rx, ay = py / ry, az = pz / rz;
      const k0 = Math.sqrt(ax * ax + ay * ay + az * az);
      const bx = ax / rx, by = ay / ry, bz = az / rz;
      const k1 = Math.sqrt(bx * bx + by * by + bz * bz);
      return k1 < 1e-9 ? -rmin : (k0 * (k0 - 1)) / k1;
    },
  };
}

export function sphere(c, r) {
  return ellipsoid(c, [r, r, r]);
}

/**
 * Capsule with different end radii (iq's round cone).
 * flatZ > 1 squashes the shape along world z around `a` (used for ears).
 */
export function roundCone(a, b, r1, r2, flatZ = 1) {
  const [ax, ay, az] = a, [bx, by, bz] = b;
  const bax = bx - ax, bay = by - ay, baz = (bz - az) * flatZ;
  const l2 = bax * bax + bay * bay + baz * baz;
  const rr = r1 - r2, a2 = l2 - rr * rr, il2 = 1 / l2;
  const m = Math.max(r1, r2);
  return {
    box: [
      Math.min(ax, bx) - m, Math.min(ay, by) - m, Math.min(az, bz) - m,
      Math.max(ax, bx) + m, Math.max(ay, by) + m, Math.max(az, bz) + m,
    ],
    eval(x, y, z) {
      const pax = x - ax, pay = y - ay, paz = (z - az) * flatZ;
      const yy = pax * bax + pay * bay + paz * baz;
      const zz = yy - l2;
      const xvx = pax * l2 - bax * yy, xvy = pay * l2 - bay * yy, xvz = paz * l2 - baz * yy;
      const x2 = xvx * xvx + xvy * xvy + xvz * xvz;
      const y2 = yy * yy * l2, z2 = zz * zz * l2;
      const k = Math.sign(rr) * rr * rr * x2;
      let d;
      if (Math.sign(zz) * a2 * z2 > k) d = Math.sqrt(x2 + z2) * il2 - r2;
      else if (Math.sign(yy) * a2 * y2 < k) d = Math.sqrt(x2 + y2) * il2 - r1;
      else d = (Math.sqrt(x2 * a2 * il2) + yy * rr) * il2 - r1;
      return d / flatZ;
    },
  };
}

/** A primitive with a local smooth subtraction applied only to itself. */
export function carved(prim, cutter, k) {
  return {
    box: prim.box,
    eval(x, y, z) {
      return ssub(prim.eval(x, y, z), cutter.eval(x, y, z), k);
    },
  };
}

const FIELD_FAR = 0.03;

export class SDFModel {
  constructor() {
    this.adds = [];
    this.subs = [];
  }

  add(prim, k, bone, tag = '') {
    const m = k + 0.012;
    const b = prim.box;
    this.adds.push({ prim, k, bone, tag, box: [b[0] - m, b[1] - m, b[2] - m, b[3] + m, b[4] + m, b[5] + m] });
  }

  sub(prim, k) {
    const m = k + 0.012;
    const b = prim.box;
    this.subs.push({ prim, k, box: [b[0] - m, b[1] - m, b[2] - m, b[3] + m, b[4] + m, b[5] + m] });
  }

  eval(x, y, z) {
    let d = FIELD_FAR;
    for (const e of this.adds) {
      const b = e.box;
      if (x < b[0] || y < b[1] || z < b[2] || x > b[3] || y > b[4] || z > b[5]) continue;
      d = smin(d, e.prim.eval(x, y, z), e.k);
    }
    for (const s of this.subs) {
      const b = s.box;
      if (x < b[0] || y < b[1] || z < b[2] || x > b[3] || y > b[4] || z > b[5]) continue;
      d = ssub(d, s.prim.eval(x, y, z), s.k);
    }
    return d;
  }

  gradient(x, y, z, out, e = 0.0006) {
    out[0] = this.eval(x + e, y, z) - this.eval(x - e, y, z);
    out[1] = this.eval(x, y + e, z) - this.eval(x, y - e, z);
    out[2] = this.eval(x, y, z + e) - this.eval(x, y, z - e);
    const l = Math.hypot(out[0], out[1], out[2]) || 1;
    out[0] /= l; out[1] /= l; out[2] /= l;
    return out;
  }

  bounds(pad = 0.02) {
    const b = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
    for (const e of this.adds) {
      for (let i = 0; i < 3; i++) {
        b[i] = Math.min(b[i], e.prim.box[i]);
        b[i + 3] = Math.max(b[i + 3], e.prim.box[i + 3]);
      }
    }
    return [b[0] - pad, b[1] - pad, b[2] - pad, b[3] + pad, b[4] + pad, b[5] + pad];
  }

  /** Samples the field on a regular grid by rasterising each primitive over its own box. */
  rasterize(h) {
    const [x0, y0, z0, x1, y1, z1] = this.bounds();
    const nx = Math.ceil((x1 - x0) / h) + 1, ny = Math.ceil((y1 - y0) / h) + 1, nz = Math.ceil((z1 - z0) / h) + 1;
    const field = new Float32Array(nx * ny * nz).fill(FIELD_FAR);
    const pass = (entries, combine) => {
      for (const e of entries) {
        const b = e.box;
        const i0 = Math.max(0, Math.floor((b[0] - x0) / h)), i1 = Math.min(nx - 1, Math.ceil((b[3] - x0) / h));
        const j0 = Math.max(0, Math.floor((b[1] - y0) / h)), j1 = Math.min(ny - 1, Math.ceil((b[4] - y0) / h));
        const k0 = Math.max(0, Math.floor((b[2] - z0) / h)), k1 = Math.min(nz - 1, Math.ceil((b[5] - z0) / h));
        for (let k = k0; k <= k1; k++) {
          const z = z0 + k * h;
          for (let j = j0; j <= j1; j++) {
            const y = y0 + j * h;
            let idx = i0 + nx * (j + ny * k);
            for (let i = i0; i <= i1; i++, idx++) {
              field[idx] = combine(field[idx], e.prim.eval(x0 + i * h, y, z), e.k);
            }
          }
        }
      }
    };
    pass(this.adds, smin);
    pass(this.subs, ssub);
    return { field, nx, ny, nz, origin: [x0, y0, z0], h };
  }
}

const CORNERS = [
  [0, 0, 0], [1, 0, 0], [0, 1, 0], [1, 1, 0],
  [0, 0, 1], [1, 0, 1], [0, 1, 1], [1, 1, 1],
];
const EDGES = [
  [0, 1], [2, 3], [4, 5], [6, 7],
  [0, 2], [1, 3], [4, 6], [5, 7],
  [0, 4], [1, 5], [2, 6], [3, 7],
];

/**
 * Surface nets over a rasterised field. Vertices are projected onto the exact
 * zero set with Newton steps and get analytic (gradient) normals; every quad's
 * winding is checked against the gradient so the outside is front-facing.
 */
export function surfaceNets(model, h) {
  const { field, nx, ny, nz, origin } = model.rasterize(h);
  const [ox, oy, oz] = origin;
  const cnx = nx - 1, cny = ny - 1;
  const cellVert = new Int32Array(cnx * cny * (nz - 1)).fill(-1);
  const pos = [];
  const vals = new Float32Array(8);

  for (let k = 0; k < nz - 1; k++) {
    for (let j = 0; j < ny - 1; j++) {
      for (let i = 0; i < nx - 1; i++) {
        let mask = 0;
        for (let c = 0; c < 8; c++) {
          const [dx, dy, dz] = CORNERS[c];
          const v = field[(i + dx) + nx * ((j + dy) + ny * (k + dz))];
          vals[c] = v;
          if (v < 0) mask |= 1 << c;
        }
        if (mask === 0 || mask === 255) continue;
        let sx = 0, sy = 0, sz = 0, n = 0;
        for (const [a, b] of EDGES) {
          const va = vals[a], vb = vals[b];
          if ((va < 0) === (vb < 0)) continue;
          const t = va / (va - vb);
          const ca = CORNERS[a], cb = CORNERS[b];
          sx += ca[0] + (cb[0] - ca[0]) * t;
          sy += ca[1] + (cb[1] - ca[1]) * t;
          sz += ca[2] + (cb[2] - ca[2]) * t;
          n++;
        }
        cellVert[i + cnx * (j + cny * k)] = pos.length / 3;
        pos.push(ox + (i + sx / n) * h, oy + (j + sy / n) * h, oz + (k + sz / n) * h);
      }
    }
  }

  // Project onto the true surface and take gradient normals.
  const vcount = pos.length / 3;
  const positions = new Float32Array(pos);
  const normals = new Float32Array(vcount * 3);
  const g = [0, 0, 0];
  for (let v = 0; v < vcount; v++) {
    const x0 = positions[v * 3], y0 = positions[v * 3 + 1], z0 = positions[v * 3 + 2];
    let x = x0, y = y0, z = z0;
    for (let it = 0; it < 3; it++) {
      const d = model.eval(x, y, z);
      model.gradient(x, y, z, g);
      x -= g[0] * d; y -= g[1] * d; z -= g[2] * d;
    }
    const mx = x - x0, my = y - y0, mz = z - z0;
    const ml = Math.hypot(mx, my, mz);
    if (ml > h) { const s = h / ml; x = x0 + mx * s; y = y0 + my * s; z = z0 + mz * s; }
    positions[v * 3] = x; positions[v * 3 + 1] = y; positions[v * 3 + 2] = z;
    model.gradient(x, y, z, g);
    normals[v * 3] = g[0]; normals[v * 3 + 1] = g[1]; normals[v * 3 + 2] = g[2];
  }

  const indices = [];
  const cv = (i, j, k) => cellVert[i + cnx * (j + cny * k)];
  const emitQuad = (a, b, c, d) => {
    if (a < 0 || b < 0 || c < 0 || d < 0) return;
    // orientation check against vertex normals
    const P = positions, N = normals;
    const e1x = P[c * 3] - P[a * 3], e1y = P[c * 3 + 1] - P[a * 3 + 1], e1z = P[c * 3 + 2] - P[a * 3 + 2];
    const e2x = P[d * 3] - P[b * 3], e2y = P[d * 3 + 1] - P[b * 3 + 1], e2z = P[d * 3 + 2] - P[b * 3 + 2];
    // normal of quad a-b-c-d (diagonals cross product)
    const qx = e1y * e2z - e1z * e2y, qy = e1z * e2x - e1x * e2z, qz = e1x * e2y - e1y * e2x;
    const sx = N[a * 3] + N[b * 3] + N[c * 3] + N[d * 3];
    const sy = N[a * 3 + 1] + N[b * 3 + 1] + N[c * 3 + 1] + N[d * 3 + 1];
    const sz = N[a * 3 + 2] + N[b * 3 + 2] + N[c * 3 + 2] + N[d * 3 + 2];
    if (qx * sx + qy * sy + qz * sz < 0) { const t = b; b = d; d = t; }
    // split along the shorter diagonal
    const dac = e1x * e1x + e1y * e1y + e1z * e1z;
    const dbd = e2x * e2x + e2y * e2y + e2z * e2z;
    if (dac <= dbd) indices.push(a, b, c, a, c, d);
    else indices.push(b, c, d, b, d, a);
  };

  for (let k = 0; k < nz; k++) {
    for (let j = 0; j < ny; j++) {
      for (let i = 0; i < nx; i++) {
        const s0 = field[i + nx * (j + ny * k)] < 0;
        if (i < nx - 1 && j > 0 && k > 0 && j < ny - 1 && k < nz - 1) {
          const s1 = field[(i + 1) + nx * (j + ny * k)] < 0;
          if (s0 !== s1) emitQuad(cv(i, j - 1, k - 1), cv(i, j, k - 1), cv(i, j, k), cv(i, j - 1, k));
        }
        if (j < ny - 1 && i > 0 && k > 0 && i < nx - 1 && k < nz - 1) {
          const s1 = field[i + nx * ((j + 1) + ny * k)] < 0;
          if (s0 !== s1) emitQuad(cv(i - 1, j, k - 1), cv(i, j, k - 1), cv(i, j, k), cv(i - 1, j, k));
        }
        if (k < nz - 1 && i > 0 && j > 0 && i < nx - 1 && j < ny - 1) {
          const s1 = field[i + nx * (j + ny * (k + 1))] < 0;
          if (s0 !== s1) emitQuad(cv(i - 1, j - 1, k), cv(i, j - 1, k), cv(i, j, k), cv(i - 1, j, k));
        }
      }
    }
  }

  return { positions, normals, indices: Uint32Array.from(indices), grid: { nx, ny, nz } };
}
