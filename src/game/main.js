import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { createWorld, rng } from './world.js';
import { createBunker, BUNKER } from './bunker.js';
import { createRifle } from './rifle.js';
import { WolfPack, VITAL } from './wolves.js';
import { SoldierSquad } from './soldiers.js';
import { Horde } from './horde.js';
import { Ballistics } from './ballistics.js';
import { Particles, Decals, createSnowfall } from './fx.js';
import { GameAudio } from './audio.js';
import { HUD } from './hud.js';
import { bindTouch } from './touch.js';
import { WEAPONS, TASKS, loadProfile, saveProfile, weaponById, claimTasks } from './progression.js';

const params = new URLSearchParams(location.search);
const MANUAL = params.has('manual');
const coarse = matchMedia('(pointer: coarse)').matches;
const touchDefault = params.has('touch') || coarse || !('requestPointerLock' in HTMLCanvasElement.prototype);
let touchMode = touchDefault;
const lite = params.has('lite');
const mobileQuality = lite || params.has('mobile') || coarse;
const PR_MAX = Math.min(devicePixelRatio || 1, lite ? 0.75 : mobileQuality ? 1 : 1.5);
const HIP_FOV = 62;
let ZOOMS = [4, 8, 16]; // replaced by equipped weapon
const YAW_LIMIT = 1.02, PITCH_MIN = -0.6, PITCH_MAX = 0.3;
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const damp = (a, b, k, dt) => a + (b - a) * (1 - Math.exp(-k * dt));
const V3 = THREE.Vector3;
const ZONE_NAME = { head: '头部', neck: '颈部', chest: '胸腔', body: '躯干', leg: '腿部', arm: '手臂' };
const fovForZoom = (m) => THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(HIP_FOV / 2)) / m));

// ---------------------------------------------------------------- renderer
let renderer;
try {
  renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
} catch (e) {
  window.__bootError?.('WebGL 初始化失败：' + (e?.message || e));
  throw e;
}
renderer.domElement.addEventListener('webglcontextlost', (e) => { e.preventDefault(); window.__bootError?.('图形上下文丢失，请点重试或低画质进入。'); });
renderer.setPixelRatio(PR_MAX);
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.shadowMap.autoUpdate = false;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.12;
renderer.info.autoReset = false;
document.body.prepend(renderer.domElement);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(HIP_FOV, innerWidth / innerHeight, 0.03, 2600);
scene.add(camera);
const loadingEl = document.getElementById('loading');
const setLoading = (t) => { if (loadingEl) loadingEl.querySelector('p').textContent = t; };
const nextFrame = () => new Promise((r) => setTimeout(r, 16));

setLoading('生成雪原与林线…'); await nextFrame();
const world = createWorld(scene, { shadowSize: lite ? 512 : mobileQuality ? 1024 : 4096 });
const h0 = world.height(0, 0);
const bunker = createBunker(h0, rng(3));
scene.add(bunker.group);
const eye = BUNKER.eye.clone().add(bunker.group.position);
const startEye = eye.clone();
camera.position.copy(eye);

setLoading('锻造步枪…'); await nextFrame();
const rifle = createRifle(renderer);

const wolfCount = Number(params.get('wolves') || (lite ? 4 : mobileQuality ? 6 : 8));
const wolves = new WolfPack(scene, world, {
  defer: true,
  resolution: Number(params.get('res') || (lite ? 0.02 : mobileQuality ? 0.014 : 0.009)),
  shells: Number(params.get('shells') || (lite ? 4 : mobileQuality ? 8 : 24)),
});
for (let i = 0; i < wolfCount; i++) {
  setLoading(`狼群正在林中集结… ${i + 1}/${wolfCount}`); await nextFrame();
  wolves.addOne();
}
const soldierCount = Number(params.get('soldiers') || (lite ? 3 : mobileQuality ? 5 : 6));
const squad = new SoldierSquad(scene, world, { defer: true });
for (let i = 0; i < soldierCount; i++) {
  setLoading(`日军正在林中集结… ${i + 1}/${soldierCount}`); await nextFrame();
  squad.addOne();
}
setLoading('最后检查碉堡…'); await nextFrame();
const pack = new Horde(wolves, squad);

const particles = new Particles(scene);
const decals = new Decals(scene, world.height);
const bunkerBox = new THREE.Box3(new V3(-2.75, h0 - 0.5, -1.02), new V3(2.75, h0 + 2.4, 3.4));
const snowfall = createSnowfall(scene, bunkerBox, lite ? 1500 : mobileQuality ? 3000 : 9000);
const audio = new GameAudio();
const hud = new HUD({ dprCap: mobileQuality ? 1 : 2 });
hud.setTouch(touchMode);

// ---------------------------------------------------------------- progression
const profile = loadProfile();
let weapon = weaponById(profile.equipped);
function applyWeapon() {
  weapon = weaponById(profile.equipped);
  ZOOMS = weapon.zooms;
  ballistics.setWeapon(weapon);
  rifle.setBoltTime(weapon.boltTime);
  P.zoomI = Math.min(1, ZOOMS.length - 1);
  P.mag = Math.min(P.mag, weapon.mag);
}
function earnCoins(n, why) {
  if (!n) return;
  profile.coins += n;
  saveProfile(profile);
  if (why) hud.feed(`${why} <b>🪙+${n}</b>`, 'kill');
}
function checkTasks() {
  for (const t of claimTasks(profile)) hud.feed(`任务完成：${t.name} <b>🪙+${t.reward}</b>`, 'head');
}
function openArmory(onClose) {
  hud.showArmory(profile, WEAPONS, TASKS, {
    onClose,
    onBuy(id) {
      const w = weaponById(id);
      if (profile.owned.includes(id) || profile.coins < w.price) return;
      profile.coins -= w.price;
      profile.owned.push(id);
      profile.equipped = id;
      saveProfile(profile);
      applyWeapon();
      openArmory(onClose);
    },
    onEquip(id) {
      profile.equipped = id;
      saveProfile(profile);
      applyWeapon();
      openArmory(onClose);
    },
    onDemoRecharge() {
      // Demo only: no real payment is taken.
      profile.coins += 500;
      saveProfile(profile);
      openArmory(onClose);
    },
  });
}
const titleOpts = () => ({ coins: profile.coins, weaponName: weapon.name, onArmory: () => openArmory(() => hud.showTitle(best(), startGame, titleOpts())) });

