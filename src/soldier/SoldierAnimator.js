// Procedural infantryman animation: FK gait (walk/jog/sprint), stances (port, standing aim, kneeling
// aim, bayonet guard), recoil, bayonet thrust and a two-phase death fall. Both arms are solved with
// two-bone IK onto grip points of the rifle, which hangs off the chest bone while alive.
import * as THREE from 'three';
import { BONE_POS, RIFLE_GRIP } from './SoldierModel.js';

const V3 = THREE.Vector3, Q = THREE.Quaternion;
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const ss = (e0, e1, x) => { const t = clamp((x - e0) / (e1 - e0), 0, 1); return t * t * (3 - 2 * t); };
const damp = (a, b, k, dt) => a + (b - a) * (1 - Math.exp(-k * dt));
const lerp = (a, b, t) => a + (b - a) * t;

const SIDES = ['R', 'L'];
const FORWARD = new V3(0, 0, -1), UP = new V3(0, 1, 0), X = new V3(1, 0, 0);
const BOOT_HEIGHT = 0.077; // ankle bind y minus the bottom of the sole
const SUPPORT_GRIP = new Q().setFromAxisAngle(X, Math.PI / 2); // glove -Y follows stock -Z
/** Rifle poses in chest-local space: grip position + direction of the muzzle (-z of the rifle) + roll. */
const mk = (p, dir, roll = 0) => {
  const d = new V3(...dir).normalize();
  const m = new THREE.Matrix4().lookAt(new V3(), d, new V3(0, 1, 0));
  const q = new Q().setFromRotationMatrix(m).multiply(new Q().setFromAxisAngle(new V3(0, 0, 1), roll));
  return { p: new V3(...p), q };
};
const POSE = {
  port: mk([0.13, -0.24, -0.2], [-0.55, 0.75, -0.38], 0.9),
  aim: mk([0.065, 0.165, -0.275], [0, 0, -1]),
  guard: mk([0.085, -0.15, -0.15], [-0.34, 0.26, -1], 0.3),
};

const _v = new V3(), _w = new V3(), _q = new Q(), _q2 = new Q();

/** Rotates `bone` (world-space delta) so that the direction from it to `childWorld` points along `toDir`. */
function aimBone(bone, childWorld, toDir) {
  const p = bone.getWorldPosition(_v);
  const from = _w.subVectors(childWorld, p).normalize();
  const delta = _q.setFromUnitVectors(from, toDir);
  const world = bone.getWorldQuaternion(_q2);
  world.premultiply(delta);
  const parentQ = bone.parent.getWorldQuaternion(new Q()).invert();
  bone.quaternion.copy(parentQ.multiply(world));
  bone.updateMatrixWorld(true);
}

function solveLimb(top, mid, end, targetWorld, poleWorld) {
  const start = top.getWorldPosition(new V3());
  const elbow = mid.getWorldPosition(new V3());
  const wrist = end.getWorldPosition(new V3());
  const a = bindLength(mid), b = bindLength(end);
  const dir = targetWorld.clone().sub(start);
  const d = clamp(dir.length(), Math.abs(a - b) + 0.001, a + b - 0.001);
  if (dir.lengthSq() < 1e-8) return;
  dir.normalize();
  poleWorld.addScaledVector(dir, -poleWorld.dot(dir)).normalize();
  const c = clamp((a * a + d * d - b * b) / (2 * a * d), -1, 1);
  const bend = dir.clone().multiplyScalar(c).addScaledVector(poleWorld, Math.sqrt(1 - c * c));
  aimBone(top, elbow, bend);
  aimBone(mid, end.getWorldPosition(wrist), dir.multiplyScalar(d).addScaledVector(bend, -a).normalize());
}

// Bone translations are bind offsets; these rigs have unit scale.
const bindLength = (child) => child.position.length();

