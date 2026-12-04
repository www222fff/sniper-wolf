import * as THREE from 'three';
import { BONE_POS } from './anatomy.js';

const V3 = THREE.Vector3;
const TAU = Math.PI * 2;
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const ss = (e0, e1, x) => { const t = clamp((x - e0) / (e1 - e0), 0, 1); return t * t * (3 - 2 * t); };
const damp = (a, b, lambda, dt) => a + (b - a) * (1 - Math.exp(-lambda * dt));
const frac = (x) => x - Math.floor(x);
const PAW_HEIGHT = 0.045; // paw joint above the sole

const LEGS = [
  { id: 'LF', front: true, chain: ['humerusL', 'radiusL', 'metacarpL'], paw: 'pawL', scapula: 'scapulaL' },
  { id: 'RF', front: true, chain: ['humerusR', 'radiusR', 'metacarpR'], paw: 'pawR', scapula: 'scapulaR' },
  { id: 'LH', front: false, chain: ['femurL', 'tibiaL', 'metatarsL'], paw: 'pawHL' },
  { id: 'RH', front: false, chain: ['femurR', 'tibiaR', 'metatarsR'], paw: 'pawHR' },
];

// Phase offsets per leg [LF, RF, LH, RH]; touchdown happens at leg phase 0.
const GAITS = {
  walk: { offs: [0.25, 0.75, 0.0, 0.5], duty: 0.6, lift: 0.05, stride: (v) => 0.5 + 0.28 * v },
  trot: { offs: [0.0, 0.5, 0.5, 0.0], duty: 0.4, lift: 0.08, stride: (v) => 0.55 + 0.26 * v },
  gallop: { offs: [0.57, 0.45, 0.0, 0.12], duty: 0.24, lift: 0.12, stride: (v) => 0.85 + 0.2 * v },
};

const _a = new V3(), _b = new V3(), _c = new V3(), _t = new V3();
const _ca = new V3(), _ba = new V3(), _ab = new V3(), _cb = new V3(), _ta = new V3();
const _ax0 = new V3(), _ax1 = new V3(), _tmp = new V3(), _carpus = new V3(), _axisX = new V3(1, 0, 0);
const _qa = new THREE.Quaternion(), _qb = new THREE.Quaternion(), _q0 = new THREE.Quaternion();
const _q1 = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _qp = new THREE.Quaternion();
const _e = new THREE.Euler();

/** Analytic two-bone IK (after D. Holden): moves c's origin to t, keeping the current bend plane. */
function twoBoneIK(a, b, c, t) {
  a.getWorldPosition(_a); b.getWorldPosition(_b); c.getWorldPosition(_c);
  a.getWorldQuaternion(_qa); b.getWorldQuaternion(_qb);
  const eps = 1e-4;
  const lab = _b.distanceTo(_a), lcb = _b.distanceTo(_c);
  const lat = clamp(t.distanceTo(_a), eps, lab + lcb - eps);
  _ca.subVectors(_c, _a).normalize(); _ba.subVectors(_b, _a).normalize();
  _ab.subVectors(_a, _b).normalize(); _cb.subVectors(_c, _b).normalize();
  _ta.subVectors(t, _a).normalize();
  const acab0 = Math.acos(clamp(_ca.dot(_ba), -1, 1));
  const babc0 = Math.acos(clamp(_ab.dot(_cb), -1, 1));
  const acat0 = Math.acos(clamp(_ca.dot(_ta), -1, 1));
  const acab1 = Math.acos(clamp((lcb * lcb - lab * lab - lat * lat) / (-2 * lab * lat), -1, 1));
  const babc1 = Math.acos(clamp((lat * lat - lab * lab - lcb * lcb) / (-2 * lab * lcb), -1, 1));
  _ax0.crossVectors(_ca, _ba);
  if (_ax0.lengthSq() < 1e-10) return;
  _ax0.normalize();
  _ax1.crossVectors(_ca, _ta);
  const hasAx1 = _ax1.lengthSq() > 1e-10;
  if (hasAx1) _ax1.normalize();
  const ia = _qp.copy(_qa).invert();
  _q0.setFromAxisAngle(_tmp.copy(_ax0).applyQuaternion(ia), acab1 - acab0);
  if (hasAx1) _q2.setFromAxisAngle(_tmp.copy(_ax1).applyQuaternion(ia), acat0); else _q2.identity();
  const ib = _qp.copy(_qb).invert();
  _q1.setFromAxisAngle(_tmp.copy(_ax0).applyQuaternion(ib), babc1 - babc0);
  a.quaternion.multiply(_q0).multiply(_q2);
  b.quaternion.multiply(_q1);
}

