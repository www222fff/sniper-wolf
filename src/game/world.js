// Snowfield world: analytic terrain, sky with moon/stars/aurora, conifer forest,
// rocks, distant mountains and moonlight. Everything is generated procedurally.
import * as THREE from 'three';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';

const ss = (e0, e1, x) => { const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0))); return t * t * (3 - 2 * t); };

function hash2(x, y) { const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return s - Math.floor(s); }
function vnoise(x, y) {
  const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const a = hash2(xi, yi), b = hash2(xi + 1, yi), c = hash2(xi, yi + 1), d = hash2(xi + 1, yi + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
function fbm(x, y, oct = 5) {
  let s = 0, a = 0.5, f = 1;
  for (let i = 0; i < oct; i++) { s += a * vnoise(x * f, y * f); f *= 2.03; a *= 0.5; }
  return s;
}

/** Seeded PRNG so the world looks the same every run. */
export function rng(seed) {
  let s = seed >>> 0;
  return () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

const ROLL0 = (fbm(3.1, -1.7) - 0.5) * 16;
/** Terrain height (m). The bunker sits at the origin on a low ridge facing -z. */
export function terrainHeight(x, z) {
  const r = Math.hypot(x, z);
  const rolling = (fbm(x * 0.0085 + 3.1, z * 0.0085 - 1.7) - 0.5) * 16 + (fbm(x * 0.035, z * 0.035, 3) - 0.5) * 1.6;
  const settle = ss(6, 45, r);
  const ridge = 3.0 * Math.exp(-(x * x) / (2 * 70 * 70)) * Math.exp(-((z - 4) ** 2) / (2 * 26 * 26));
  const rise = ss(230, 420, r) * 10;
  return ROLL0 * (1 - settle) + rolling * settle + ridge + rise;
}

function noiseTexture(size, fn, repeat) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  const img = g.createImageData(size, size);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const v = fn(x, y), o = (y * size + x) * 4;
    img.data[o] = img.data[o + 1] = img.data[o + 2] = v; img.data[o + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  if (repeat) t.repeat.set(repeat, repeat);
  return t;
}

function snowMaterial() {
  const grain = new Float32Array(256 * 256).map(() => Math.random());
  const blur = (x, y, r) => { let s = 0, n = 0; for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) { s += grain[((y + dy + 256) % 256) * 256 + ((x + dx + 256) % 256)]; n++; } return s / n; };
  const bump = noiseTexture(256, (x, y) => 255 * (0.5 * blur(x, y, 3) + 0.3 * blur(x, y, 1) + 0.2 * grain[y * 256 + x]));
  const mat = new THREE.MeshStandardMaterial({ color: 0xdde6f2, roughness: 0.88, bumpMap: bump, bumpScale: 1.4 });
  // world-space UVs + wind-sculpted drifts + moonlit glitter
  mat.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vSnowW;')
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvSnowW = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
varying vec3 vSnowW;
float sHash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }`)
      .replace('#include <bumpmap_pars_fragment>', `vec2 snowUv() { return vSnowW.xz * 0.55; }
${THREE.ShaderChunk.bumpmap_pars_fragment.replace(/vBumpMapUv/g, 'snowUv()')}`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
{
  float dist = length(cameraPosition - vSnowW);
  vec3 cell = floor(vSnowW * 38.0);
  float h = sHash(cell);
  vec3 vdir = normalize(cameraPosition - vSnowW);
  float tw = step(0.9965, h) * smoothstep(0.55, 1.0, fract(h * 91.7 + dot(vdir, vec3(9.1, 5.3, 7.7))));
  totalEmissiveRadiance += vec3(0.75, 0.82, 1.0) * tw * (1.0 - smoothstep(6.0, 40.0, dist)) * 1.6;
}`);
  };
  mat.customProgramCacheKey = () => 'snow-terrain';
  return mat;
}

