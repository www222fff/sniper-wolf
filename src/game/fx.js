// Visual effects: particles, snow decals (blood, paw prints) and falling snow.
import * as THREE from 'three';

const V3 = THREE.Vector3;

function blobTexture(draw) {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d');
  draw(g);
  const t = new THREE.CanvasTexture(c);
  return t;
}

export class Particles {
  constructor(scene, max = 4000) {
    this.max = max;
    this.pos = new Float32Array(max * 3);
    this.vel = new Float32Array(max * 3);
    this.col = new Float32Array(max * 4);
    this.size = new Float32Array(max);
    this.life = new Float32Array(max);
    this.age = new Float32Array(max);
    this.kind = new Uint8Array(max);   // 0 puff (drag, slow fall), 1 droplet (ballistic), 2 smoke (rise, grow)
    this.base = new Float32Array(max); // base alpha
    this.grow = new Float32Array(max);
    this.n = 0;
    this.cursor = 0;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('color', new THREE.BufferAttribute(this.col, 4).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('size', new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage));
    this.mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, fog: true,
      uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { uScale: { value: 800 } }]),
      vertexShader: `attribute vec4 color; attribute float size; uniform float uScale; varying vec4 vC;
        #include <fog_pars_vertex>
        void main(){ vC = color; vec4 mvPosition = modelViewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * mvPosition;
          gl_PointSize = clamp(size * projectionMatrix[1][1] * uScale * 0.5 / -mvPosition.z, 0.0, 256.0);
          if (color.a <= 0.0) gl_PointSize = 0.0;
          #include <fog_vertex>
        }`,
      fragmentShader: `varying vec4 vC;
        #include <fog_pars_fragment>
        void main(){ float d = length(gl_PointCoord - 0.5); if (d > 0.5) discard; gl_FragColor = vec4(vC.rgb, vC.a * smoothstep(0.5, 0.15, d));
          #include <fog_fragment>
        }`,
    });
    this.points = new THREE.Points(g, this.mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = 5;
    scene.add(this.points);
  }

  emit(p, v, { color = [1, 1, 1], alpha = 1, size = 0.1, life = 1, kind = 0, grow = 0 }) {
    const i = this.cursor;
    this.cursor = (this.cursor + 1) % this.max;
    this.pos.set([p.x, p.y, p.z], i * 3);
    this.vel.set([v.x, v.y, v.z], i * 3);
    this.col.set([color[0], color[1], color[2], alpha], i * 4);
    this.size[i] = size; this.life[i] = life; this.age[i] = 0; this.kind[i] = kind; this.base[i] = alpha; this.grow[i] = grow;
  }

  snowPuff(p, dir, n = 40, speed = 1) {
    const v = new V3();
    for (let i = 0; i < n; i++) {
      v.set(Math.random() - 0.5, Math.random() * 1.2 + 0.3, Math.random() - 0.5).normalize().multiplyScalar((1 + Math.random() * 3.5) * speed);
      v.addScaledVector(dir, -0.6 * speed);
      this.emit(p, v, { color: [0.78, 0.83, 0.92], alpha: 0.75, size: 0.06 + Math.random() * 0.18, life: 0.8 + Math.random() * 1.2, kind: 0, grow: 0.25 });
    }
  }

  blood(p, dir, n = 50, mist = 8) {
    const v = new V3();
    for (let i = 0; i < n; i++) {
      v.copy(dir).multiplyScalar(2 + Math.random() * 5).add(new V3(Math.random() - 0.5, Math.random() * 0.8, Math.random() - 0.5).multiplyScalar(2.2));
      const dark = 0.12 + Math.random() * 0.12;
      this.emit(p, v, { color: [dark * 1.1, dark * 0.08, dark * 0.08], alpha: 0.95, size: 0.012 + Math.random() * 0.03, life: 0.6 + Math.random() * 0.6, kind: 1 });
    }
    for (let i = 0; i < mist; i++) {
      // past the first 8 puffs, half the mist blows back out of the entry wound
      const back = i >= 8 && i % 2 ? -0.7 : 1;
      v.copy(dir).multiplyScalar((0.6 + Math.random()) * back).add(new V3(Math.random() - 0.5, Math.random() * 0.3, Math.random() - 0.5));
      this.emit(p, v, { color: back < 0 ? [0.22, 0.03, 0.03] : [0.18, 0.02, 0.02], alpha: back < 0 ? 0.5 : 0.35, size: 0.1 + Math.random() * 0.12, life: 0.5 + Math.random() * 0.5, kind: 0, grow: 0.6 });
    }
  }

  smoke(p, dir) {
    const v = new V3();
    for (let i = 0; i < 14; i++) {
      v.copy(dir).multiplyScalar(4 + Math.random() * 6).add(new V3(Math.random() - 0.5, Math.random() * 0.5, Math.random() - 0.5).multiplyScalar(1.2));
      this.emit(p, v, { color: [0.36, 0.38, 0.42], alpha: 0.1, size: 0.12 + Math.random() * 0.15, life: 1 + Math.random() * 0.8, kind: 2, grow: 1.1 });
    }
  }

  /** Enemy rifle seen from far off: a short over-bright flash and a lingering grey puff. */
  muzzleFlash(p, dir) {
    const v = new V3(), q = new V3();
    for (let i = 0; i < 6; i++) {
      q.copy(p).addScaledVector(dir, 0.05 + i * 0.07);
      v.copy(dir).multiplyScalar(3).add(new V3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5));
      this.emit(q, v, { color: [5, 3.2, 1.3], alpha: 1, size: 0.22 - i * 0.025, life: 0.05 + Math.random() * 0.03, kind: 0 });
    }
    for (let i = 0; i < 4; i++) {
      v.copy(dir).multiplyScalar(1.2 + Math.random() * 2.5).add(new V3(Math.random() - 0.5, Math.random() * 0.6, Math.random() - 0.5).multiplyScalar(0.7));
      this.emit(p, v, { color: [0.42, 0.44, 0.47], alpha: 0.05, size: 0.2 + Math.random() * 0.2, life: 1.6 + Math.random(), kind: 2, grow: 1.4 });
    }
  }

  update(dt, height) {
    for (let i = 0; i < this.max; i++) {
      if (this.col[i * 4 + 3] <= 0 && this.age[i] >= this.life[i]) continue;
      this.age[i] += dt;
      const u = this.age[i] / this.life[i];
      if (u >= 1) { this.col[i * 4 + 3] = 0; continue; }
      const k = this.kind[i], o = i * 3;
      if (k === 0) { const d = Math.exp(-dt * 3.5); this.vel[o] *= d; this.vel[o + 1] = this.vel[o + 1] * d - 2.2 * dt; this.vel[o + 2] *= d; }
      else if (k === 1) { this.vel[o + 1] -= 9.8 * dt; }
      else { const d = Math.exp(-dt * 2.2); this.vel[o] *= d; this.vel[o + 1] = this.vel[o + 1] * d + 0.25 * dt; this.vel[o + 2] *= d; }
      this.pos[o] += this.vel[o] * dt; this.pos[o + 1] += this.vel[o + 1] * dt; this.pos[o + 2] += this.vel[o + 2] * dt;
      const gy = height(this.pos[o], this.pos[o + 2]);
      if (this.pos[o + 1] < gy) { this.pos[o + 1] = gy; this.vel[o] = this.vel[o + 1] = this.vel[o + 2] = 0; if (k === 1) this.age[i] = Math.max(this.age[i], this.life[i] * 0.85); }
      this.size[i] += this.grow[i] * this.size[i] * dt;
      this.col[i * 4 + 3] = this.base[i] * (1 - u) * (k === 2 ? Math.min(1, u * 6) : 1);
    }
    const g = this.points.geometry;
    g.attributes.position.needsUpdate = g.attributes.color.needsUpdate = g.attributes.size.needsUpdate = true;
  }

  setScale(px) { this.mat.uniforms.uScale.value = px; }
  clear() { this.col.fill(0); this.age.fill(0); this.life.fill(0); }
}

