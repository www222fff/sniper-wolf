import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import GUI from 'three/addons/libs/lil-gui.module.min.js';
import { createWolf } from './wolf/WolfModel.js';
import { WolfAnimator } from './wolf/WolfAnimator.js';
import { WolfVoice } from './wolf/voice.js';

const params = new URLSearchParams(location.search);
const manual = params.has('manual');
if (params.has('capture')) document.body.classList.add('capture');

// ---------------------------------------------------------------- renderer
const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.0;
renderer.info.autoReset = false;
document.body.appendChild(renderer.domElement);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(32, innerWidth / innerHeight, 0.05, 600);
camera.position.set(2.6, 1.15, 1.6);

const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.target.set(0, 0.6, 0);
controls.minDistance = 0.35;
controls.maxDistance = 25;
controls.maxPolarAngle = Math.PI * 0.495;

// ---------------------------------------------------------------- sky + ground
const skyUniforms = {
  uTop: { value: new THREE.Color() },
  uHorizon: { value: new THREE.Color() },
  uMoonDir: { value: new THREE.Vector3() },
  uMoonGlow: { value: 1 },
};
const sky = new THREE.Mesh(
  new THREE.SphereGeometry(500, 48, 24),
  new THREE.ShaderMaterial({
    uniforms: skyUniforms,
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    vertexShader: `varying vec3 vDir; void main(){ vDir = normalize(position); vec4 p = projectionMatrix * modelViewMatrix * vec4(position,1.0); gl_Position = p.xyww; }`,
    fragmentShader: `uniform vec3 uTop; uniform vec3 uHorizon; uniform vec3 uMoonDir; uniform float uMoonGlow; varying vec3 vDir;
      float hash(vec3 p){ p = fract(p*0.3183099+.1); p*=17.0; return fract(p.x*p.y*p.z*(p.x+p.y+p.z)); }
      void main(){
        vec3 d = normalize(vDir);
        float h = clamp(d.y, 0.0, 1.0);
        vec3 col = mix(uHorizon, uTop, pow(h, 0.45));
        float m = max(dot(d, normalize(uMoonDir)), 0.0);
        col += vec3(0.22,0.26,0.36) * pow(m, 10.0) * 0.35 * uMoonGlow;
        col += vec3(2.4,2.35,2.2) * smoothstep(0.99955, 0.99975, m) * uMoonGlow;
        vec3 sp = floor(d * 420.0);
        float s = hash(sp);
        col += vec3(0.9,0.95,1.0) * step(0.9975, s) * smoothstep(0.02, 0.25, d.y) * (0.4 + 0.6*hash(sp+3.1)) * uMoonGlow;
        gl_FragColor = vec4(col, 1.0);
      }`,
  }),
);
sky.renderOrder = -10;
scene.add(sky);

function noiseCanvas(size, fn) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(size, size);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const v = fn(x, y);
    const o = (y * size + x) * 4;
    img.data[o] = img.data[o + 1] = img.data[o + 2] = v; img.data[o + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  return c;
}
const grain = new Float32Array(256 * 256).map(() => Math.random());
const blurAt = (x, y, r) => {
  let s = 0, n = 0;
  for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
    s += grain[((y + dy + 256) % 256) * 256 + ((x + dx + 256) % 256)]; n++;
  }
  return s / n;
};
const snowBump = new THREE.CanvasTexture(noiseCanvas(256, (x, y) => 255 * (0.5 * blurAt(x, y, 3) + 0.3 * blurAt(x, y, 1) + 0.2 * grain[y * 256 + x])));
snowBump.wrapS = snowBump.wrapT = THREE.RepeatWrapping;
snowBump.repeat.set(90, 90);
const groundMat = new THREE.MeshStandardMaterial({ color: 0xe4ebf5, roughness: 0.86, bumpMap: snowBump, bumpScale: 1.2 });
const ground = new THREE.Mesh(new THREE.PlaneGeometry(240, 240, 1, 1).rotateX(-Math.PI / 2), groundMat);
ground.receiveShadow = true;
scene.add(ground);