export class SoldierAnimator {
  constructor(soldier, { ground = () => 0 } = {}) {
    this.s = soldier;
    this.b = soldier.bones;
    this.obj = soldier.object;
    this.mesh = soldier.mesh;
    this.rifle = soldier.rifle;
    this.ground = ground;
    this.planted = { R: new V3(), L: new V3() };
    this.contact = { R: false, L: false };
    this.heading = new V3();
    this.revive();
    this.onFootPlant = null;
    this.onBodyFall = null;
  }

  revive() {
    this.targetSpeed = 0; this.speed = 0; this.turnRate = 0;
    this.yaw = this.obj.rotation.y;
    this.lookTarget = null;
    this.rearPaws = null;
    this.stance = 'port';
    this.action = null; this.actionT = 0;
    this.time = Math.random() * 10;
    this.phase = Math.random() * Math.PI * 2;
    this.w = { aim: 0, kneel: 0, guard: 0, run: 0 };
    this.recoil = 0;
    this._hy = 0;
    this.contact.R = this.contact.L = false;
    this.landed = false;
    this.mesh.rotation.set(0, 0, 0);
    this.mesh.position.set(0, 0, 0);
    this.b.chest.add(this.rifle);
    this.rifle.position.copy(POSE.port.p);
    this.rifle.quaternion.copy(POSE.port.q);
    this.update(1 / 120); // publish the fresh pose before the pooled agent updates its hit zones
  }

  play(name) {
    if (this.action === 'dead') return;
    if (name === 'fire') { this.recoil = 1; return; }
    this.action = name; this.actionT = 0;
  }

  die(side = Math.random() < 0.5 ? 1 : -1) {
    this.action = 'dead'; this.actionT = 0;
    this.deathSide = side;
    this.deathSeed = Math.random();
    this.deathBack = this.deathSeed < 0.55;
    this.landed = false;
    this.obj.updateMatrixWorld(true);
    this.obj.attach(this.rifle);
    this._dropFrom = { p: this.rifle.position.clone(), q: this.rifle.quaternion.clone() };
    const yaw = (this.deathSeed - 0.5) * 1.6 + side * 0.4;
    this._dropTo = {
      p: new V3(0.45 * side, 0.03, -0.35 - this.deathSeed * 0.4),
      q: new Q().setFromEuler(new THREE.Euler(0, yaw, Math.PI / 2 * side, 'YXZ')),
    };
    this.stance = 'port';
  }

  /** World-space muzzle position (for flashes / tracers). */
  muzzle(out = new V3()) { return this.rifle.localToWorld(out.copy(RIFLE_GRIP.muzzle)); }