function terrainMesh(mat, x0, x1, z0, z1, seg, dropY = 0) {
  const g = new THREE.PlaneGeometry(x1 - x0, z1 - z0, seg, Math.round(seg * (z1 - z0) / (x1 - x0))).rotateX(-Math.PI / 2);
  g.translate((x0 + x1) / 2, 0, (z0 + z1) / 2);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) p.setY(i, terrainHeight(p.getX(i), p.getZ(i)) - dropY);
  g.computeVertexNormals();
  const m = new THREE.Mesh(g, mat);
  m.receiveShadow = true;
  return m;
}

function skyDome() {
  const uniforms = {
    uTop: { value: new THREE.Color(0x02040b) },
    uHorizon: { value: new THREE.Color(0x101a2e) },
    uMoonDir: { value: new THREE.Vector3() },
    uTime: { value: 0 },
  };
  const mesh = new THREE.Mesh(
    new THREE.SphereGeometry(1400, 48, 24),
    new THREE.ShaderMaterial({
      uniforms, side: THREE.BackSide, depthWrite: false, fog: false,
      vertexShader: `varying vec3 vDir; void main(){ vDir = normalize(position); vec4 p = projectionMatrix * modelViewMatrix * vec4(position,1.0); gl_Position = p.xyww; }`,
      fragmentShader: `uniform vec3 uTop; uniform vec3 uHorizon; uniform vec3 uMoonDir; uniform float uTime; varying vec3 vDir;
        float hash(vec3 p){ p = fract(p*0.3183099+.1); p*=17.0; return fract(p.x*p.y*p.z*(p.x+p.y+p.z)); }
        float n2(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f);
          float a=hash(vec3(i,0.)), b=hash(vec3(i+vec2(1,0),0.)), c=hash(vec3(i+vec2(0,1),0.)), d=hash(vec3(i+vec2(1,1),0.));
          return mix(mix(a,b,f.x), mix(c,d,f.x), f.y); }
        void main(){
          vec3 d = normalize(vDir);
          float h = clamp(d.y, 0.0, 1.0);
          vec3 col = mix(uHorizon, uTop, pow(h, 0.42));
          float m = max(dot(d, normalize(uMoonDir)), 0.0);
          col += vec3(0.2,0.24,0.34) * pow(m, 8.0) * 0.4;
          col += vec3(2.6,2.55,2.4) * smoothstep(0.99955, 0.99975, m);
          vec3 sp = floor(d * 520.0);
          float s = hash(sp);
          float tw = 0.6 + 0.4 * sin(uTime * (2.0 + 4.0 * hash(sp + 7.0)) + s * 40.0);
          col += vec3(0.9,0.95,1.0) * step(0.9972, s) * smoothstep(0.03, 0.25, d.y) * (0.35 + 0.65*hash(sp+3.1)) * tw;
          // milky band
          float band = exp(-pow(dot(d, normalize(vec3(0.3, 0.6, -0.75))) * 3.2, 2.0));
          col += vec3(0.05,0.06,0.09) * band * n2(d.xz * 9.0 + d.y * 4.0) * smoothstep(0.05, 0.4, d.y);
          // aurora curtains low over the forest (north, -z)
          float az = atan(d.x, -d.z);
          float curtain = n2(vec2(az * 5.0 + uTime * 0.03, uTime * 0.05)) * 0.7 + n2(vec2(az * 13.0 - uTime * 0.05, 3.0)) * 0.3;
          float rays = 0.55 + 0.45 * sin(az * 90.0 + n2(vec2(az * 20.0, uTime * 0.1)) * 6.0);
          float alt = smoothstep(0.03, 0.12, d.y) * (1.0 - smoothstep(0.18, 0.42 + 0.1 * curtain, d.y));
          float front = smoothstep(-0.2, 0.6, -d.z);
          vec3 aur = mix(vec3(0.05, 0.6, 0.35), vec3(0.35, 0.15, 0.55), smoothstep(0.14, 0.34, d.y));
          float patchy = smoothstep(0.35, 0.8, n2(vec2(az * 2.2 - uTime * 0.02, 7.0)));
          col += aur * alt * front * pow(curtain, 2.6) * mix(0.6, 1.0, rays) * patchy * 0.16;
          gl_FragColor = vec4(col, 1.0);
        }`,
    }),
  );
  mesh.renderOrder = -10;
  mesh.frustumCulled = false;
  return { mesh, uniforms };
}

