// Concrete pillbox with a splayed embrasure, sandbags, icicles and a hanging lantern.
// Local frame: floor at y=0, the player stands near z=-0.55 looking down -z.
import * as THREE from 'three';

const ss = (e0, e1, x) => { const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0))); return t * t * (3 - 2 * t); };

export const BUNKER = {
  innerZ: -1.0, outerZ: -1.65,
  slitIn: { x: 1.25, y0: 1.38, y1: 1.72 },
  slitOut: { x: 2.1, y0: 1.06, y1: 1.98 },
  width: 2.7, back: 2.7, height: 2.35, wall: 0.6,
  eye: new THREE.Vector3(0, 1.55, -0.58),
};

function concreteTexture() {
  const S = 512, c = document.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d');
  const img = g.createImageData(S, S);
  const rnd = new Float32Array(S * S).map(() => Math.random());
  const val = (x, y, f) => {
    const fx = x * f, fy = y * f, ix = Math.floor(fx), iy = Math.floor(fy), tx = fx - ix, ty = fy - iy;
    const at = (i, j) => rnd[((j % S + S) % S) * S + ((i % S + S) % S)];
    const a = at(ix, iy), b = at(ix + 1, iy), cc = at(ix, iy + 1), d = at(ix + 1, iy + 1);
    const u = tx * tx * (3 - 2 * tx), v = ty * ty * (3 - 2 * ty);
    return a + (b - a) * u + (cc - a) * v + (a - b - cc + d) * u * v;
  };
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    let v = 0.55 + 0.18 * (val(x, y, 1 / 64) - 0.5) + 0.12 * (val(x, y, 1 / 16) - 0.5) + 0.08 * (rnd[y * S + x] - 0.5);
    v -= 0.1 * ss(0.62, 0.9, val(x * 0.25, y, 1 / 32)) * ss(0, 0.6, y / S);  // water streaks
    if (y % 128 < 2) v -= 0.12;                                               // formwork seams
    if (rnd[(y * 7 + x * 13) % (S * S)] > 0.9985) v -= 0.3;                   // pits
    const o = (y * S + x) * 4;
    img.data[o] = img.data[o + 1] = img.data[o + 2] = Math.max(0, Math.min(255, v * 255));
    img.data[o + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/** Adds a per-vertex `snow` attribute blend (0..1) toward packed snow. */
export function snowy(mat) {
  mat.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float snow;\nvarying float vSnow;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvSnow = snow;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vSnow;')
      .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.74, 0.79, 0.87), vSnow);');
  };
  mat.customProgramCacheKey = () => 'snowy-' + mat.type;
  return mat;
}

/** Geometry builder: quads with planar UVs (1 texture repeat per 1.6 m) and vertex colours. */
class Builder {
  constructor() { this.pos = []; this.nor = []; this.uv = []; this.snow = []; }
  quad(a, b, c, d, snow = 0) {
    const n = new THREE.Vector3().subVectors(b, a).cross(new THREE.Vector3().subVectors(d, a)).normalize();
    const ax = Math.abs(n.x), ay = Math.abs(n.y), az = Math.abs(n.z);
    const uvOf = (p) => (ay >= ax && ay >= az ? [p.x, p.z] : ax >= az ? [p.z, p.y] : [p.x, p.y]).map((v) => v / 1.6);
    for (const p of [a, b, c, a, c, d]) {
      this.pos.push(p.x, p.y, p.z);
      this.nor.push(n.x, n.y, n.z);
      this.uv.push(...uvOf(p));
      this.snow.push(snow * ss(0.5, 0.9, n.y));
    }
  }
  box(x0, y0, z0, x1, y1, z1, snow = 0) {
    const V = (x, y, z) => new THREE.Vector3(x, y, z);
    this.quad(V(x0, y1, z1), V(x1, y1, z1), V(x1, y1, z0), V(x0, y1, z0), snow); // top
    this.quad(V(x0, y0, z0), V(x1, y0, z0), V(x1, y0, z1), V(x0, y0, z1));       // bottom
    this.quad(V(x0, y0, z1), V(x1, y0, z1), V(x1, y1, z1), V(x0, y1, z1));       // +z
    this.quad(V(x1, y0, z0), V(x0, y0, z0), V(x0, y1, z0), V(x1, y1, z0));       // -z
    this.quad(V(x1, y0, z1), V(x1, y0, z0), V(x1, y1, z0), V(x1, y1, z1));       // +x
    this.quad(V(x0, y0, z0), V(x0, y0, z1), V(x0, y1, z1), V(x0, y1, z0));       // -x
  }
  geometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('snow', new THREE.Float32BufferAttribute(this.snow, 1));
    return g;
  }
}