  update(dt) {
    dt = Math.min(dt, 1 / 20);
    if (!(dt > 0)) return;
    if (this.action === 'dead' && this.actionT > 4) return;
    this.time += dt;
    this.actionT += dt;
    const b = this.b, obj = this.obj, w = this.w;
    const dead = this.action === 'dead';
    if (this.action === 'thrust' && this.actionT > 0.7) this.action = null;
    if (this.action === 'shout' && this.actionT > 1.2) this.action = null;

    // --- locomotion
    const kneeling = this.stance === 'kneel';
    const tgt = dead || kneeling || this.stance === 'aim' ? 0 : this.targetSpeed;
    this.speed = dead ? Math.max(0, this.speed - 9 * dt) : damp(this.speed, tgt, tgt > this.speed ? 2.2 : 4, dt);
    const v = this.speed;
    if (v > 0.05 && !dead) this.yaw += this.turnRate * dt;
    obj.rotation.y = this.yaw;
    this.heading.copy(FORWARD).applyQuaternion(obj.quaternion);
    obj.position.addScaledVector(this.heading, v * dt);
    obj.position.y = this.ground(obj.position.x, obj.position.z);

    w.aim = damp(w.aim, this.stance === 'aim' || kneeling ? 1 : 0, 5, dt);
    w.kneel = damp(w.kneel, kneeling ? 1 : 0, 4.5, dt);
    w.guard = damp(w.guard, this.stance === 'guard' ? 1 : 0, 4, dt);
    w.run = ss(2.0, 4.5, v);
    this.recoil = Math.max(0, this.recoil - dt * 4.5);

    for (const k in b) b[k].quaternion.identity();

    // gait: one cycle = two steps; stride grows with speed
    const stride = clamp(0.9 + 0.42 * v, 1.2, 3.4);
    this.phase += (v / stride) * Math.PI * 2 * dt;
    const amp = ss(0.05, 1.2, v);
    const ph = this.phase, run = w.run;
    let hipsY = BONE_POS.hips[1] - 0.012 - run * 0.05 + amp * lerp(0.012, 0.035, run) * Math.cos(2 * ph);
    const lean = amp * lerp(0.06, 0.26, run) + w.guard * 0.12;
    const legs = {};
    for (const [s, off] of [['R', 0], ['L', Math.PI]]) {
      const p = ph + off;
      const swing = Math.max(0, Math.cos(p));
      let th = amp * (lerp(0.32, 0.62, run) * Math.sin(p) + run * 0.12) + lean * 0.4;
      let kn = -amp * (lerp(0.12, 0.25, run) + lerp(0.55, 1.3, run) * Math.pow(swing, 1.4)) - 0.04;
      let ft = -(th + kn) * 0.55 - amp * 0.25 * Math.max(0, -Math.sin(p)) * (1 - swing);
      const step = ((p - Math.PI / 2) / (2 * Math.PI) % 1 + 1) % 1;
      legs[s] = { th, kn, ft, x: 0, step };
    }
    // kneeling aim: right knee down, left foot forward
    const kn = w.kneel;
    if (kn > 0.001) {
      hipsY = lerp(hipsY, 0.52, kn);
      const K = { R: { th: -0.12, kn: -1.55, ft: 0.75, x: 0.08 }, L: { th: 1.42, kn: -1.4, ft: 0, x: -0.12 } };
      for (const s of ['R', 'L']) for (const k of ['th', 'kn', 'ft', 'x']) legs[s][k] = lerp(legs[s][k], K[s][k], kn);
    }
    // thrust: lunge off the back foot
    const thr = this.action === 'thrust' ? Math.sin(Math.PI * clamp(this.actionT / 0.6, 0, 1)) : 0;
    const lunge = Math.pow(thr, 0.7);
    legs.L.th += lunge * 0.45; legs.L.kn -= lunge * 0.35; legs.R.th -= lunge * 0.3;
    hipsY -= lunge * 0.06 + w.guard * 0.07;
    for (const s of ['R', 'L']) {
      const l = legs[s], x = s === 'R' ? 1 : -1;
      b['thigh' + s].rotation.set(l.th, (s === 'R' ? 0.25 : -0.2) * kn, x * (0.03 + l.x));
      b['shin' + s].rotation.set(l.kn, 0, 0);
      b['foot' + s].rotation.set(l.ft, 0, 0);
    }

    b.hips.position.set(0, hipsY, -lunge * 0.22);
    b.hips.rotation.set(0, amp * 0.1 * Math.sin(ph) - kn * 0.35, 0);
    // torso: lean into the run, counter-twist, sway while aiming; kneeling turns the shoulders back square
    const breathe = Math.sin(this.time * 1.7) * 0.012;
    b.spine.rotation.set(-lean * 0.55 + breathe, -amp * 0.14 * Math.sin(ph) + kn * 0.2, 0);
    b.chest.rotation.set(-lean * 0.45 - lunge * 0.2 + this.recoil * 0.05, kn * 0.15 - w.aim * 0.12 - w.guard * 0.35 + lunge * 0.2, 0);
    // head: looks at the target (yaw) and keeps the eyes level against the lean
    let hy = 0;
    if (this.lookTarget && !dead) {
      obj.worldToLocal(_w.copy(this.lookTarget));
      hy = clamp(Math.atan2(-_w.x, -_w.z), -0.9, 0.9);
    }
    this._hy = damp(this._hy || 0, hy, 4, dt);
    b.neck.rotation.set(lean * 0.5, this._hy * 0.4, 0);
    b.head.rotation.set(lean * 0.4 + w.aim * 0.18, this._hy * 0.6 - w.aim * 0.1, w.aim * 0.12);
    // --- death: knees go, then the whole body topples about the feet
    if (dead) this.deathPose();
    else {
      obj.updateMatrixWorld(true);
      for (const s of SIDES) this.fitBoot(s, legs[s].step, v, kn, lunge);
    }

    // --- rifle pose + arm IK
    if (!dead) {
      const tp = this.rifle.position.copy(POSE.port.p).lerp(POSE.guard.p, w.guard).lerp(POSE.aim.p, w.aim);
      this.rifle.quaternion.copy(POSE.port.q).slerp(POSE.guard.q, w.guard).slerp(POSE.aim.q, w.aim);
      // run bob of the port-arms rifle
      tp.y += amp * 0.02 * Math.sin(2 * ph);
      tp.z += this.recoil * 0.05 - thr * 0.095;
      tp.y += thr * 0.1;
      this.rifle.quaternion.multiply(_q.setFromAxisAngle(X, this.recoil * 0.18 + thr * 0.12));
    }
    obj.updateMatrixWorld(true);
    const gripR = this.rifle.localToWorld(new V3().copy(RIFLE_GRIP.R));
    const support = RIFLE_GRIP.L.clone();
    // The support glove slides along the fore-end as the stock comes up to the shoulder.
    support.z += dead ? 0 : 0.12 * w.aim + 0.04 * w.guard + 0.065 * thr;
    const gripL = this.rifle.localToWorld(support);
    if (dead) {
      // hands come off the rifle and the arms go limp
      const t = ss(0.05, 0.5, this.actionT);
      for (const s of ['R', 'L']) {
        const x = s === 'R' ? 1 : -1;
        const hold = s === 'R' ? gripR : gripL;
        const limp = b['upperArm' + s].localToWorld(new V3(0.3 * x, -0.32, this.deathBack ? 0.12 : -0.08));
        this.solveArm(s, hold.lerp(limp, t), x);
      }
    } else {
      this.solveArm('R', gripR, 1);
      this.solveArm('L', gripL, -1);
    }
  }