function coniferGeometry() {
  const parts = [];
  const tint = (g, fn) => {
    const p = g.attributes.position, n = g.attributes.normal;
    const col = new Float32Array(p.count * 3);
    for (let i = 0; i < p.count; i++) {
      const c = fn(p.getX(i), p.getY(i), p.getZ(i), n.getY(i));
      col[i * 3] = c[0]; col[i * 3 + 1] = c[1]; col[i * 3 + 2] = c[2];
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    return g;
  };
  const lin = (hex) => new THREE.Color().setHex(hex, THREE.SRGBColorSpace);
  const bark = lin(0x2d2219), needle = lin(0x17251c), needle2 = lin(0x22352a), snow = lin(0xd9e3ef);
  parts.push(tint(new THREE.CylinderGeometry(0.07, 0.16, 1.6, 6).translate(0, 0.8, 0).toNonIndexed(), () => [bark.r, bark.g, bark.b]));
  const tiers = 5;
  for (let t = 0; t < tiers; t++) {
    const R = 1.75 * (1 - t / tiers * 0.78), H = 1.9 - t * 0.12, y0 = 0.9 + t * 1.12;
    const g = new THREE.ConeGeometry(R, H, 16, 2, true);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
      const a = Math.atan2(z, x), u = (y + H / 2) / H; // 0 at rim
      const lobe = (1 + 0.2 * Math.sin(a * 6 + t * 1.7)) * (1 + 0.07 * (1 - u) * Math.sin(a * 23 + t * 3.1));
      const droop = (1 - u) * 0.28 * (0.6 + 0.4 * Math.sin(a * 6 + t * 1.7));
      p.setXYZ(i, x * lobe, y - droop + y0 + H / 2, z * lobe);
    }
    g.deleteAttribute('uv');
    g.deleteAttribute('normal');
    const sm = mergeVertices(g);
    sm.computeVertexNormals();
    const ng = sm.toNonIndexed();
    parts.push(tint(ng, (x, y, z, ny) => {
      const k = ss(0.45, 0.75, ny + 0.25 * Math.sin(x * 7 + z * 5));
      const base = t % 2 ? needle2 : needle;
      return [base.r + (snow.r - base.r) * k, base.g + (snow.g - base.g) * k, base.b + (snow.b - base.b) * k];
    }));
  }
  let count = 0;
  for (const g of parts) count += g.attributes.position.count;
  const pos = new Float32Array(count * 3), nor = new Float32Array(count * 3), col = new Float32Array(count * 3);
  let o = 0;
  for (const g of parts) {
    pos.set(g.attributes.position.array, o * 3);
    nor.set(g.attributes.normal.array, o * 3);
    col.set(g.attributes.color.array, o * 3);
    o += g.attributes.position.count;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  out.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return out;
}

function rockGeometry(seed) {
  const r = rng(seed);
  const g = mergeVertices(new THREE.IcosahedronGeometry(1, 4).deleteAttribute('normal').deleteAttribute('uv'));
  const p = g.attributes.position;
  const k = [r() * 10, r() * 10, r() * 10];
  const v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    // blocky, weathered boulder: large lumps plus crisp-ish strata
    let n = 0.78 + 0.42 * vnoise(v.x * 1.6 + k[0], v.y * 1.6 + v.z * 1.2 + k[1]) + 0.12 * vnoise(v.x * 5 + k[2], v.z * 5 + v.y * 3);
    n += 0.05 * Math.abs(Math.sin(v.y * 9 + v.x * 2));
    v.multiplyScalar(n);
    v.y = v.y > 0 ? v.y * 0.72 : v.y * 0.35;
    p.setXYZ(i, v.x, v.y, v.z);
  }
  g.computeVertexNormals();
  const n = g.attributes.normal, snow = new Float32Array(n.count);
  for (let i = 0; i < n.count; i++) snow[i] = ss(0.45, 0.72, n.getY(i) + 0.15 * (vnoise(p.getX(i) * 4, p.getZ(i) * 4) - 0.5));
  g.setAttribute('snow', new THREE.BufferAttribute(snow, 1));
  return g;
}