// distant tree line for depth
{
  const trunkless = new THREE.ConeGeometry(1, 1, 7, 1);
  const trees = new THREE.InstancedMesh(trunkless, new THREE.MeshStandardMaterial({ color: 0x1a2620, roughness: 1 }), 260);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3();
  for (let i = 0; i < 260; i++) {
    const a = Math.random() * Math.PI * 2, r = 45 + Math.random() * 60;
    const hgt = 7 + Math.random() * 8;
    p.set(Math.cos(a) * r, hgt / 2 - 0.3, Math.sin(a) * r);
    s.set(hgt * 0.28, hgt, hgt * 0.28);
    trees.setMatrixAt(i, m.compose(p, q, s));
  }
  trees.computeBoundingSphere();
  scene.add(trees);
}

// ---------------------------------------------------------------- lights
const hemi = new THREE.HemisphereLight(0x4a5a80, 0x141822, 0.6);
scene.add(hemi);
const key = new THREE.DirectionalLight(0xaec2ff, 1.2);
key.castShadow = true;
key.shadow.mapSize.set(2048, 2048);
key.shadow.camera.near = 0.5;
key.shadow.camera.far = 30;
const sc = key.shadow.camera;
sc.left = -2.2; sc.right = 2.2; sc.top = 2.2; sc.bottom = -2.2;
key.shadow.bias = -0.0004;
key.shadow.normalBias = 0.015;
key.shadow.radius = 3;
scene.add(key, key.target);
const rim = new THREE.DirectionalLight(0x9fb6ff, 0.9);
scene.add(rim, rim.target);

const PRESETS = {
  '月夜': {
    top: 0x02040a, horizon: 0x0d1424, fog: 0x0b1120, fogDensity: 0.022,
    hemi: [0x5a6a90, 0x1c2030, 0.75], key: [0xb8caff, 1.9], rim: [0xa8c0ff, 1.6],
    keyDir: [-0.55, 0.62, -0.55], rimDir: [0.4, 0.35, 0.85], exposure: 1.05, moonGlow: 1, eyeshine: 1,
  },
  '雪原清晨': {
    top: 0x5f7fa8, horizon: 0xc9d4e0, fog: 0xbac6d4, fogDensity: 0.012,
    hemi: [0xbcd0ea, 0x6b6460, 0.9], key: [0xffe2c4, 3.0], rim: [0xcfe0ff, 0.6],
    keyDir: [-0.6, 0.45, 0.4], rimDir: [0.5, 0.4, -0.7], exposure: 0.9, moonGlow: 0, eyeshine: 0,
  },
};
const moonDir = new THREE.Vector3();
function applyPreset(name) {
  const p = PRESETS[name];
  skyUniforms.uTop.value.setHex(p.top);
  skyUniforms.uHorizon.value.setHex(p.horizon);
  skyUniforms.uMoonGlow.value = p.moonGlow;
  scene.fog = new THREE.FogExp2(p.fog, p.fogDensity);
  hemi.color.setHex(p.hemi[0]); hemi.groundColor.setHex(p.hemi[1]); hemi.intensity = p.hemi[2];
  key.color.setHex(p.key[0]); key.intensity = p.key[1];
  rim.color.setHex(p.rim[0]); rim.intensity = p.rim[1];
  moonDir.set(...p.keyDir).normalize();
  skyUniforms.uMoonDir.value.copy(moonDir);
  rim.userData.dir = new THREE.Vector3(...p.rimDir).normalize();
  renderer.toneMappingExposure = p.exposure;
  if (wolf) wolf.state.eyeshineBase = p.eyeshine;
}

// ---------------------------------------------------------------- wolf
const loading = document.getElementById('loading');
await new Promise((r) => setTimeout(r, 30));
const resolution = Number(params.get('res') || 0.007);
const wolf = createWolf({ resolution, shells: Number(params.get('shells') || 30) });
wolf.state.eyeshineBase = 1;
scene.add(wolf.object);
const anim = new WolfAnimator(wolf);
const voice = new WolfVoice();
anim.onAction = (name) => {
  if (name === 'howl') setTimeout(() => voice.play('howl'), 350);
  if (name === 'snarl') voice.play('growl');
};