  fitBoot(s, step, speed, kneel, lunge) {
    const b = this.b, foot = b['foot' + s], plant = this.planted[s];
    const pos = foot.getWorldPosition(new V3());
    const moving = speed > 0.45 && kneel < 0.28 && lunge < 0.2;
    const stance = moving && step < 0.45;
    const strike = stance && !this.contact[s] && step < 0.18;
    if (stance && !this.contact[s]) plant.copy(pos);
    this.contact[s] = stance;
    const strength = stance ? (1 - ss(0.26, 0.45, step)) * (1 - ss(0.05, 0.28, kneel)) : 0;
    const goal = pos.clone().lerp(plant, strength);
    // Sample the sole at heel and toe. On level ground, the foot points along the rig's -Z.
    const f = this.heading, g = this.ground;
    const heel = g(goal.x - f.x * 0.075, goal.z - f.z * 0.075);
    const toe = g(goal.x + f.x * 0.19, goal.z + f.z * 0.19);
    const y = lerp(heel, toe, 0.075 / 0.265) + BOOT_HEIGHT;
    goal.y = lerp(Math.max(pos.y, y), y, strength);
    if (goal.distanceToSquared(pos) > 1e-7) {
      const pole = f.clone().addScaledVector(new V3().crossVectors(f, UP), s === 'R' ? 0.12 : -0.12);
      solveLimb(b['thigh' + s], b['shin' + s], foot, goal, pole);
    }
    if (strength > 0) {
      const world = this.obj.quaternion.clone().multiply(new Q().setFromAxisAngle(X, Math.atan2(toe - heel, 0.265)));
      const local = foot.parent.getWorldQuaternion(new Q()).invert().multiply(world);
      foot.quaternion.slerp(local, strength);
    }
    if (strike && this.onFootPlant) {
      const contact = foot.getWorldPosition(new V3());
      contact.y = g(contact.x, contact.z);
      this.onFootPlant(s, contact, this.yaw, speed);
    }
  }