function mountains() {
  const segs = 256, g = new THREE.BufferGeometry();
  const pos = [], col = [], idx = [];
  const R = 1150;
  for (let i = 0; i <= segs; i++) {
    const a = (i / segs) * Math.PI * 2;
    const hgt = 70 + 150 * Math.pow(fbm(Math.cos(a) * 3 + 10, Math.sin(a) * 3 + 10, 6), 1.6) + 40 * Math.max(0, Math.sin(a * 3 + 1));
    const x = Math.sin(a) * R, z = -Math.cos(a) * R;
    pos.push(x, -20, z, x, hgt, z);
    col.push(0.01, 0.014, 0.026, 0.06, 0.07, 0.1);
    if (i < segs) { const b = i * 2; idx.push(b, b + 2, b + 1, b + 1, b + 2, b + 3); }
  }
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, fog: false, side: THREE.DoubleSide }));
  m.renderOrder = -5;
  return m;
}

/** Simple uniform grid of obstacles (trees, rocks) for wolf steering. */
class ObstacleGrid {
  constructor(cell = 8) { this.cell = cell; this.map = new Map(); }
  key(ix, iz) { return ix * 73856093 ^ iz * 19349663; }
  add(x, z, r) {
    const k = this.key(Math.floor(x / this.cell), Math.floor(z / this.cell));
    if (!this.map.has(k)) this.map.set(k, []);
    this.map.get(k).push({ x, z, r });
  }
  near(x, z, out = []) {
    out.length = 0;
    const ix = Math.floor(x / this.cell), iz = Math.floor(z / this.cell);
    for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) {
      const l = this.map.get(this.key(ix + dx, iz + dz));
      if (l) out.push(...l);
    }
    return out;
  }
}