// bullet seen in the kill cam
const bulletMesh = new THREE.Mesh(
  new THREE.LatheGeometry([[0, 0], [0.0039, 0.004], [0.0039, 0.018], [0.0028, 0.027], [0, 0.034]].map(([r, y]) => new THREE.Vector2(r, y)), 16).rotateX(-Math.PI / 2),
  new THREE.MeshStandardMaterial({ color: 0xb87333, metalness: 1, roughness: 0.25, emissive: 0x2a1405 }),
);
const trail = new THREE.Mesh(
  new THREE.CylinderGeometry(0.0006, 0.0035, 1, 8, 1, true).translate(0, -0.5, 0).rotateX(Math.PI / 2),
  new THREE.MeshBasicMaterial({ color: 0x9fb8ff, transparent: true, opacity: 0.07, blending: THREE.AdditiveBlending, depthWrite: false }),
);
bulletMesh.visible = trail.visible = false;
scene.add(bulletMesh, trail);

// ---------------------------------------------------------------- post
const floatColor = renderer.extensions.has('EXT_color_buffer_float') || renderer.extensions.has('EXT_color_buffer_half_float');
const rt = new THREE.WebGLRenderTarget(1, 1, {
  type: floatColor ? THREE.HalfFloatType : THREE.UnsignedByteType, samples: mobileQuality ? 0 : 4,
});
const composer = new EffectComposer(renderer, rt);
const scenePass = new RenderPass(scene, camera);
const riflePass = new RenderPass(rifle.scene, rifle.camera);
riflePass.clear = false;
riflePass.clearDepth = true;
composer.addPass(scenePass);
composer.addPass(riflePass);
if (!mobileQuality) composer.addPass(new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), 0.55, 0.4, 1.5));
composer.addPass(new OutputPass());

let renderDirty = true;
function resize() {
  const w = innerWidth, h = innerHeight, pr = renderer.getPixelRatio();
  camera.aspect = w / h; camera.updateProjectionMatrix();
  kc.cam.aspect = w / h; kc.cam.updateProjectionMatrix();
  rifle.resize(w / h);
  renderer.setSize(w, h);
  composer.setPixelRatio(pr);
  composer.setSize(w, h);
  particles.setScale(h * pr);
  snowfall.uniforms.uScale.value = h * pr;
  renderDirty = true;
}

// ---------------------------------------------------------------- state
const P = {};
const G = { mode: 'title', paused: false, wave: 0, toSpawn: 0, spawnT: 0, breakT: 0, timeScale: 1, time: 0, boltIn: -1, packAngle: 0 };
const PK = { active: false, timeLeft: 0, aiScore: 0, aiKills: 0, nextShot: 0 };
const PK_DURATION = 120;
function updatePK(dt) {
  if (!PK.active) return;
  PK.timeLeft -= dt;
  hud.setPK({ timeLeft: PK.timeLeft, myScore: P.score, myKills: P.kills, aiScore: PK.aiScore, aiKills: PK.aiKills });
  if (PK.timeLeft <= 0) { endPK(); return; }
  if ((PK.nextShot -= dt) > 0) return;
  PK.nextShot = 7 + Math.random() * 5; // AI fires every 7-12 s
  const targets = pack.alive.filter((a) => a.state !== 'emerge');
  const pan = (Math.random() - 0.5) * 1.2;
  if (!targets.length || Math.random() > 0.72) {
    audio.enemyShot(160 + Math.random() * 80, pan, { near: false });
    hud.feed('AI 狙击手开枪了 · 未命中', 'hit');
    return;
  }
  const agent = targets[Math.floor(Math.random() * targets.length)];
  const dist = agent.position.distanceTo(eye);
  audio.enemyShot(dist, panOf(agent.position), { near: true });
  const head = Math.random() < 0.25;
  const pts = 100 + (head ? 150 : 0) + Math.round(dist * 0.6);
  if (agent.damage(head ? 'head' : 'chest', new V3(0, 0, 1))) {
    PK.aiKills++;
    PK.aiScore += pts;
    hud.feed(`AI 狙击手${head ? '爆头' : ''}击杀${agent.kind === 'soldier' ? '日军' : '狼'} · ${dist.toFixed(0)} 米 <b>+${pts}</b>`, 'hit');
  }
}
function endPK() {
  if (!PK.active) return;
  PK.active = false;
  hud.showPK(false);
  const win = P.score > PK.aiScore, draw = P.score === PK.aiScore;
  if (win) { profile.stats.pkWins++; saveProfile(profile); }
  earnCoins(win ? 200 : draw ? 100 : 50, win ? 'PK 胜利奖励' : draw ? 'PK 平局奖励' : 'PK 参与奖励');
  checkTasks();
  gameOver(`PK ${win ? '胜利 🏆' : draw ? '平局' : '惜败'}：你 ${P.score} 分（击杀 ${P.kills}） vs AI 狙击手 ${PK.aiScore} 分（击杀 ${PK.aiKills}）`);
}
function resetPlayer() {
  Object.assign(P, {
    yaw: 0, pitch: -0.025, lookVX: 0, lookVY: 0, scoped: false, zoomI: 1, fov: HIP_FOV,
    breath: 1, holding: false, shift: false, exhausted: 0, swayAmp: 0.004,
    mag: weapon.mag, chambered: true, health: 100, score: 0, kills: 0, headshots: 0, shots: 0, hits: 0, longest: 0,
    punch: 0, punchV: 0, shake: 0, range: 0, rangeT: 0,
  });
}
resetPlayer();

const kc = { active: false, cam: new THREE.PerspectiveCamera(48, innerWidth / innerHeight, 0.01, 2600), phase: '', t: 0, bullet: null, agent: null, center: new V3(), angle: 0, base: 0.1 };
scene.add(kc.cam);
resize();
addEventListener('resize', resize);