/** Rotates `bone` so that `child`'s origin points at `target`. */
function aimBone(bone, child, target) {
  bone.getWorldPosition(_a); child.getWorldPosition(_b);
  _ca.subVectors(_b, _a).normalize();
  _ta.subVectors(target, _a).normalize();
  _q0.setFromUnitVectors(_ca, _ta);
  bone.getWorldQuaternion(_qa);
  _qa.premultiply(_q0);
  bone.parent.getWorldQuaternion(_qp).invert();
  bone.quaternion.copy(_qp.multiply(_qa));
}

function setWorldQuaternion(bone, q) {
  bone.parent.getWorldQuaternion(_qp).invert();
  bone.quaternion.copy(_qp.multiply(q));
}

export class WolfAnimator {
  /**
   * @param wolf result of createWolf()
   * @param opts.ground (x, z) => terrain height in world space
   */
  constructor(wolf, { ground = () => 0 } = {}) {
    this.wolf = wolf;
    this.b = wolf.bones;
    this.obj = wolf.object;
    this.ground = ground;
    this.bindLocal = new Map();
    for (const bone of Object.values(this.b)) this.bindLocal.set(bone, bone.position.clone());

    this.targetSpeed = 0;
    this.speed = 0;
    this.turnRate = 0;
    this.yaw = this.obj.rotation.y;
    this.phase = 0;
    this.time = 0;
    this.lookTarget = null;
    this.look = { yaw: 0, pitch: 0 };
    this.weights = { howl: 0, snarl: 0, death: 0, rear: 0, swipe: 0 };
    /** World-space front-paw targets [L, R] while rearing up against something; null = stand. */
    this.rearPaws = null;
    this._rearPaws = [new V3(), new V3()];
    this.action = null;
    this.actionT = 0;
    this.deathSide = 1;
    this.pant = 0;
    this.reachDrop = 0;
    this.onFootPlant = null;
    this.onAction = null;

    this.legs = LEGS.map((L, i) => ({
      ...L,
      bindPaw: new V3(...BONE_POS[L.paw]),
      pastern: new V3(...BONE_POS[L.chain[2]]).sub(new V3(...BONE_POS[L.paw])),
      upperLen: new V3(...BONE_POS[L.chain[1]]).distanceTo(new V3(...BONE_POS[L.chain[0]])) +
        new V3(...BONE_POS[L.chain[2]]).distanceTo(new V3(...BONE_POS[L.chain[1]])),
      off: GAITS.walk.offs[i],
      stance: true,
      swing: 0,
      plant: new V3(),
      lift: new V3(),
      foot: new V3(),
      prevLp: 0,
      liftPhase: 0,
    }));
    this.tail = [0, 1, 2, 3].map(() => ({ x: 0, y: 0, vx: 0, vy: 0 }));
    this.ears = ['earL', 'earR'].map((name, i) => ({ name, side: i === 0 ? 1 : -1, t: 1 + Math.random() * 3, x: 0, y: 0 }));
    this.placeFeet();
  }

  /** Plants all four paws at their neutral spots (call after teleporting the wolf). */
  placeFeet() {
    this.obj.updateMatrixWorld(true);
    for (const leg of this.legs) {
      this.neutral(leg, leg.plant, 0);
      leg.foot.copy(leg.plant);
      leg.lift.copy(leg.plant);
      leg.stance = true;
    }
  }