// footprints
const printTex = (() => {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d');
  g.fillStyle = '#000'; g.fillRect(0, 0, 128, 128);
  const blob = (x, y, rx, ry, a) => {
    const gr = g.createRadialGradient(x, y, 0, x, y, Math.max(rx, ry));
    gr.addColorStop(0, `rgba(255,255,255,${a})`); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.beginPath(); g.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2); g.fill();
  };
  blob(64, 80, 26, 22, 0.95);
  for (const [x, y] of [[40, 46], [56, 34], [72, 34], [88, 46]]) blob(x, y, 11, 14, 0.9);
  return new THREE.CanvasTexture(c);
})();
const printMat = new THREE.MeshStandardMaterial({
  color: 0x7f8fae, roughness: 1, alphaMap: printTex, transparent: true, depthWrite: false,
  polygonOffset: true, polygonOffsetFactor: -2, opacity: 0.75,
});
const printGeo = new THREE.PlaneGeometry(0.085, 0.1).rotateX(-Math.PI / 2);
const prints = [];
let printIndex = 0;
anim.onFootPlant = (leg, pos, yaw, speed) => {
  if (speed < 0.2 || !settings.footprints) return;
  let m = prints[printIndex];
  if (!m) { m = new THREE.Mesh(printGeo, printMat); m.receiveShadow = true; prints.push(m); scene.add(m); }
  printIndex = (printIndex + 1) % 240;
  m.position.set(pos.x, 0.002, pos.z);
  m.rotation.set(0, yaw, 0);
  m.visible = true;
};

// falling snow
const flakes = (() => {
  const n = 6000, pos = new Float32Array(n * 3), seed = new Float32Array(n);
  for (let i = 0; i < n; i++) { pos[i * 3] = Math.random(); pos[i * 3 + 1] = Math.random(); pos[i * 3 + 2] = Math.random(); seed[i] = Math.random(); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('seed', new THREE.BufferAttribute(seed, 1));
  const mat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false,
    uniforms: { uTime: { value: 0 }, uCenter: { value: new THREE.Vector3() }, uBox: { value: new THREE.Vector3(16, 9, 16) }, uScale: { value: innerHeight }, uColor: { value: new THREE.Color(0.85, 0.9, 1.0) } },
    vertexShader: `attribute float seed; uniform float uTime; uniform vec3 uCenter; uniform vec3 uBox; uniform float uScale; varying float vA;
      void main(){
        vec3 p = position * uBox;
        p.y -= uTime * (0.5 + seed * 0.6);
        p.x += uTime * 0.25 + sin(uTime * 0.8 + seed * 40.0) * 0.35;
        p.z += cos(uTime * 0.6 + seed * 23.0) * 0.3;
        vec3 base = uCenter - uBox * 0.5;
        p = mod(p - base, uBox) + base;
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mv;
        float sz = (0.012 + seed * 0.014) * projectionMatrix[1][1] * uScale * 0.5 / -mv.z;
        gl_PointSize = clamp(sz, 1.0, 24.0);
        vA = smoothstep(24.0, 6.0, sz) * smoothstep(0.2, 1.5, -mv.z);
      }`,
    fragmentShader: `uniform vec3 uColor; varying float vA; void main(){ float d = length(gl_PointCoord - 0.5); if (d > 0.5) discard; gl_FragColor = vec4(uColor, smoothstep(0.5, 0.1, d) * 0.8 * vA); }`,
  });
  const pts = new THREE.Points(g, mat);
  pts.frustumCulled = false;
  scene.add(pts);
  return pts;
})();

// ---------------------------------------------------------------- post
const rt = new THREE.WebGLRenderTarget(innerWidth * renderer.getPixelRatio(), innerHeight * renderer.getPixelRatio(), {
  type: THREE.HalfFloatType, samples: 4,
});
const composer = new EffectComposer(renderer, rt);
composer.setPixelRatio(renderer.getPixelRatio());
composer.setSize(innerWidth, innerHeight);
composer.addPass(new RenderPass(scene, camera));
const bloom = new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), 0.5, 0.35, 1.6);
composer.addPass(bloom);
composer.addPass(new OutputPass());

addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
  composer.setSize(innerWidth, innerHeight);
  flakes.material.uniforms.uScale.value = innerHeight * renderer.getPixelRatio();
});

// ---------------------------------------------------------------- settings / GUI
const settings = {
  lighting: params.get('light') || '月夜',
  mode: params.get('mode') || '原地',
  speed: Number(params.get('speed') || 0),
  radius: 6,
  shells: wolf.shells.length,
  furLength: 1,
  strandSize: 0.05,
  lookAtCamera: true,
  footprints: true,
  snowfall: params.get('snow') !== '0',
  howl: () => anim.play('howl'),
  snarl: () => anim.play('snarl'),
  die: () => anim.die(),
  revive: () => anim.revive(),
};
applyPreset(settings.lighting);