// ---------------------------------------------------------------- input
const canvas = renderer.domElement;
const locked = () => document.pointerLockElement === canvas;
const canAct = () => G.mode === 'playing' && !G.paused;
const moveInput = new THREE.Vector2();
const moveForward = new V3(), moveRight = new V3();
const touchInput = bindTouch(canvas, hud.controls, {
  active: () => touchMode && canAct() && !kc.active,
  enabled: (action) => touchMode && canAct() && (kc.active ? action === 'skip' : action !== 'skip'),
  look(dx, dy) {
    // Predictable sensitivity even while the lens is transitioning; scoped aim is still finer.
    const s = (P.scoped ? 0.53 : 3.2) / Math.max(280, Math.min(innerWidth, innerHeight));
    look(-dx * s, -dy * s);
  },
  move: (right, forward) => moveInput.set(right, forward),
  fire,
  scope: setScoped,
  breath: (on) => { P.shift = on; syncTouch(); },
  pause: () => setPaused(true),
  skip: endKillcam,
});
function syncTouch() { if (touchMode) hud.touchState(P.scoped, P.shift); }
function clearInput() {
  touchInput.reset();
  P.shift = false;
  P.lookVX = P.lookVY = 0;
  setScoped(false);
}
function setPaused(paused) {
  G.paused = paused;
  if (paused) clearInput();
  audio.setPaused(paused);
  hud.showPause(paused);
}
// Chrome rejects a re-lock for ~1 s after Esc; the next click simply tries again.
const relock = () => {
  if (G.mode !== 'playing' || touchMode || MANUAL) return;
  audio.resume();
  if (locked()) { setPaused(false); return; }
  try { canvas.requestPointerLock()?.catch?.(() => {}); } catch { /* retry on next click */ }
};
canvas.addEventListener('click', () => {
  if (touchMode) return;
  if (kc.active) { endKillcam(); return; }
  relock();
});
hud.pause.addEventListener('click', (event) => {
  if (G.mode !== 'playing') return;
  if (touchMode) {
    if (!event.target.closest('.start:not(.mute)')) return;
    audio.resume();
    setPaused(false);
  }
  else relock();
});
function toggleMute() { audio.setMuted(!audio.muted); hud.setMuted(audio.muted); }
hud.pause.querySelector('.mute').onclick = (event) => { event.stopPropagation(); toggleMute(); };
// If the browser interrupted audio without hiding the page, retry on the next trusted action.
addEventListener('pointerdown', (event) => { if (event.isTrusted && canAct()) audio.resume(); }, true);
document.addEventListener('pointerlockchange', () => {
  if (G.mode !== 'playing' || MANUAL || touchMode) return;
  setPaused(!locked() || document.hidden);
});
document.addEventListener('visibilitychange', () => {
  if (document.hidden && G.mode === 'playing') setPaused(true);
});
addEventListener('blur', () => {
  clearInput();
  if (touchMode && G.mode === 'playing') setPaused(true);
});
// Browser chrome may resize the viewport without a rotation; only reset on a change of orientation.
let portrait = innerHeight > innerWidth;
addEventListener('resize', () => {
  const next = innerHeight > innerWidth;
  if (touchMode && next !== portrait) clearInput();
  portrait = next;
});
document.addEventListener('mousemove', (e) => {
  if (touchMode || !locked() || G.paused || kc.active) return;
  const s = 0.0021 * (P.fov / HIP_FOV);
  look(-e.movementX * s, -e.movementY * s);
});
function look(dyaw, dpitch) {
  const yaw = P.yaw, pitch = P.pitch;
  P.yaw = clamp(P.yaw + dyaw, -YAW_LIMIT, YAW_LIMIT);
  P.pitch = clamp(P.pitch + dpitch, PITCH_MIN, PITCH_MAX);
  P.lookVX += dyaw * 60; P.lookVY += dpitch * 60;
  // Rightward drag turns the -Z camera toward +X. Keep the shot ray current between frames.
  camera.rotation.y += P.yaw - yaw;
  camera.rotation.x += P.pitch - pitch;
  camera.updateMatrixWorld();
}
function setScoped(on) {
  const allowed = on && (touchMode || !rifle.busy);
  if (allowed && !P.scoped) audio.play('cloth', { gain: 0.6 });
  P.scoped = allowed;
  syncTouch();
}
function setZoom(index) {
  if (index !== P.zoomI) audio.play('zoom', { gain: 0.5 });
  P.zoomI = index;
  syncTouch();
}
addEventListener('mousedown', (e) => {
  if (touchMode || !locked() || !canAct() || kc.active) return;
  if (e.button === 0) fire();
  if (e.button === 2) setScoped(true);
});
addEventListener('mouseup', (e) => { if (!touchMode && e.button === 2) setScoped(false); });
canvas.addEventListener('contextmenu', (e) => e.preventDefault());
addEventListener('wheel', (e) => {
  if (!touchMode && P.scoped && canAct() && !kc.active) setZoom(clamp(P.zoomI + (e.deltaY > 0 ? -1 : 1), 0, ZOOMS.length - 1));
}, { passive: true });
addEventListener('keydown', (e) => {
  if (e.code === 'KeyM' && !e.repeat) toggleMute();
  if (touchMode || (!locked() && !MANUAL) || !canAct() || kc.active) return;
  if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') P.shift = true;
  if (e.code === 'KeyR') reload();
});
addEventListener('keyup', (e) => { if (!touchMode && (e.code === 'ShiftLeft' || e.code === 'ShiftRight')) P.shift = false; });

// ---------------------------------------------------------------- shooting
const ballistics = new Ballistics({ height: world.height, pack, onHit, onGround });
const _dir = new V3(), _tmp = new V3();
const pending = [];
let playTime = 0;
const after = (delay, fn) => pending.push({ at: playTime + delay, fn });
function advanceEvents(dt) {
  playTime += dt;
  for (let i = 0; i < pending.length && G.mode === 'playing';) {
    if (pending[i].at > playTime) { i++; continue; }
    pending.splice(i, 1)[0].fn();
  }
}

function aimDir(out) { return camera.getWorldDirection(out); }