  neutral(leg, out, narrow) {
    out.set(leg.bindPaw.x * (1 - narrow), leg.bindPaw.y, leg.bindPaw.z);
    this.obj.localToWorld(out);
    out.y = this.ground(out.x, out.z) + PAW_HEIGHT;
    return out;
  }

  play(name) {
    if (this.action === 'dead') return;
    this.action = name;
    this.actionT = 0;
    if (this.onAction) this.onAction(name);
  }

  die(side = Math.random() < 0.5 ? 1 : -1) {
    this.action = 'dead';
    this.actionT = 0;
    this.deathSide = side;
    this.deathSeed = Math.random();
    this.landed = false;
    this.targetSpeed = 0;
    if (this.onAction) this.onAction('dead');
  }

  revive() {
    this.action = null;
    this.actionT = 0;
    this.speed = this.targetSpeed = this.turnRate = 0;
    this.yaw = this.obj.rotation.y;
    this.phase = this.time = this.pant = this.reachDrop = 0;
    this.rearPaws = this.lookTarget = null;
    this.look.yaw = this.look.pitch = 0;
    for (const k in this.weights) this.weights[k] = 0;
    for (const s of this.tail) s.x = s.y = s.vx = s.vy = 0;
    for (const ear of this.ears) { ear.x = ear.y = 0; ear.t = 1 + Math.random() * 3; }
    for (const [bone, p] of this.bindLocal) { bone.position.copy(p); bone.quaternion.identity(); }
    this.legs.forEach((leg, i) => {
      leg.off = leg.prevLp = GAITS.walk.offs[i];
      leg.swing = leg.liftPhase = 0;
    });
    this.wolf.state.eyeshine = 1;
    this.wolf.state.tongueOut = 0;
    this.placeFeet();
  }