const gui = new GUI({ title: '雪狼 · 控制台' });
const fA = gui.addFolder('动作');
fA.add(settings, 'mode', ['原地', '绕圈奔跑']).name('模式');
fA.add(settings, 'speed', 0, 11, 0.1).name('速度 m/s').listen();
fA.add(settings, 'howl').name('嚎叫');
fA.add(settings, 'snarl').name('龇牙低吼');
fA.add(settings, 'die').name('中弹倒地');
fA.add(settings, 'revive').name('复活');
fA.add(settings, 'lookAtCamera').name('注视镜头');
const fF = gui.addFolder('毛发');
fF.add(settings, 'shells', 0, 48, 1).name('毛发层数').onFinishChange((n) => wolf.setShellCount(n));
fF.add(settings, 'furLength', 0, 1.6, 0.01).name('毛长倍率').onChange((v) => { wolf.furUniforms.uFurScale.value = v; });
fF.add(settings, 'strandSize', 0.025, 0.1, 0.001).name('毛簇尺寸').onChange((v) => { wolf.furUniforms.uStrandScale.value = 1 / v; });
const fE = gui.addFolder('环境');
fE.add(settings, 'lighting', Object.keys(PRESETS)).name('光照').onChange(applyPreset);
fE.add(settings, 'footprints').name('雪地脚印');
fE.add(settings, 'snowfall').name('飘雪').onChange((v) => { flakes.visible = v; });
flakes.visible = settings.snowfall;
gui.add({ hint: '拖动旋转 · 滚轮缩放 · 右键平移' }, 'hint').name('操作').disable();
if (params.has('capture')) gui.hide();

// ---------------------------------------------------------------- camera presets
const CAMS = {
  side: [[3.1, 0.75, 0.0], [0, 0.55, -0.1]],
  front: [[0.25, 0.85, -2.6], [0, 0.7, -0.4]],
  three: [[2.2, 1.0, -1.9], [0, 0.6, -0.2]],
  head: [[0.55, 0.98, -1.35], [0, 0.9, -0.75]],
  headSide: [[0.7, 0.95, -0.75], [0, 0.9, -0.76]],
  mouth: [[0.5, 0.7, -1.55], [0, 0.74, -0.86]],
  howl: [[1.0, 1.05, -0.75], [0, 1.05, -0.7]],
  back: [[1.4, 1.3, 2.4], [0, 0.6, 0.2]],
  low: [[1.9, 0.25, -1.5], [0, 0.45, -0.2]],
  paws: [[0.9, 0.25, -0.9], [0, 0.12, -0.2]],
};
const camOffset = new THREE.Vector3();
function setCamera(name) {
  const [p, t] = Array.isArray(name) ? name : CAMS[name];
  const o = wolf.object;
  const tw = o.localToWorld(new THREE.Vector3(...t));
  const pw = o.localToWorld(new THREE.Vector3(...p));
  controls.target.copy(tw);
  camera.position.copy(pw);
  controls.update();
}

// ---------------------------------------------------------------- loop
const lastFollow = new THREE.Vector3();
let simTime = 0;
function step(dt) {
  simTime += dt;
  anim.targetSpeed = settings.speed;
  anim.turnRate = settings.mode === '绕圈奔跑' ? settings.speed / settings.radius : 0;
  if (settings.mode === '原地') anim.targetSpeed = settings.speed > 0 ? settings.speed : 0;
  anim.lookTarget = settings.lookAtCamera ? camera.position : null;
  anim.update(dt);
  wolf.state.eyeshine = wolf.state.eyeshineBase * (1 - 0.85 * anim.weights.death);

  // follow the wolf with the orbit rig
  const chest = wolf.bones.chest.getWorldPosition(new THREE.Vector3());
  const follow = new THREE.Vector3(chest.x, 0, chest.z);
  const delta = follow.clone().sub(lastFollow);
  if (settings.mode !== '原地' || delta.lengthSq() > 0) {
    camera.position.add(delta);
    controls.target.add(delta);
  }
  lastFollow.copy(follow);

  // key light shadow frustum tracks the wolf
  key.position.copy(follow).addScaledVector(moonDir, 12);
  key.target.position.copy(follow);
  rim.position.copy(follow).addScaledVector(rim.userData.dir, 10);
  rim.target.position.copy(follow);
  flakes.material.uniforms.uTime.value = simTime;
  flakes.material.uniforms.uCenter.value.copy(camera.position);
  sky.position.copy(camera.position);
}