function fire() {
  if (G.mode !== 'playing' || G.paused || kc.active) return;
  if (!P.chambered || rifle.busy) { audio.play('dry', { gain: 0.5 }); return; }
  P.chambered = false;
  if (!touchMode) P.mag--;
  P.shots++;
  const origin = camera.getWorldPosition(new V3());
  const dir = aimDir(new V3());
  const wall = touchMode ? bunker.shotBlock(origin, ballistics.launchVelocity(dir).normalize()) : null;
  const pred = wall ? null : ballistics.predict(origin, dir);
  const b = wall ? null : ballistics.fire(origin, dir);
  if (wall) {
    audio.play('chip', { gain: 0.42 });
    particles.snowPuff(wall, dir, 7, 0.35);
  }
  rifle.fire();
  bunker.flash.intensity = 40;
  audio.gunshot();
  pack.alertAll();
  P.punchV += 1.5;
  P.shake = Math.max(P.shake, 0.25);
  if (!wall) particles.smoke(new V3(eye.x, 1.45 + bunker.group.position.y, -1.9).addScaledVector(dir, 0.3), dir);
  G.boltIn = touchMode ? 0 : P.mag > 0 ? 0.35 : -1;
  if (!touchMode && P.mag === 0) hud.setHint('弹仓已空 · 按 R 装弹');
  const far = pred && pred.agent && pred.point.distanceTo(origin) > 70;
  if (far && VITAL.has(pred.zone) && (pred.zone === 'head' || Math.random() < 0.55 || params.has('killcam'))) startKillcam(b, pred);
}

function reload() {
  if (touchMode || !canAct() || kc.active || rifle.busy || P.mag >= weapon.mag) return;
  setScoped(false);
  rifle.reload();
  audio.play('boltUp', { gain: 0.6 });
  G.boltIn = -1;
}

function onHit(b, hit) {
  const agent = hit.agent, dist = b.pos.distanceTo(b.origin);
  const dir = b.vel.clone().normalize();
  const wasMoving = agent.anim.speed > 1.5;
  const killed = agent.damage(hit.zone, dir, weapon.damage);
  const soldier = agent.kind === 'soldier';
  P.hits++;
  particles.blood(b.pos, dir, killed ? 70 : 40, kc.active ? 26 : 8);
  decals.add('blood', _tmp.copy(b.pos).addScaledVector(dir, 0.6 + Math.random()), 0.35 + Math.random() * 0.3);
  audio.impact('flesh', dist, { immediate: kc.active });
  hud.hitMarker(killed);
  if (killed) {
    const head = hit.zone === 'head';
    P.kills++;
    if (head) P.headshots++;
    P.longest = Math.max(P.longest, dist);
    const pts = 100 + (head ? 150 : hit.zone === 'chest' ? 50 : 0) + Math.round(dist * 0.6) + (wasMoving ? 60 : 0);
    P.score += pts;
    profile.stats.kills++;
    if (head) profile.stats.headshots++;
    if (dist >= 150) profile.stats.longshots++;
    saveProfile(profile);
    earnCoins(10 + (head ? 15 : 0));
    checkTasks();
    hud.feed(`${head ? '爆头击杀' : ZONE_NAME[hit.zone] + '击杀'} · ${soldier ? '日军' : '狼'} · ${dist.toFixed(0)} 米${wasMoving ? ' · 移动目标' : ''} <b>+${pts}</b>`, head ? 'head' : 'kill');
    const chest = agent.zones[4].world.clone();
    after(0.5, () => decals.add('blood', chest, 1.1 + Math.random() * 0.4, { grow: 5 }));
    for (const o of pack.alive) if (o.kind === 'wolf' && o.position.distanceTo(agent.position) < 22 && Math.random() < 0.5 && o.state !== 'attack') o.setState('flee');
  } else {
    P.score += 25;
    hud.feed(`命中${ZONE_NAME[hit.zone]} · ${dist.toFixed(0)} 米 · ${soldier ? '日军负伤后撤' : '狼负伤逃窜'}`, 'hit');
  }
  if (kc.active && kc.bullet === b) killcamImpact(b.pos, agent);
}

function onGround(b) {
  const dist = b.pos.distanceTo(b.origin), dir = b.vel.clone().normalize();
  particles.snowPuff(b.pos, dir);
  decals.add('hole', b.pos, 0.2 + Math.random() * 0.1);
  audio.impact('snow', dist, { immediate: kc.active });
  for (const o of pack.alive) if (o.kind === 'wolf' && o.position.distanceTo(b.pos) < 7 && o.state !== 'attack' && o.state !== 'charge') o.setState('flee');
  if (kc.active && kc.bullet === b) killcamImpact(b.pos, null);
}

// ---------------------------------------------------------------- kill cam
function startKillcam(b, pred) {
  if (touchMode) clearInput();
  kc.active = true; kc.phase = 'flight'; kc.t = 0; kc.bullet = b; kc.agent = pred.agent;
  kc.base = clamp(pred.time / 1.4, 0.012, 0.2);
  G.timeScale = kc.base;
  hud.letterbox(true);
  audio.slowmo(true);
}
function killcamImpact(p, agent) {
  kc.phase = 'after'; kc.t = 0;
  kc.center.copy(agent ? agent.zones[4].world : p);
  const off = new V3().subVectors(kc.cam.position, kc.center);
  kc.angle = Math.atan2(off.x, off.z);
  G.timeScale = agent ? 0.33 : 0.25;
}
function endKillcam() {
  if (!kc.active) return;
  kc.active = false;
  G.timeScale = 1;
  bulletMesh.visible = trail.visible = false;
  hud.letterbox(false);
  audio.slowmo(false);
}
const UP = new V3(0, 1, 0);
function updateKillcam(rdt) {
  kc.t += rdt;
  const b = kc.bullet;
  if (kc.phase === 'flight') {
    if (!b.alive && kc.t > 0.05) { killcamImpact(b.pos, null); return; }
    const d = _dir.copy(b.vel).normalize();
    const side = _tmp.crossVectors(d, UP).normalize();
    kc.cam.position.copy(b.pos).addScaledVector(d, -0.42).addScaledVector(side, 0.085).addScaledVector(UP, 0.03);
    kc.cam.lookAt(b.pos.x + d.x * 4, b.pos.y + d.y * 4, b.pos.z + d.z * 4);
    bulletMesh.position.copy(b.pos);
    bulletMesh.lookAt(_tmp.copy(b.pos).add(d));
    trail.position.copy(b.pos);
    trail.lookAt(_tmp.copy(b.pos).add(d));
    trail.scale.set(1, 1, 1.2);
    bulletMesh.visible = trail.visible = true;
    const rem = kc.agent ? b.pos.distanceTo(kc.agent.zones[4].world) : 1e9;
    G.timeScale = rem < 9 ? 0.016 : kc.base;
  } else {
    bulletMesh.visible = trail.visible = false;
    kc.angle += rdt * 0.45;
    const R = 2.5;
    kc.cam.position.set(kc.center.x + Math.sin(kc.angle) * R, 0, kc.center.z + Math.cos(kc.angle) * R);
    kc.cam.position.y = Math.max(world.height(kc.cam.position.x, kc.cam.position.z) + 0.35, kc.center.y + 0.45);
    kc.cam.lookAt(kc.center.x, kc.center.y - 0.15, kc.center.z);
    if (kc.t > (kc.agent ? 3.2 : 1.2)) endKillcam();
  }
}