  /** Two-bone IK with a rifle-relative rotation for both wrists. */
  solveArm(s, target, x) {
    const U = this.b['upperArm' + s], F = this.b['foreArm' + s], H = this.b['hand' + s];
    const pole = new V3(0.55 * x, -1, 0.25).transformDirection(this.obj.matrixWorld);
    solveLimb(U, F, H, target, pole);
    if (this.action !== 'dead') {
      const grip = this.rifle.getWorldQuaternion(new Q());
      if (s === 'L') grip.multiply(SUPPORT_GRIP);
      H.quaternion.copy(F.getWorldQuaternion(new Q()).invert().multiply(grip));
    }
  }

  deathPose() {
    const b = this.b, t = this.actionT, s = this.deathSide, back = this.deathBack;
    // impact flinch, legs buckle, then a gravity-accelerated topple with a small bounce
    const hit = ss(0, 0.08, t) * (1 - ss(0.12, 0.5, t));
    const buckle = ss(0.05, 0.45, t);
    const u = clamp((t - 0.22) / 0.62, 0, 1);
    let fall = u * u;
    if (t > 0.84) fall = 1 - 0.06 * Math.sin(Math.PI * clamp((t - 0.84) / 0.25, 0, 1));
    const settle = ss(0.9, 1.6, t);
    // legs: knees fold, then straighten out while lying
    for (const L of ['R', 'L']) {
      const k = L === 'R' ? 1 : 1.25;
      const knee = buckle * (1 - 0.7 * settle) * 1.1 * k;
      b['thigh' + L].quaternion.setFromEuler(new THREE.Euler(knee * 0.7 * (back ? 1 : 0.6), 0, (L === 'R' ? 1 : -1) * 0.1 * settle));
      b['shin' + L].quaternion.setFromEuler(new THREE.Euler(-knee, 0, 0));
    }
    b.hips.position.y = BONE_POS.hips[1] - buckle * 0.22 * (1 - fall * 0.5);
    b.spine.quaternion.setFromEuler(new THREE.Euler((back ? 0.2 : -0.35) * hit + (back ? -0.2 : 0.15) * settle, 0, s * 0.1 * settle));
    b.chest.quaternion.setFromEuler(new THREE.Euler((back ? 0.25 : -0.2) * hit, 0, 0));
    b.neck.quaternion.setFromEuler(new THREE.Euler((back ? 0.5 : -0.3) * hit + (back ? 0.3 : -0.2) * settle, s * 0.6 * settle, 0));
    b.head.quaternion.setFromEuler(new THREE.Euler(0, s * 0.4 * settle, s * 0.3 * settle));
    // whole-body topple about the feet; lift so the torso rests on the snow, not in it
    const dir = back ? 1 : -1;
    this.mesh.rotation.set(dir * 1.5 * fall, 0, s * 0.22 * fall, 'XYZ');
    this.mesh.position.set(0, 0.11 * fall, -dir * buckle * 0.15);
    // rifle tumbles away
    const r = clamp((t - 0.05) / 0.55, 0, 1), rr = r * r;
    this.rifle.position.lerpVectors(this._dropFrom.p, this._dropTo.p, rr);
    this.rifle.position.y = lerp(this._dropFrom.p.y, this._dropTo.p.y, rr) + Math.sin(Math.PI * r) * 0.1;
    this.rifle.quaternion.slerpQuaternions(this._dropFrom.q, this._dropTo.q, ss(0, 1, r));
    if (!this.landed && t > 0.84) {
      this.landed = true;
      this.onBodyFall?.(b.chest.getWorldPosition(new V3()));
    }
    return fall;
  }
}