export function createWorld(scene, { shadowSize = 4096 } = {}) {
  const snow = snowMaterial();
  scene.add(terrainMesh(snow, -230, 230, -380, 70, 340));
  const far = terrainMesh(snow, -1300, 1300, -1300, 1300, 220, 0.35);
  far.receiveShadow = false;
  scene.add(far);

  const sky = skyDome();
  scene.add(sky.mesh);
  scene.add(mountains());

  const obstacles = new ObstacleGrid();
  const R = rng(7);

  // forest belt beyond the field plus a few groves in the open
  const treeGeo = coniferGeometry();
  const treeMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 });
  const spots = [];
  const tryTree = (x, z, s) => {
    const r = Math.hypot(x, z);
    if (r < 30 || z > 40) return;
    spots.push([x, z, s]);
  };
  for (let i = 0; i < 5200 && spots.length < 2600; i++) {
    const a = (R() - 0.5) * Math.PI * 2, r = 150 + R() * 330;
    const x = Math.sin(a) * r, z = -Math.cos(a) * r;
    const edge = 225 + 35 * (fbm(a * 3, 5.5) - 0.5) * 2;
    const ahead = Math.abs(a) < 1.25;
    const dens = ahead ? ss(edge - 10, edge + 25, r) : ss(70, 120, r);
    if (R() < dens * 0.9) tryTree(x, z, 0.8 + R() * 0.6);
  }
  for (let gI = 0; gI < 9; gI++) {
    const a = (R() - 0.5) * 2.2, r = 70 + R() * 130;
    const cx = Math.sin(a) * r, cz = -Math.cos(a) * r, n = 3 + Math.floor(R() * 8);
    for (let i = 0; i < n; i++) tryTree(cx + (R() - 0.5) * 18, cz + (R() - 0.5) * 18, 0.7 + R() * 0.6);
  }
  const trees = new THREE.InstancedMesh(treeGeo, treeMat, spots.length);
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), p = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
  const tc = new THREE.Color();
  spots.forEach(([x, z, s], i) => {
    const hgt = s * (1.6 + R() * 0.9);
    p.set(x, terrainHeight(x, z) - 0.2, z);
    q.setFromAxisAngle(up, R() * Math.PI * 2);
    sc.set(s * (0.85 + R() * 0.3), hgt, s * (0.85 + R() * 0.3));
    trees.setMatrixAt(i, m4.compose(p, q, sc));
    trees.setColorAt(i, tc.setScalar(0.8 + R() * 0.4));
    obstacles.add(x, z, 0.6 * s);
  });
  trees.castShadow = true;
  trees.receiveShadow = true;
  trees.computeBoundingSphere();
  scene.add(trees);

  // rocks
  const rockMat = new THREE.MeshStandardMaterial({ color: 0x3e434c, roughness: 0.9 });
  rockMat.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float snow;\nvarying float vSnow;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvSnow = snow;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vSnow;').replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.74, 0.79, 0.88), vSnow);');
  };
  const rockGeos = [rockGeometry(1), rockGeometry(2), rockGeometry(3)];
  for (let i = 0; i < 70; i++) {
    const a = (R() - 0.5) * 2.4, r = 25 + R() * 230;
    const x = Math.sin(a) * r, z = -Math.cos(a) * r, s = 0.4 + Math.pow(R(), 2) * 2.2;
    const rock = new THREE.Mesh(rockGeos[i % 3], rockMat);
    rock.position.set(x, terrainHeight(x, z) - s * 0.15, z);
    rock.scale.set(s * (0.8 + R() * 0.6), s, s * (0.8 + R() * 0.6));
    rock.rotation.y = R() * 6.28;
    rock.castShadow = rock.receiveShadow = true;
    scene.add(rock);
    obstacles.add(x, z, s * 0.9);
  }

  // lights: moon behind the bunker, cool sky fill, faint forest bounce
  const hemi = new THREE.HemisphereLight(0x5a6c96, 0x46516c, 0.85);
  const moon = new THREE.DirectionalLight(0xbccdff, 2.1);
  const moonDir = new THREE.Vector3(-0.42, 0.5, 0.76).normalize();
  moon.castShadow = true;
  moon.shadow.mapSize.set(shadowSize, shadowSize);
  moon.shadow.bias = -0.0003;
  moon.shadow.normalBias = 0.03;
  const rim = new THREE.DirectionalLight(0x8fa8ff, 0.7);
  rim.position.set(0.3, 0.35, -1).multiplyScalar(100);
  scene.add(hemi, moon, moon.target, rim);
  sky.uniforms.uMoonDir.value.copy(moonDir);
  scene.fog = new THREE.FogExp2(0x0e1628, 0.0034);

  /** Focus the moon's shadow map on `center` covering `half` metres. */
  const lastFocus = new THREE.Vector3(NaN, 0, 0);
  /** Moves the shadow frustum; returns true when the shadow map must be redrawn. */
  function focusShadow(center, half) {
    const cam = moon.shadow.camera;
    const moved = !center.equals(lastFocus) || cam.right !== half;
    lastFocus.copy(center);
    moon.target.position.copy(center);
    moon.position.copy(center).addScaledVector(moonDir, 300);
    if (cam.right !== half) {
      cam.left = -half; cam.right = half; cam.top = half; cam.bottom = -half;
      cam.near = 1; cam.far = 700;
      cam.updateProjectionMatrix();
    }
    return moved;
  }
  focusShadow(new THREE.Vector3(0, 0, -110), 150);

  return {
    height: terrainHeight,
    obstacles,
    sky,
    moon, hemi, rim, moonDir,
    focusShadow,
    update(t, camera) {
      sky.uniforms.uTime.value = t;
      sky.mesh.position.copy(camera.position);
    },
  };
}