  /**
   * Shot down: a flinch, the forelegs give way and the chest drops, the body rolls over onto its
   * side and slumps loose-limbed, with a few dying kicks and fading breaths.
   */
  deathPose() {
    const b = this.b, t = this.actionT, s = this.deathSide, q = this.deathSeed;
    const hit = t < 0.22 ? Math.sin(Math.PI * t / 0.22) : 0;
    const front = ss(0.03, 0.4, t);
    const u = clamp((t - 0.26) / 0.48, 0, 1);
    // falls like a dropped weight, then rocks back a little after hitting the snow
    const fall = u * u - (t > 0.74 ? 0.07 * Math.sin(Math.PI * clamp((t - 0.74) / 0.3, 0, 1)) : 0);
    const settle = ss(0.7, 1.8, t);
    const kt = t - 1.05 - q * 0.5;
    const kick = kt > 0 ? Math.exp(-kt * 1.1) * Math.pow(Math.max(0, Math.sin(kt * TAU * (1.3 + q * 0.6))), 3) : 0;
    const breath = t > 1.1 ? Math.sin((t - 1.1) * TAU * 0.5) * Math.exp(-(t - 1.1) * 0.35) : 0;

    b.pelvis.position.y = THREE.MathUtils.lerp(0.71 - 0.08 * front, 0.15, fall);
    b.pelvis.rotation.set(-0.3 * front * (1 - fall) - 0.04 * fall, 0, s * (1.62 * fall + 0.1 * hit), 'YXZ');
    // spine curls a little toward the belly; the flank rises and falls with the last breaths
    b.spine1.rotation.set(-0.06 * settle + 0.015 * breath, 0, -s * 0.06 * hit);
    b.spine2.rotation.set(-0.07 * settle, 0, 0);
    b.chest.rotation.set(-0.06 * settle + 0.2 * front * (1 - fall) - 0.01 * breath, 0, 0);
    // neck slackens and the head comes to rest on the snow
    b.neck1.rotation.set(0.25 * hit - 0.2 * front * (1 - fall) + 0.14 * settle, s * 0.3 * settle, 0, 'YXZ');
    b.neck2.rotation.set(0.15 * hit + 0.06 * settle, s * 0.15 * settle, 0, 'YXZ');
    b.head.rotation.set(-0.1 * settle - 0.15 * hit, s * 0.1 * settle, s * 0.12 * settle, 'YXZ');
    this.wolf.state.eyeshine = 1 - 0.85 * ss(0.2, 1.2, t);

    // legs: give way under the chest, then lie loose, the top pair draped forward/back over the bottom pair
    const top = (leg) => (leg.id[0] === 'L') === (s > 0);
    for (const leg of this.legs) {
      const up = top(leg);
      const [A, B, C] = leg.chain.map((n) => b[n]);
      const k = up ? kick : kick * 0.4;
      if (leg.front) {
        const buckle = front * (1 - settle);
        A.rotation.set(-0.3 * buckle + (up ? 0.2 : 0.55) * settle + 0.2 * k, 0, (up ? -0.42 : 0.04) * s * fall);
        B.rotation.set(0.6 * buckle + (up ? 0.5 : -0.1) * settle - 0.25 * k, 0, 0);
        C.rotation.set(-0.9 * buckle - (up ? 0.75 : 0.3) * settle, 0, 0);
      } else {
        const buckle = front * 0.5 * (1 - settle);
        A.rotation.set(0.25 * buckle - (up ? 0.25 : 0.55) * settle + 0.5 * k, 0, (up ? -0.4 : 0.04) * s * fall);
        B.rotation.set(-0.35 * buckle + (up ? 0.3 : 0.08) * settle - 0.55 * k, 0, 0);
        C.rotation.set(0.3 * buckle - (up ? 0.4 : 0.2) * settle + 0.35 * k, 0, 0);
      }
    }
    for (let i = 0; i < 4; i++) b['tail' + (i + 1)].rotation.set(0.12 * (1 - settle) + 0.05, -s * [0.3, 0.22, 0.15, 0.1][i] * settle + 0.04 * kick, 0, 'YXZ');

    // rest the head on the ground: bend the neck sideways until the skull is a head-width above the snow
    if (settle > 0) {
      for (let i = 0; i < 2; i++) {
        this.obj.updateMatrixWorld(true);
        const h = b.head.getWorldPosition(_tmp);
        const err = h.y - (this.ground(h.x, h.z) + 0.1);
        b.neck1.rotation.y += s * clamp(err / 0.4, -0.5, 0.5) * settle;
      }
    }
    if (!this.landed && t > 0.74) {
      this.landed = true;
      if (this.onBodyFall) this.onBodyFall(b.chest.getWorldPosition(new V3()));
    }
  }