/** Pooled decals lying on the snow. */
export class Decals {
  constructor(scene, height) {
    this.height = height;
    const bloodTex = blobTexture((g) => {
      g.fillStyle = '#000'; g.fillRect(0, 0, 128, 128);
      for (let i = 0; i < 26; i++) {
        const r = 6 + Math.random() * 22, x = 64 + (Math.random() - 0.5) * 60, y = 64 + (Math.random() - 0.5) * 60;
        const gr = g.createRadialGradient(x, y, 0, x, y, r);
        gr.addColorStop(0, 'rgba(255,255,255,0.9)'); gr.addColorStop(0.7, 'rgba(255,255,255,0.6)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
        g.fillStyle = gr; g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
      }
    });
    const printTex = blobTexture((g) => {
      g.fillStyle = '#000'; g.fillRect(0, 0, 128, 128);
      const blob = (x, y, rx, ry, a) => {
        const gr = g.createRadialGradient(x, y, 0, x, y, Math.max(rx, ry));
        gr.addColorStop(0, `rgba(255,255,255,${a})`); gr.addColorStop(1, 'rgba(255,255,255,0)');
        g.fillStyle = gr; g.beginPath(); g.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2); g.fill();
      };
      blob(64, 80, 26, 22, 0.95);
      for (const [x, y] of [[40, 46], [56, 34], [72, 34], [88, 46]]) blob(x, y, 11, 14, 0.9);
    });
    this.bloodMat = new THREE.MeshStandardMaterial({ color: 0x3a0607, roughness: 0.55, alphaMap: bloodTex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4 });
    this.holeMat = new THREE.MeshStandardMaterial({ color: 0x4d5a70, roughness: 1, alphaMap: bloodTex, transparent: true, opacity: 0.8, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4 });
    this.geo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    this.pool = [];
    this.scene = scene;
    this.growing = [];

    const printMat = new THREE.MeshStandardMaterial({ color: 0x7486a6, roughness: 1, alphaMap: printTex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, opacity: 0.8 });
    this.prints = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.085, 0.1).rotateX(-Math.PI / 2), printMat, 1200);
    this.prints.count = 0;
    this.prints.frustumCulled = false;
    this.prints.receiveShadow = true;
    scene.add(this.prints);
    this.printI = 0;
    this._m = new THREE.Matrix4(); this._q = new THREE.Quaternion(); this._s = new V3(1, 1, 1); this._up = new V3(0, 1, 0);
  }

  add(kind, p, size, { grow = 0, rot = Math.random() * Math.PI * 2 } = {}) {
    let m = this.pool.find((d) => !d.visible);
    if (!m) { m = new THREE.Mesh(this.geo, this.bloodMat); m.receiveShadow = true; this.scene.add(m); this.pool.push(m); }
    m.material = kind === 'blood' ? this.bloodMat : this.holeMat;
    m.visible = true;
    m.position.set(p.x, this.height(p.x, p.z) + 0.012, p.z);
    m.rotation.set(0, rot, 0);
    const s0 = grow ? size * 0.2 : size;
    m.scale.set(s0, 1, s0);
    if (grow) this.growing.push({ m, size, t: 0, dur: grow });
    return m;
  }

  footprint(p, yaw) {
    const i = this.printI;
    this.printI = (this.printI + 1) % 1200;
    this._q.setFromAxisAngle(this._up, yaw);
    this._m.compose(new V3(p.x, this.height(p.x, p.z) + 0.004, p.z), this._q, this._s);
    this.prints.setMatrixAt(i, this._m);
    this.prints.count = Math.max(this.prints.count, i + 1);
    this.prints.instanceMatrix.needsUpdate = true;
  }

  update(dt) {
    for (let i = this.growing.length - 1; i >= 0; i--) {
      const g = this.growing[i];
      g.t += dt;
      const u = Math.min(1, g.t / g.dur), s = g.size * (0.2 + 0.8 * Math.sqrt(u));
      g.m.scale.set(s, 1, s);
      if (u >= 1) this.growing.splice(i, 1);
    }
  }

  clear() {
    for (const m of this.pool) m.visible = false;
    this.growing.length = 0;
    this.prints.count = 0;
    this.printI = 0;
  }
}