// ---------------------------------------------------------------- waves
const R = rng(11);
function spawnEnemy(kind) {
  const ag = pack.free(kind);
  if (!ag) return false;
  const soldier = kind === 'soldier';
  const a = (soldier ? G.squadAngle : G.packAngle) + (R() - 0.5) * (soldier ? 0.35 : 0.5), r = (soldier ? 226 : 232) + R() * 30;
  const pos = new V3(Math.sin(a) * r, 0, -Math.cos(a) * r);
  const target = bunker.attackPoint((R() - 0.5) * 2.6);
  const first = soldier ? G.firstSoldier : G.firstWolf;
  ag.spawn(pos, target, { mult: Math.min(1.3, 1 + (G.wave - 1) * 0.05), seed: R(), howl: first });
  if (soldier && first) audio.bugle(r, panOf(pos));
  if (soldier) G.firstSoldier = false; else G.firstWolf = false;
  return true;
}
function startWave(n) {
  G.wave = n;
  G.spawnW = 2 + Math.floor(n * 0.6);
  G.spawnS = 1 + Math.floor(n * 0.7);
  G.toSpawn = G.spawnW + G.spawnS;
  G.spawnT = 1.2;
  G.breakT = 0;
  G.packAngle = (R() - 0.5) * 1.1;
  // the infantry comes out of the trees on the other flank from the pack
  G.squadAngle = clamp(G.packAngle + (G.packAngle > 0 ? -1 : 1) * (0.45 + R() * 0.3), -0.85, 0.85);
  G.firstWolf = G.firstSoldier = true;
  pack.clearDead();
  profile.stats.wave = Math.max(profile.stats.wave, n); saveProfile(profile); checkTasks();
  hud.showBanner(`第 ${n} 波`, n === 1 ? '狼群与日军从林线里出现了' : `${G.spawnW} 只狼 · ${G.spawnS} 名日军正在逼近`);
}
function updateWaves(dt) {
  if (G.wave === 0) { if ((G.breakT -= dt) <= 0) startWave(1); return; }
  if (G.toSpawn > 0 && (G.spawnT -= dt) <= 0) {
    const kind = R() * G.toSpawn < G.spawnS ? 'soldier' : 'wolf';
    if (spawnEnemy(kind)) {
      if (kind === 'soldier') G.spawnS--; else G.spawnW--;
      G.toSpawn--;
      G.spawnT = (2.2 + R() * 3.5) / (1 + G.wave * 0.08);
    } else G.spawnT = 0.5;
  }
  if (G.toSpawn === 0 && pack.alive.length === 0) {
    if (G.breakT <= 0) {
      G.breakT = 6;
      const bonus = 200 * G.wave;
      P.score += bonus;
      profile.stats.wave = Math.max(profile.stats.wave, G.wave);
      saveProfile(profile);
      earnCoins(50 * G.wave, `第 ${G.wave} 波肃清奖励`);
      checkTasks();
      P.health = Math.min(100, P.health + 20);
      hud.showBanner(`第 ${G.wave} 波 · 肃清`, `奖励 +${bonus} · 体力恢复`);
      G.waveCleared = true;
    } else if ((G.breakT -= dt) <= 0) startWave(G.wave + 1);
  }
}

const slots = [-0.62, 0.62].map((x) => bunker.rearSpot(x));
const hooks = {
  claimSlot(agent) {
    const taken = new Set(pack.agents.filter((a) => a.alive && a.slot).map((a) => a.slot));
    let best = null, bd = Infinity;
    for (const s of slots) {
      if (taken.has(s)) continue;
      const d = agent.position.distanceTo(s.stand);
      if (d < bd) { bd = d; best = s; }
    }
    return best;
  },
  onRear(agent) {
    audio.wolf('growl', agent.position.distanceTo(eye), panOf(agent.position), 0.95);
  },
  onSnarl(agent) {
    audio.wolf('growl', agent.position.distanceTo(eye), panOf(agent.position), 0.9 + Math.random() * 0.2);
  },
  onAttack(agent) {
    if (G.mode !== 'playing') return;
    const d = agent.position.distanceTo(eye);
    const soldier = agent.kind === 'soldier';
    hurtPlayer((soldier ? 11 : 8) * (1 + G.wave * 0.05), 0.7);
    if (soldier) audio.play('flesh', { gain: 0.9, pan: panOf(agent.position) * 0.5 });
    else audio.wolf('growl', d, panOf(agent.position));
  },
  /** Enemy rifleman fires at the slit: odds fall with range, a wounded man shoots worse. */
  onShoot(agent, dist) {
    if (G.mode !== 'playing') return;
    const pan = panOf(agent.position);
    const muzzle = agent.anim.muzzle(_tmp);
    particles.muzzleFlash(muzzle, _dir.subVectors(eye, muzzle).normalize());
    const p = clamp(0.3 - dist / 1000, 0.06, 0.28) * (agent.wounded ? 0.6 : 1) * (dist < 5 ? 2.5 : 1);
    const hit = Math.random() < p;
    const wall = !hit && Math.random() < 0.55;
    audio.enemyShot(dist, pan, { near: hit || Math.random() < 0.6, wall });
    if (wall) {
      const s = new V3((Math.random() - 0.5) * 4.2, 0.9 + Math.random() * 1.2, -1.05).add(bunker.group.position);
      after(dist / 720, () => particles.snowPuff(s, new V3(0, 0, 1), 10, 0.4));
    }
    if (hit) after(dist / 720, () => hurtPlayer(7 + Math.random() * 6, 0.5));
  },
  onShout(agent, word) {
    audio.shout(word, agent.position.distanceTo(eye), panOf(agent.position));
  },
  onHowl(agent) {
    audio.wolf('howl', agent.position.distanceTo(eye), panOf(agent.position), 0.92 + Math.random() * 0.16);
  },
};
function hurtPlayer(amount, shake) {
  P.health = Math.max(0, P.health - amount);
  P.shake = Math.max(P.shake, shake);
  hud.flashDamage(1);
  audio.play('hurt', { gain: 0.5 });
  if (P.health <= 0) gameOver();
}
function panOf(p) {
  // Column zero is screen-right: with a -Z view, a cue at +X pans right.
  const rightWorld = new V3().setFromMatrixColumn(camera.matrixWorld, 0).setY(0).normalize();
  return rightWorld.dot(new V3().subVectors(p, eye).setY(0).normalize());
}
pack.agents.forEach((ag) => {
  ag.anim.onFootPlant = (leg, pos, yaw, speed) => {
    if (speed <= 0.3) return;
    decals.footprint(pos, yaw);
    const dist = pos.distanceTo(eye);
    if (dist <= 42) audio.footstep(ag.kind === 'soldier', dist, panOf(pos), speed);
  };
  ag.anim.onBodyFall = (p) => {
    p.y = world.height(p.x, p.z) + 0.05;
    particles.snowPuff(p, new V3(), 26, 0.35);
    audio.impact('snow', p.distanceTo(eye), { immediate: kc.active });
  };
});