const statsEl = document.getElementById('stats');
const gl = renderer.getContext();
const dbg = gl.getExtension('WEBGL_debug_renderer_info');
const gpu = dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : 'unknown';
let frames = 0, fpsT = performance.now(), fps = 0, frameMs = 0;
const frameTimes = [];

function render() {
  wolf.update(camera);
  renderer.info.reset();
  composer.render();
}

function updateStats() {
  const i = renderer.info.render;
  statsEl.textContent =
    `FPS ${fps.toFixed(0)}  帧时 ${frameMs.toFixed(1)} ms\n` +
    `绘制调用 ${i.calls}  三角面 ${(i.triangles / 1e6).toFixed(2)} M\n` +
    `网格 ${wolf.stats.vertices.toLocaleString()} 顶点 / ${wolf.stats.triangles.toLocaleString()} 面 × ${wolf.shells.length + 1} 层\n` +
    `生成耗时 ${wolf.stats.buildMs.toFixed(0)} ms  分辨率 ${(resolution * 1000).toFixed(0)} mm\n` +
    `GPU ${gpu}`;
}

const clock = new THREE.Clock();
function frame() {
  const t0 = performance.now();
  const dt = Math.min(clock.getDelta(), 1 / 20);
  step(dt);
  controls.update();
  render();
  frameMs = frameMs * 0.9 + (performance.now() - t0) * 0.1;
  frames++;
  const now = performance.now();
  frameTimes.push(now);
  while (frameTimes.length && frameTimes[0] < now - 2000) frameTimes.shift();
  if (now - fpsT > 500) { fps = (frames * 1000) / (now - fpsT); frames = 0; fpsT = now; updateStats(); }
  if (!manual) requestAnimationFrame(frame);
}

setCamera(params.get('cam') || 'three');
lastFollow.copy(wolf.bones.chest.getWorldPosition(new THREE.Vector3())).setY(0);
loading.classList.add('done');
if (params.has('capture')) loading.remove();

// ---------------------------------------------------------------- test hooks
const _pw = new THREE.Vector3(), _hw = new THREE.Vector3(), _pl = new THREE.Vector3();
window.__viewer = {
  wolf, anim, settings, camera, controls, scene, renderer, setCamera, gpu,
  /** Advances the simulation deterministically and gathers quality metrics. */
  advance(seconds, dt = 1 / 60) {
    const m = { maxSlip: 0, minSole: Infinity, maxSole: -Infinity, headingDot: 1, ikError: 0, steps: 0 };
    const prevPaw = anim.legs.map(() => null);
    for (let t = 0; t < seconds; t += dt) {
      const before = wolf.object.position.clone();
      step(dt);
      wolf.object.updateMatrixWorld(true);
      anim.legs.forEach((leg, i) => {
        wolf.bones[leg.paw].getWorldPosition(_pw);
        m.ikError = Math.max(m.ikError, _pw.distanceTo(leg.foot));
        const sole = _pw.y - 0.045;
        m.minSole = Math.min(m.minSole, sole);
        if (leg.stance && prevPaw[i]) m.maxSlip = Math.max(m.maxSlip, _pw.distanceTo(prevPaw[i]));
        prevPaw[i] = leg.stance ? _pw.clone() : null;
      });
      const moved = wolf.object.position.clone().sub(before).setY(0);
      if (moved.length() > 1e-4 && anim.action !== 'dead') {
        // independent cue: anatomical head position relative to the pelvis
        wolf.bones.head.getWorldPosition(_hw);
        wolf.bones.pelvis.getWorldPosition(_pl);
        const facing = _hw.sub(_pl).setY(0).normalize();
        m.headingDot = Math.min(m.headingDot, facing.dot(moved.normalize()));
      }
      m.steps++;
    }
    controls.update();
    return m;
  },
  render() { controls.update(); render(); updateStats(); },
  stats() { return { fps, frameMs, calls: renderer.info.render.calls, triangles: renderer.info.render.triangles, gpu, mesh: wolf.stats }; },
};
window.__ready = true;
frame();