  update(dt) {
    dt = Math.min(dt, 1 / 20);
    if (!(dt > 0)) return;
    if (this.action === 'dead' && this.actionT > 6) return; // the carcass has settled: keep the last pose
    this.time += dt;
    const b = this.b, obj = this.obj, w = this.weights;
    const dead = this.action === 'dead';

    // Actions
    this.actionT += dt;
    if (this.action === 'howl' && this.actionT > 4.4) this.action = null;
    if (this.action === 'snarl' && this.actionT > 3.0) this.action = null;
    if (this.action === 'swipe' && this.actionT > 0.55) this.action = null;
    const busy = this.action === 'howl' || this.action === 'snarl';
    w.howl = damp(w.howl, this.action === 'howl' && this.actionT < 3.9 ? 1 : 0, 3.5, dt);
    w.snarl = damp(w.snarl, this.action === 'snarl' ? 1 : 0, 6, dt);
    w.death = dead ? Math.min(1, this.actionT / 0.9) : 0;
    const rearing = !!this.rearPaws && !dead;
    if (rearing) for (let i = 0; i < 2; i++) this._rearPaws[i].copy(this.rearPaws[i]);
    w.rear = damp(w.rear, rearing ? 1 : 0, rearing ? 3.2 : dead ? 7 : 2.6, dt);
    w.swipe = this.action === 'swipe' ? Math.sin(Math.PI * clamp(this.actionT / 0.55, 0, 1)) : 0;

    // Locomotion
    const tgt = dead || busy ? 0 : this.targetSpeed;
    const prevSpeed = this.speed;
    // a shot wolf keeps its momentum and skids to a stop on the snow
    this.speed = dead ? Math.max(0, this.speed - (this.actionT < 0.5 ? 2.5 : 8) * dt) : damp(this.speed, tgt, tgt > this.speed ? 1.6 : 2.4, dt);
    const v = this.speed;
    const accel = clamp((v - prevSpeed) / dt, -20, 20);
    const turn = v > 0.05 && !dead ? this.turnRate : 0;
    this.yaw += turn * dt;
    obj.rotation.y = this.yaw;
    obj.updateMatrixWorld();
    const fwd = new V3(0, 0, -1).applyQuaternion(obj.quaternion);
    obj.position.addScaledVector(fwd, v * dt);
    obj.position.y = this.ground(obj.position.x, obj.position.z);
    obj.updateMatrixWorld(true);
    this.pant = clamp(this.pant + (v > 4 ? 0.12 : -0.05) * dt, 0, 1);

    // Gait blend
    let wW = 1 - ss(1.4, 2.2, v), wG = ss(5.5, 7.0, v);
    let wT = Math.max(0, 1 - wW - wG);
    const moving = v > 0.08 && !dead;
    const neutralTmp = new V3();
    const narrow = (wT * 0.45 + wG * 0.3) * ss(0.5, 2.5, v);
    const needSettle = !dead && this.legs.some((l) => !l.stance || l.plant.distanceTo(this.neutral(l, neutralTmp, narrow)) > 0.05);
    let freq = 0;
    if (moving) {
      const stride = wW * GAITS.walk.stride(v) + wT * GAITS.trot.stride(v) + wG * GAITS.gallop.stride(v);
      // short quick steps while accelerating from a standstill
      freq = Math.max(v / stride, 1.15);
    } else if (needSettle) {
      wW = 1; wT = 0; wG = 0;
      freq = 1.1;
    }
    const duty = wW * GAITS.walk.duty + wT * GAITS.trot.duty + wG * GAITS.gallop.duty;
    const lift = (wW * GAITS.walk.lift + wT * GAITS.trot.lift + wG * GAITS.gallop.lift) * (moving ? 1 : 0.6);
    this.phase += freq * dt;
    const landing = new V3();

    this.legs.forEach((leg, i) => {
      // circular blend of phase offsets
      let cx = 0, cy = 0;
      for (const [g, wt] of [[GAITS.walk, wW], [GAITS.trot, wT], [GAITS.gallop, wG]]) {
        cx += Math.cos(g.offs[i] * TAU) * wt; cy += Math.sin(g.offs[i] * TAU) * wt;
      }
      const target = frac(Math.atan2(cy, cx) / TAU);
      let d = target - leg.off;
      d -= Math.round(d);
      leg.off = frac(leg.off + d * (1 - Math.exp(-4 * dt)));
      if (dead) return;

      const lp = frac(this.phase + leg.off);
      const wrapped = lp < leg.prevLp - 0.5;
      leg.prevLp = lp;
      if (leg.front && w.rear > 0.02) {
        // paws leave the ground for the rear targets and come back down onto their neutral spots
        this.neutral(leg, leg.plant, 0);
        leg.stance = true;
        leg.swing = 0;
        const r = ss(0, 1, w.rear);
        const t = _tmp.copy(this._rearPaws[leg.id === 'LF' ? 0 : 1]);
        if (leg.id === 'RF' && w.swipe > 0) t.addScaledVector(fwd, -0.12 * w.swipe).y += 0.22 * w.swipe;
        // arc up and over instead of sliding straight up the obstacle
        leg.foot.lerpVectors(leg.plant, t, r).addScaledVector(fwd, -0.25 * Math.sin(Math.PI * r));
        return;
      }
      if (leg.stance) {
        // lift on schedule, or early when the planted paw falls out of reach behind the body
        const behind = obj.worldToLocal(_tmp.copy(leg.plant)).z - leg.bindPaw.z;
        const overReach = moving && behind > (leg.front ? 0.27 : 0.24);
        if (freq > 0 && (lp >= duty || overReach)) {
          leg.stance = false;
          leg.liftPhase = lp;
          obj.worldToLocal(leg.lift.copy(leg.foot));
        }
      } else if (wrapped || freq === 0) {
        leg.stance = true;
        // Evaluate the touchdown in this frame, including the last movement of the root.
        const ahead = Math.min(v * duty / Math.max(freq, 1e-3) * 0.5, leg.front ? 0.24 : 0.2);
        this.neutral(leg, leg.plant, narrow).addScaledVector(fwd, moving ? ahead : 0);
        leg.plant.y = this.ground(leg.plant.x, leg.plant.z) + PAW_HEIGHT;
        if (this.onFootPlant) this.onFootPlant(leg, leg.plant, this.yaw, v);
      }
      if (leg.stance) {
        leg.foot.copy(leg.plant);
        leg.swing = 0;
      } else {
        const s = clamp((lp - leg.liftPhase) / Math.max(1e-3, 1 - leg.liftPhase), 0, 1);
        leg.swing = s;
        const f = Math.max(freq, 1e-3);
        const stanceT = duty / f;
        const ahead = Math.min(v * stanceT * 0.5, leg.front ? 0.24 : 0.2);
        const land = obj.worldToLocal(this.neutral(leg, landing, narrow).addScaledVector(fwd, ahead));
        const e = s * s * (3 - 2 * s);
        // swing is planned in body space so the paw keeps pace with the body at any speed
        obj.localToWorld(leg.foot.lerpVectors(leg.lift, land, e));
        leg.foot.y = this.ground(leg.foot.x, leg.foot.z) + PAW_HEIGHT +
          lift * Math.pow(Math.sin(Math.PI * s), 0.8) * (leg.front ? 1 : 0.85);
      }
    });

    // Body pose
    for (const [bone, p] of this.bindLocal) { bone.position.copy(p); bone.quaternion.identity(); }
    const ph = this.phase * TAU;
    const vAmp = ss(0.1, 1.2, v);
    const idle = 1 - ss(0.05, 0.5, v);
    const breathe = Math.sin(this.time * TAU * (0.28 + this.pant * 1.4));

    let bob = (-wW * 0.006 * Math.cos(2 * ph) - wT * 0.012 * Math.cos(2 * (ph - 0.225 * TAU)) + wG * 0.032 * Math.sin(ph + 0.6)) * vAmp;
    bob += idle * 0.0025 * breathe;
    bob -= w.snarl * 0.06 + w.howl * 0.025;
    bob -= (wW * 0.012 + wT * 0.03 + wG * 0.06) * vAmp; // lower the body when moving so legs can reach
    b.pelvis.position.y += bob * (1 - w.death);
    const rear = ss(0, 1, w.rear);
    b.pelvis.position.y -= rear * 0.12;

    const pelvisPitch = wG * 0.09 * Math.sin(ph + 1.0) * vAmp + w.howl * 0.06 - w.snarl * 0.03;
    const spineFlex = wG * 0.11 * Math.sin(ph + 2.4) * vAmp;
    const roll = wW * 0.03 * Math.sin(ph) * vAmp;
    const bend = clamp(turn * 0.1, -0.12, 0.12);
    b.pelvis.rotation.set(pelvisPitch + rear * 0.95, wW * 0.03 * Math.sin(ph) * vAmp, roll, 'YXZ');
    b.spine1.rotation.set(spineFlex - pelvisPitch * 0.4, bend, -roll * 0.5);
    b.spine2.rotation.set(spineFlex * 0.8 + idle * 0.004 * breathe, bend, -roll * 0.4);
    b.chest.rotation.set(-spineFlex * 0.6 - w.snarl * 0.05 - rear * 0.12 + w.swipe * 0.08, bend * 0.6, -roll * 0.3);

    // Head and neck
    let lookYaw = 0, lookPitch = 0;
    if (this.lookTarget && !dead) {
      const local = obj.worldToLocal(_tmp.copy(this.lookTarget)).sub(_t.set(...BONE_POS.head));
      lookYaw = clamp(Math.atan2(-local.x, -local.z), -1.1, 1.1);
      lookPitch = clamp(Math.atan2(local.y, Math.hypot(local.x, local.z)), -0.5, 0.55);
      const lw = (1 - ss(0.5, 3, v) * 0.7) * (1 - w.howl) * (1 - w.snarl * 0.5);
      lookYaw *= lw; lookPitch *= lw;
    }
    this.look.yaw = damp(this.look.yaw, lookYaw, 4, dt);
    this.look.pitch = damp(this.look.pitch, lookPitch, 4, dt);
    const ly = this.look.yaw, lpi = this.look.pitch;
    const headDrop = -(wT * 0.12 + wG * 0.22) * vAmp;
    const stabilise = -(pelvisPitch + spineFlex * 0.4);
    const howlLift = w.howl * (0.08 + 0.02 * Math.sin(this.time * 1.3));
    b.neck1.rotation.set(headDrop * 0.6 + lpi * 0.3 + w.howl * 0.55 - w.snarl * 0.28 + howlLift - rear * 0.38, ly * 0.35, 0, 'YXZ');
    b.neck2.rotation.set(headDrop * 0.4 + lpi * 0.3 + w.howl * 0.45 + w.snarl * 0.06 - rear * 0.2, ly * 0.35, 0, 'YXZ');
    b.head.rotation.set(stabilise + lpi * 0.4 + w.howl * 0.32 - w.snarl * 0.12 + wW * 0.03 * Math.sin(2 * ph) * vAmp - headDrop * 0.3 - rear * 0.2 - w.swipe * 0.1, ly * 0.3, 0, 'YXZ');

    // Jaw: howl "ooo" shape, snarl tremble, panting
    const howlJaw = w.howl * (0.28 + 0.06 * Math.sin(this.actionT * 5.5)) * ss(0.2, 0.7, this.actionT);
    const snarlJaw = Math.max(w.snarl, rear * 0.8) * (0.15 + 0.02 * Math.sin(this.time * 47)) + w.swipe * 0.1;
    const pantJaw = this.pant * (1 - w.howl) * (0.17 + 0.05 * Math.sin(this.time * TAU * 3.2));
    b.jaw.rotation.x = -(howlJaw + snarlJaw + pantJaw + w.death * 0.12);
    this.wolf.state.tongueOut = Math.max(this.pant * 0.65 * (1 - w.howl), w.death * 0.45);

    // Ears: alert idle twitches, folded back when running or snarling
    for (const ear of this.ears) {
      ear.t -= dt;
      if (ear.t <= 0 && !dead) {
        ear.t = 1.5 + Math.random() * 4;
        ear.y = (Math.random() - 0.3) * 0.6;
        ear.x = Math.random() * 0.25;
      }
      ear.x = damp(ear.x, 0, 2.5, dt);
      ear.y = damp(ear.y, 0, 2.0, dt);
      const back = wT * 0.15 * vAmp + wG * 0.5 * vAmp + Math.max(w.snarl, rear) * 0.75 - w.howl * 0.25 + w.death * 0.5;
      b[ear.name].rotation.set(ear.x + back, ear.y * ear.side + back * 0.3 * ear.side, -back * 0.2 * ear.side, 'YXZ');
    }

    // Tail: damped springs per segment, driven by gait and turning inertia
    const tailLift = -(wT * 0.35 + wG * 0.75) * vAmp + w.snarl * 0.3 + w.howl * 0.1 + idle * 0.02;
    const sway = (wW * 0.14 * Math.sin(ph) + wT * 0.08 * Math.sin(2 * ph)) * vAmp + idle * 0.03 * Math.sin(this.time * 0.9);
    this.tail.forEach((s, i) => {
      const share = [0.6, 0.25, 0.1, 0.05][i];
      const lag = i === 0 ? 0 : this.tail[i - 1].vy * 0.04;
      const tx = (tailLift * share + clamp(accel * 0.015, -0.2, 0.2) * share) * (1 - w.death);
      const ty = (sway * (0.4 + i * 0.25) - turn * 0.25 * (i + 1) * 0.3 - lag) * (1 - w.death);
      const k = 90 - i * 15, c = 10 - i;
      s.vx += (k * (tx - s.x) - c * s.vx) * dt; s.x += s.vx * dt;
      s.vy += (k * (ty - s.y) - c * s.vy) * dt; s.y += s.vy * dt;
      b['tail' + (i + 1)].rotation.set(s.x + w.death * 0.15, s.y, 0, 'YXZ');
    });

    if (dead) { this.deathPose(); return; }

    obj.updateMatrixWorld(true);

    // Shoulder blades follow the fore-paws
    for (const leg of this.legs) {
      if (!leg.front) continue;
      const local = obj.worldToLocal(_tmp.copy(leg.foot));
      b[leg.scapula].rotation.x = clamp(-(local.z - leg.bindPaw.z) * 1.3, -0.45, 0.45);
    }
    obj.updateMatrixWorld(true);

    // Sink the body when a paw would otherwise be out of reach (fast attack, slow release)
    let excess = 0;
    for (const leg of this.legs) {
      b[leg.chain[0]].getWorldPosition(_a);
      excess = Math.max(excess, _a.distanceTo(leg.foot) - (leg.upperLen + leg.pastern.length()) * 0.975);
    }
    const drop = clamp(excess * 1.25, 0, 0.08);
    this.reachDrop = drop > this.reachDrop ? drop : damp(this.reachDrop, drop, 3, dt);
    if (this.reachDrop > 1e-4) {
      b.pelvis.position.y -= this.reachDrop;
      obj.updateMatrixWorld(true);
    }

    // Leg IK
    for (const leg of this.legs) {
      const [A, B, C] = leg.chain.map((n) => b[n]);
      const paw = b[leg.paw];
      const flex = Math.sin(Math.PI * leg.swing);
      const flexAngle = leg.front ? -1.25 * flex * (0.6 + 0.4 * ss(0, 4, v)) : 0.55 * flex;
      _carpus.copy(leg.pastern).applyAxisAngle(_axisX, flexAngle).applyQuaternion(obj.quaternion);
      A.getWorldPosition(_a);
      const reach = leg.upperLen * 0.995;
      if (_t.copy(leg.foot).add(_carpus).distanceTo(_a) > reach) {
        // swing the pastern toward the hip/shoulder until the carpus is reachable
        const lp = _carpus.length();
        _ta.subVectors(_a, leg.foot).normalize().multiplyScalar(lp);
        _ca.copy(_carpus);
        let lo = 0, hi = 1;
        for (let it = 0; it < 10; it++) {
          const mid = (lo + hi) / 2;
          _t.copy(_ca).lerp(_ta, mid).setLength(lp).add(leg.foot);
          if (_t.distanceTo(_a) > reach) lo = mid; else hi = mid;
        }
        _carpus.copy(_ca).lerp(_ta, hi).setLength(lp);
      }
      _carpus.add(leg.foot);
      twoBoneIK(A, B, C, _carpus);
      aimBone(C, paw, leg.foot);
      _e.set((leg.front ? -0.8 : -0.5) * flex, 0, 0);
      _q0.setFromEuler(_e).premultiply(obj.quaternion);
      setWorldQuaternion(paw, _q0);
    }
  }
}