function sandbagGeometry() {
  const g = new THREE.SphereGeometry(1, 16, 10);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    let x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const sq = (v, e) => Math.sign(v) * Math.pow(Math.abs(v), e);
    x = sq(x, 0.45) * 0.3; y = sq(y, 0.7) * 0.11; z = sq(z, 0.5) * 0.17;
    y -= 0.03 * (x / 0.3) ** 2;
    p.setXYZ(i, x, y, z);
  }
  g.computeVertexNormals();
  const n = g.attributes.normal, sn = new Float32Array(n.count);
  for (let i = 0; i < n.count; i++) sn[i] = ss(0.6, 0.9, n.getY(i)) * 0.75;
  g.setAttribute('snow', new THREE.BufferAttribute(sn, 1));
  return g;
}

export function createBunker(groundY, rnd = Math.random) {
  const B = BUNKER, group = new THREE.Group();
  group.position.y = groundY;
  const tex = concreteTexture();
  const concrete = snowy(new THREE.MeshStandardMaterial({
    map: tex, bumpMap: tex, bumpScale: 2.5, roughness: 0.94, color: 0x9aa0a8,
  }));

  const b = new Builder();
  const W = B.width, T = B.wall, Hh = B.height, zi = B.innerZ, zo = B.outerZ;
  const si = B.slitIn, so = B.slitOut;
  const V = (x, y, z) => new THREE.Vector3(x, y, z);
  // embrasure tunnel: inner rectangle to splayed outer rectangle
  const I = [V(-si.x, si.y0, zi), V(si.x, si.y0, zi), V(si.x, si.y1, zi), V(-si.x, si.y1, zi)];
  const O = [V(-so.x, so.y0, zo), V(so.x, so.y0, zo), V(so.x, so.y1, zo), V(-so.x, so.y1, zo)];
  b.quad(I[0], I[1], O[1], O[0], 0.9);  // sill (snow drifts in)
  b.quad(I[3], O[3], O[2], I[2]);       // lintel
  b.quad(I[1], I[2], O[2], O[1]);       // right jamb
  b.quad(I[0], O[0], O[3], I[3]);       // left jamb
  // inner face around the opening
  b.quad(V(-W, 0, zi), V(W, 0, zi), V(W, si.y0, zi), V(-W, si.y0, zi));
  b.quad(V(-W, si.y1, zi), V(W, si.y1, zi), V(W, Hh, zi), V(-W, Hh, zi));
  b.quad(V(-W, si.y0, zi), V(-si.x, si.y0, zi), V(-si.x, si.y1, zi), V(-W, si.y1, zi));
  b.quad(V(si.x, si.y0, zi), V(W, si.y0, zi), V(W, si.y1, zi), V(si.x, si.y1, zi));
  // outer face (normal -z)
  const Wo = W + T;
  b.quad(V(Wo, -0.4, zo), V(-Wo, -0.4, zo), V(-Wo, so.y0, zo), V(Wo, so.y0, zo));
  b.quad(V(Wo, so.y1, zo), V(-Wo, so.y1, zo), V(-Wo, Hh + 0.5, zo), V(Wo, Hh + 0.5, zo));
  b.quad(V(-so.x, so.y0, zo), V(-Wo, so.y0, zo), V(-Wo, so.y1, zo), V(-so.x, so.y1, zo));
  b.quad(V(Wo, so.y0, zo), V(so.x, so.y0, zo), V(so.x, so.y1, zo), V(Wo, so.y1, zo));
  // side walls, back wall, roof slab, floor
  b.box(-Wo, -0.4, zo, -W, Hh + 0.5, B.back + T, 0.7);
  b.box(W, -0.4, zo, Wo, Hh + 0.5, B.back + T, 0.7);
  b.box(-W, -0.4, B.back, W, Hh + 0.5, B.back + T, 0.7);
  b.box(-Wo - 0.15, Hh, zo - 0.25, Wo + 0.15, Hh + 0.55, B.back + T + 0.1, 1);
  b.box(-W, -0.3, zi, W, 0, B.back);
  const shell = new THREE.Mesh(b.geometry(), concrete);
  shell.castShadow = true;
  shell.receiveShadow = true;
  group.add(shell);

  // snow load on the roof
  const roofSnow = new THREE.Mesh(
    new THREE.BoxGeometry(2 * Wo + 0.5, 0.28, B.back + T - zo + 0.6, 8, 1, 8),
    new THREE.MeshStandardMaterial({ color: 0xdfe7f2, roughness: 0.9 }),
  );
  {
    const p = roofSnow.geometry.attributes.position;
    for (let i = 0; i < p.count; i++) if (p.getY(i) > 0) p.setY(i, p.getY(i) + 0.06 * Math.sin(p.getX(i) * 2.1) * Math.cos(p.getZ(i) * 1.7));
    roofSnow.geometry.computeVertexNormals();
  }
  roofSnow.position.set(0, Hh + 0.62, (zo + B.back + T) / 2);
  roofSnow.castShadow = roofSnow.receiveShadow = true;
  group.add(roofSnow);

  // sandbags flanking the opening outside
  const bagGeo = sandbagGeometry();
  const bagMat = snowy(new THREE.MeshStandardMaterial({ color: 0x5e5240, roughness: 1 }));
  const bags = new THREE.InstancedMesh(bagGeo, bagMat, 40);
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler();
  let n = 0;
  for (const side of [-1, 1]) for (let row = 0; row < 4; row++) for (let k = 0; k < 4; k++) {
    if (n >= 40) break;
    const x = side * (so.x + 0.32 + k * 0.56 + (row % 2) * 0.28);
    if (Math.abs(x) > Wo + 0.4) continue;
    const y = 0.11 + row * 0.2 + (row === 0 ? -0.05 : 0);
    if (y > so.y0 + 0.55) continue;
    e.set((rnd() - 0.5) * 0.08, (rnd() - 0.5) * 0.25, (rnd() - 0.5) * 0.06);
    m4.compose(new THREE.Vector3(x, y, zo - 0.22), q.setFromEuler(e), new THREE.Vector3(1, 1, 1));
    bags.setMatrixAt(n++, m4);
  }
  for (let k = 0; k < 7 && n < 40; k++) {
    e.set(0, (rnd() - 0.5) * 0.2, 0);
    m4.compose(new THREE.Vector3(-1.75 + k * 0.58, so.y0 - 0.12, zo - 0.3), q.setFromEuler(e), new THREE.Vector3(1, 0.9, 1));
    bags.setMatrixAt(n++, m4);
  }
  bags.count = n;
  bags.castShadow = bags.receiveShadow = true;
  group.add(bags);

  // icicles along the outer lintel
  const iceMat = new THREE.MeshStandardMaterial({ color: 0xb9d2ee, roughness: 0.3, metalness: 0, transparent: true, opacity: 0.8 });
  for (let i = 0; i < 14; i++) {
    // keep the sight line clear: icicles cluster towards the jambs
    const side = i % 2 ? 1 : -1, u = Math.pow(rnd(), 0.6);
    const x = side * (so.x - 0.08 - (1 - u) * 1.2);
    const len = 0.03 + Math.pow(rnd(), 2) * 0.1 * (0.4 + u);
    const ice = new THREE.Mesh(new THREE.ConeGeometry(0.006 + len * 0.07, len, 6), iceMat);
    ice.rotation.x = Math.PI;
    ice.position.set(x, so.y1 - len / 2 + 0.005, zo - 0.03);
    group.add(ice);
  }

  // hanging storm lantern behind the shooter
  const lantern = new THREE.Group();
  const glass = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.12, 12), new THREE.MeshStandardMaterial({ color: 0xffd9a0, emissive: 0xff9a40, emissiveIntensity: 2.2, roughness: 0.3 }));
  const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.065, 0.05, 12), new THREE.MeshStandardMaterial({ color: 0x2b2c2e, metalness: 0.8, roughness: 0.5 }));
  cap.position.y = 0.085;
  lantern.add(glass, cap);
  lantern.position.set(-1.6, 1.95, 1.2);
  group.add(lantern);
  const lamp = new THREE.PointLight(0xffa257, 3.2, 7, 1.6);
  lamp.position.copy(lantern.position);
  group.add(lamp);

  // muzzle flash light (pulsed by the rifle)
  const flash = new THREE.PointLight(0xffc27a, 0, 12, 2);
  flash.position.set(0.08, 1.5, -1.5);
  group.add(flash);

  let flicker = 0;
  const slitProbe = new THREE.Raycaster();
  const margin = 0.22, roam = B.slitIn.x - margin;
  return {
    group,
    flash,
    lamp,
    /** Stay on the firing line, clear of the inner wall and lantern. */
    constrainEye(p) {
      p.x = THREE.MathUtils.clamp(p.x, group.position.x - roam, group.position.x + roam);
      p.z = THREE.MathUtils.clamp(p.z, group.position.z + B.innerZ + margin, group.position.z + 0.15);
    },
    /** Use the same concrete mesh as the camera sees. Only the local wall can block this ray. */
    shotBlock(origin, direction) {
      slitProbe.set(origin, direction);
      slitProbe.far = 4;
      return slitProbe.intersectObject(shell, false)[0]?.point ?? null;
    },
    /** World-space point in front of the embrasure where wolves try to get at the shooter. */
    attackPoint: (x) => new THREE.Vector3(x, 0, zo - 1.7).add(group.position),
    /** Where a wolf stands to rear up against the sill sandbags at lateral offset x, facing +z. */
    rearSpot: (x) => ({
      x,
      stand: new THREE.Vector3(x, 0, zo - 0.33 - 0.78).add(group.position),
      paws: [1, -1].map((s) => new THREE.Vector3(x + 0.09 * s, so.y0 + 0.02, zo - 0.36).add(group.position)),
    }),
    update(dt, t) {
      flicker += dt;
      lamp.intensity = 3.0 + 0.35 * Math.sin(t * 13.1) * Math.sin(t * 7.3 + 1) + 0.2 * Math.sin(t * 31);
      lantern.rotation.z = Math.sin(t * 0.7) * 0.03;
      flash.intensity *= Math.exp(-dt * 38);
    },
  };
}