// ---------------------------------------------------------------- flow
const BEST_KEY = 'sniperwolf.best';
const best = () => { try { return Number(localStorage.getItem(BEST_KEY) || 0); } catch { return 0; } };
function startGame(pointerType, mode = 'normal') {
  if (G.mode === 'title' && pointerType && !params.has('touch')) {
    touchMode = pointerType === 'touch' || pointerType === 'pen' || !canvas.requestPointerLock;
    hud.setTouch(touchMode);
  }
  clearInput();
  audio.init();
  audio.stopCues();
  audio.setThreat(0);
  pending.length = 0;
  playTime = 0;
  resetPlayer();
  eye.copy(startEye);
  camera.position.copy(eye);
  camera.updateMatrixWorld();
  rifle.reset();
  syncTouch();
  pack.reset(); ballistics.clear(); particles.clear(); decals.clear();
  endKillcam();
  G.mode = 'playing'; G.wave = 0; G.breakT = 2.5; G.timeScale = 1; G.boltIn = -1;
  applyWeapon();
  P.mag = weapon.mag;
  PK.active = mode === 'pk';
  PK.timeLeft = PK_DURATION; PK.aiScore = 0; PK.aiKills = 0; PK.nextShot = 8;
  hud.showPK(PK.active);
  if (PK.active) hud.setPK({ timeLeft: PK.timeLeft, myScore: 0, myKills: 0, aiScore: 0, aiKills: 0 });
  hud.hideTitle(); hud.hideGameOver(); setPaused(!touchMode && !MANUAL && !locked()); hud.playing(true);
  hud.setHint(PK.active ? `PK 模式：${PK_DURATION} 秒内分数超过 AI 狙击手！` : touchMode ? '左摇杆移动 · 右手瞄准' : '右键开镜 · 滚轮变倍 · Shift 屏息');
  clearTimeout(G.hintTimer);
  G.hintTimer = setTimeout(() => { if (P.mag > 0) hud.setHint(''); }, 6000);
  relock();
}
function gameOver(pkText = '') {
  if (PK.active && !pkText) pkText = `PK 惜败（碉堡失守）：你 ${P.score} 分 vs AI 狙击手 ${PK.aiScore} 分`;
  PK.active = false;
  hud.showPK(false);
  G.mode = 'over';
  pending.length = 0;
  clearInput();
  endKillcam();
  G.timeScale = 0.35;
  const prev = best(), newBest = P.score > prev;
  if (newBest) { try { localStorage.setItem(BEST_KEY, String(P.score)); } catch { /* file preview may block storage */ } }
  if (document.pointerLockElement) document.exitPointerLock();
  hud.playing(false);
  setTimeout(() => hud.showGameOver({ ...P, wave: G.wave, newBest, pk: pkText }, startGame, { coins: profile.coins, onArmory: () => openArmory(() => hud.showGameOver({ ...P, wave: G.wave, newBest, pk: pkText }, startGame, { coins: profile.coins, onArmory: () => openArmory() })) }), 900);
}
applyWeapon();
hud.showTitle(best(), startGame, titleOpts());

// ---------------------------------------------------------------- rangefinder
function measureRange(origin, dir) {
  const end = _tmp.copy(origin).addScaledVector(dir, 900);
  const h = pack.segmentHit(origin, end);
  let tWolf = h ? h.t * 900 : Infinity;
  let prev = 0;
  for (let s = 2; s < Math.min(900, tWolf); s += s < 100 ? 1 : 3) {
    const x = origin.x + dir.x * s, y = origin.y + dir.y * s, z = origin.z + dir.z * s;
    if (y < world.height(x, z)) {
      let lo = prev, hi = s;
      for (let i = 0; i < 10; i++) {
        const m = (lo + hi) / 2;
        if (origin.y + dir.y * m < world.height(origin.x + dir.x * m, origin.z + dir.z * m)) hi = m; else lo = m;
      }
      return hi;
    }
    prev = s;
  }
  return isFinite(tWolf) ? tWolf : 0;
}

// ---------------------------------------------------------------- frame
const clock = new THREE.Clock();
const shadowFocus = new V3(0, 0, -110);
let titleT = 0, shadowAt = 0, shadowMode = '';