/** Falling snow in a box that follows the view; excluded from the bunker interior. */
export function createSnowfall(scene, bunkerBox, n = 9000) {
  const pos = new Float32Array(n * 3), seed = new Float32Array(n);
  for (let i = 0; i < n; i++) { pos[i * 3] = Math.random(); pos[i * 3 + 1] = Math.random(); pos[i * 3 + 2] = Math.random(); seed[i] = Math.random(); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('seed', new THREE.BufferAttribute(seed, 1));
  const uniforms = {
    uTime: { value: 0 }, uCenter: { value: new V3() }, uBox: { value: new V3(18, 10, 18) }, uScale: { value: 800 },
    uNear: { value: 0.3 }, uBMin: { value: bunkerBox.min }, uBMax: { value: bunkerBox.max }, uSize: { value: 1 },
  };
  const mat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, uniforms,
    vertexShader: `attribute float seed; uniform float uTime, uScale, uNear, uSize; uniform vec3 uCenter, uBox, uBMin, uBMax; varying float vA;
      void main(){
        vec3 p = position * uBox;
        p.y -= uTime * (0.55 + seed * 0.6);
        p.x += uTime * 0.6 + sin(uTime * 0.8 + seed * 40.0) * 0.35;
        p.z += cos(uTime * 0.6 + seed * 23.0) * 0.3;
        vec3 base = uCenter - uBox * 0.5;
        p = mod(p - base, uBox) + base;
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mv;
        float sz = (0.012 + seed * 0.014) * uSize * projectionMatrix[1][1] * uScale * 0.5 / -mv.z;
        gl_PointSize = clamp(sz, 1.0, 20.0);
        bool inside = all(greaterThan(p, uBMin)) && all(lessThan(p, uBMax));
        vA = inside ? 0.0 : smoothstep(20.0, 5.0, sz) * smoothstep(uNear, uNear * 3.0 + 0.5, -mv.z);
      }`,
    fragmentShader: `varying float vA; void main(){ float d = length(gl_PointCoord - 0.5); if (d > 0.5 || vA <= 0.001) discard; gl_FragColor = vec4(0.82, 0.87, 0.97, smoothstep(0.5, 0.1, d) * 0.8 * vA); }`,
  });
  const pts = new THREE.Points(g, mat);
  pts.frustumCulled = false;
  pts.renderOrder = 4;
  scene.add(pts);
  return { points: pts, uniforms };
}