function tick(rdt) {
  rdt = Math.min(rdt, 0.05);
  if (G.paused && !renderDirty) return;
  if (G.paused) rdt = 0;
  renderDirty = false;
  const playing = G.mode === 'playing' && !G.paused;
  const dt = playing || G.mode === 'over' ? rdt * G.timeScale : 0;
  G.time += rdt;

  if (kc.active && !G.paused) updateKillcam(rdt);
  if (G.mode === 'title') {
    titleT += rdt;
    P.yaw = Math.sin(titleT * 0.08) * 0.35;
    P.pitch = -0.04;
  }

  // breath, sway, recoil
  const scoped = P.scoped && G.mode === 'playing' && !G.paused && rifle.state.reload < 0;
  P.holding = scoped && P.shift && P.breath > 0 && P.exhausted <= 0;
  if (P.holding) { P.breath -= rdt / 5; if (P.breath <= 0) { P.breath = 0; P.exhausted = 2.5; } }
  else { P.breath = Math.min(1, P.breath + rdt / 3.2); P.exhausted -= rdt; }
  const swayTarget = (scoped ? 0.0024 : 0.004) * weapon.sway * (P.holding ? 0.1 : 1) * (P.exhausted > 0 ? 2.4 : 1) * (P.health < 35 ? 1.5 : 1);
  P.swayAmp = damp(P.swayAmp, swayTarget, P.holding ? 3 : 1.5, rdt);
  const t = G.time, A = P.swayAmp;
  const swayX = A * (Math.sin(t * 0.63) * 0.6 + Math.sin(t * 1.37 + 1.2) * 0.3 + Math.sin(t * 2.9) * 0.1);
  const swayY = A * (Math.sin(t * 0.81 + 2) * 0.45 + Math.sin(t * 1.73) * 0.25 + Math.sin(t * 1.5) * 0.5);
  P.punchV += (-P.punch * 90 - P.punchV * 11) * rdt;
  P.punch += P.punchV * rdt;
  P.shake = Math.max(0, P.shake - rdt * 1.6);
  const sh = P.shake * P.shake * 0.02;
  audio.breath(P.holding, rdt, P.health < 35 ? 1.5 : 1);

  // camera
  P.fov = damp(P.fov, scoped ? fovForZoom(ZOOMS[P.zoomI]) : HIP_FOV, 16, rdt);
  camera.fov = P.fov;
  camera.updateProjectionMatrix();
  camera.rotation.set(P.pitch + swayY + P.punch + (Math.random() - 0.5) * sh, P.yaw + swayX + (Math.random() - 0.5) * sh, 0, 'YXZ');
  if (touchMode && playing && !kc.active && moveInput.lengthSq() > 0) {
    camera.getWorldDirection(moveForward).setY(0).normalize();
    // Forward -Z crossed with world up gives +X for right at the default view.
    moveRight.crossVectors(moveForward, UP);
    const step = (scoped ? 1.15 : 2.45) * rdt;
    eye.addScaledVector(moveForward, moveInput.y * step).addScaledVector(moveRight, moveInput.x * step);
    bunker.constrainEye(eye);
  }
  camera.position.copy(eye);
  camera.updateMatrixWorld();

  // weapon
  const ev = rifle.update(rdt, { ads: scoped ? 1 : 0, look: { x: P.lookVX, y: P.lookVY } });
  P.lookVX *= Math.exp(-rdt * 20); P.lookVY *= Math.exp(-rdt * 20);
  for (const e of ev) {
    audio.play(e, { gain: 0.7 });
    if (e === 'boltBack') audio.play('casing', { gain: 0.45, when: 0.38, pan: 0.25, rate: 0.9 + Math.random() * 0.2 });
    if (e === 'boltForward' && P.mag > 0) P.chambered = true;
    if (e === 'reloadDone') { P.mag = weapon.mag; P.chambered = true; hud.setHint(''); }
  }
  if (G.boltIn >= 0 && (G.boltIn -= rdt) < 0) rifle.cycleBolt();

  // simulation
  if (dt > 0) {
    if (G.mode === 'playing') {
      advanceEvents(dt);
      if (G.mode === 'playing') { updateWaves(dt); updatePK(dt); }
    }
    pack.update(dt, eye, hooks);
    ballistics.step(dt);
    particles.update(dt, world.height);
    decals.update(dt);
  }
  bunker.update(rdt, G.time);

  // rangefinder + shadow focus + snowfall volume
  const fwd = aimDir(_dir);
  if ((P.rangeT -= rdt) <= 0 && scoped) {
    P.rangeT = 0.12;
    P.range = touchMode && bunker.shotBlock(eye, fwd) ? 0 : measureRange(eye, fwd);
  }
  const activeCam = kc.active ? kc.cam : camera;
  const view = kc.active ? `replay-${kc.phase}` : scoped ? 'scope' : 'hip';
  const refresh = !mobileQuality || shadowMode !== view || G.time >= shadowAt;
  renderer.shadowMap.needsUpdate = false;
  if (refresh) {
    let shadowMoved;
    if (kc.active) {
      shadowFocus.copy(kc.phase === 'flight' ? kc.bullet.pos : kc.center);
      shadowMoved = world.focusShadow(shadowFocus.set(Math.round(shadowFocus.x), 0, Math.round(shadowFocus.z)), 30);
    } else if (scoped && P.range > 0) {
      const half = clamp(P.range * Math.tan(THREE.MathUtils.degToRad(P.fov) / 2) * 1.8, 14, 70);
      shadowFocus.copy(eye).addScaledVector(fwd, P.range);
      shadowMoved = world.focusShadow(shadowFocus.set(Math.round(shadowFocus.x / 2) * 2, 0, Math.round(shadowFocus.z / 2) * 2), Math.round(half / 4) * 4);
    } else {
      shadowMoved = world.focusShadow(shadowFocus.set(0, 0, -110), 150);
    }
    renderer.shadowMap.needsUpdate = mobileQuality || shadowMoved || scoped || kc.active || (G.frameN = (G.frameN || 0) + 1) % 2 === 0;
    shadowMode = view;
    shadowAt = G.time + (view === 'hip' ? 0.10 : 0.055);
  }
  const su = snowfall.uniforms;
  su.uTime.value = G.time;
  if (scoped && !kc.active) {
    su.uCenter.value.copy(eye).addScaledVector(fwd, clamp(P.range || 80, 20, 140) * 0.6);
    su.uBox.value.set(46, 26, 46); su.uNear.value = 8; su.uSize.value = 1.4;
  } else {
    su.uCenter.value.copy(activeCam.position);
    su.uBox.value.set(18, 10, 18); su.uNear.value = 0.3; su.uSize.value = 1;
  }

  world.update(G.time, activeCam);
  pack.prepareRender(activeCam);
  if ((G.threatT = (G.threatT || 0) - rdt) <= 0) {
    G.threatT = 0.25;
    let near = Infinity;
    for (const w of pack.alive) if (w.state !== 'emerge') near = Math.min(near, w.position.distanceTo(eye));
    audio.setThreat(G.mode === 'playing' ? clamp(1.15 - near / 140, 0, 1) : 0);
  }

  // HUD
  const overlay = scoped && rifle.state.ads > 0.86 && !kc.active;
  hud.setScope(overlay, {
    fovV: THREE.MathUtils.degToRad(P.fov), zoom: ZOOMS[P.zoomI],
    parallaxX: (swayX - P.punch * 0.2) * -2500, parallaxY: (swayY + P.punch) * 2500,
  });
  if (overlay) { hud.setRange(P.range); hud.setBreath(P.breath, P.holding); }
  if (G.mode === 'playing') {
    hud.setAmmo(P.mag, P.chambered, rifle.busy, weapon.mag);
    hud.setHealth(P.health);
    let w = 0, s = 0;
    for (const a of pack.agents) if (a.alive) a.kind === 'soldier' ? s++ : w++;
    hud.setWave(G.wave, (G.spawnW || 0) + w, (G.spawnS || 0) + s);
    hud.setScore(P.score, P.kills);
  }

  // render
  scenePass.camera = activeCam;
  riflePass.enabled = !overlay && !kc.active && G.mode !== 'title';
  renderer.info.reset();
  composer.render(rdt);
}

// Adaptive resolution: drop render scale when the frame rate sags, recover when there is headroom.
const perf = { acc: 0, n: 0, cool: 3 };
function adaptResolution(rawDt) {
  if (document.hidden || G.paused || rawDt > 0.25 || params.has("fixedres")) return;
  perf.acc += rawDt; perf.n++;
  if (perf.acc < 1.5) return;
  const fps = perf.n / perf.acc;
  perf.acc = 0; perf.n = 0;
  if ((perf.cool -= 1) > 0) return;
  const pr = renderer.getPixelRatio();
  let next = pr;
  if (fps < (mobileQuality ? 43 : 54)) next = Math.max(0.55, pr - 0.12);
  else if (fps > (mobileQuality ? 55 : 58) && pr < PR_MAX) next = Math.min(PR_MAX, pr + 0.08);
  if (next !== pr) { renderer.setPixelRatio(next); resize(); perf.cool = 2; }
}

function frame() {
  const rawDt = clock.getDelta();
  adaptResolution(rawDt);
  tick(rawDt);
  requestAnimationFrame(frame);
}

if (loadingEl) loadingEl.classList.add('done');
if (params.has('capture') && loadingEl) loadingEl.remove();

// ---------------------------------------------------------------- test hooks
window.__game = {
  P, G, PK, profile, get weapon() { return weapon; }, pack, camera, renderer, kc, world, ballistics, rifle, scene, audio,
  start() { startGame(); },
  aim(yaw, pitch) { P.yaw = clamp(yaw, -YAW_LIMIT, YAW_LIMIT); P.pitch = clamp(pitch, PITCH_MIN, PITCH_MAX); },
  scope(on, zoomI = P.zoomI) { P.scoped = on; P.zoomI = zoomI; syncTouch(); },
  fire() { fire(); },
  reload() { reload(); },
  holdBreath(on) { P.shift = on; },
  advance(seconds, dt = 1 / 60) { for (let t = 0; t < seconds; t += dt) tick(dt); },
  frame() { tick(1 / 60); },
  /** Aims at an agent's zone with lead and drop solved by iterating the ballistic predictor. */
  aimAt(i, zoneIndex = 4) {
    const ag = pack.agents[i];
    let target = ag.zones[zoneIndex].world.clone();
    let yaw = 0, pitch = 0;
    for (let it = 0; it < 6; it++) {
      const d = new V3().subVectors(target, eye);
      yaw = Math.atan2(-d.x, -d.z); pitch = Math.atan2(d.y, Math.hypot(d.x, d.z));
      const dir = new V3(0, 0, -1).applyEuler(new THREE.Euler(pitch, yaw, 0, 'YXZ'));
      // flight time and drop to the target's range
      const p = eye.clone(), v = ballistics.launchVelocity(dir), dist = d.length();
      let tt = 0;
      while (p.distanceTo(eye) < dist && tt < 2) { const s = v.length(); v.x -= 0.00078 * s * v.x / 480; v.y -= (0.00078 * s * v.y + 9.81) / 480; v.z -= 0.00078 * s * v.z / 480; p.addScaledVector(v, 1 / 480); tt += 1 / 480; }
      const aimPt = eye.clone().addScaledVector(dir, dist);
      target = ag.zones[zoneIndex].world.clone().addScaledVector(ag.vel, tt).add(aimPt.sub(p));
    }
    const d = new V3().subVectors(target, eye);
    this.aim(Math.atan2(-d.x, -d.z), Math.atan2(d.y, Math.hypot(d.x, d.z)));
  },
  wolves() { return pack.agents.map((a, i) => ({ i, kind: a.kind, active: a.active, state: a.state, dist: +a.position.distanceTo(eye).toFixed(1), hp: a.hp, speed: +a.anim.speed.toFixed(2) })); },
  /** Places an agent at a given range/bearing for testing. */
  place(i, dist, bearing = 0, state = 'approach') {
    const ag = pack.agents[i];
    ag.spawn(new V3(Math.sin(bearing) * dist, 0, -Math.cos(bearing) * dist), bunker.attackPoint(0), { seed: 0.3 });
    ag.setState(state);
    return ag;
  },
  stats() { const r = renderer.info.render; return { calls: r.calls, triangles: r.triangles, score: P.score, health: P.health, wave: G.wave, mobileQuality, pixelRatio: renderer.getPixelRatio() }; },
};
window.__ready = true;
if (!MANUAL) frame();
else tick(1 / 60);
