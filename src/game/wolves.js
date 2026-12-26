// Wolf pack: pooled wolves, bone-attached hit zones and a small behaviour state machine.
import * as THREE from 'three';
import { createWolf } from '../wolf/WolfModel.js';
import { WolfAnimator } from '../wolf/WolfAnimator.js';
import { BONE_POS } from '../wolf/anatomy.js';

const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const ss = (e0, e1, x) => { const t = clamp((x - e0) / (e1 - e0), 0, 1); return t * t * (3 - 2 * t); };
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const V3 = THREE.Vector3;

const mid = (a, b, t = 0.5) => BONE_POS[a].map((v, i) => v + (BONE_POS[b][i] - v) * t);
/** [bone, model-space centre, radius, zone]. Vital zones kill outright. */
const HIT_ZONES = [
  ['head', [0, 0.915, -0.725], 0.085, 'head'],
  ['head', [0, 0.885, -0.875], 0.05, 'head'],
  ['neck2', [0, 0.8, -0.565], 0.095, 'neck'],
  ['neck1', [0, 0.72, -0.45], 0.115, 'neck'],
  ['chest', [0, 0.63, -0.27], 0.17, 'chest'],
  ['spine2', [0, 0.65, -0.05], 0.15, 'body'],
  ['spine1', [0, 0.66, BONE_POS.spine1[2]], 0.14, 'body'],
  ['pelvis', [0, 0.65, BONE_POS.pelvis[2]], 0.13, 'body'],
];
for (const s of ['L', 'R']) {
  HIT_ZONES.push(
    ['humerus' + s, mid('humerus' + s, 'radius' + s), 0.055, 'leg'],
    ['radius' + s, mid('radius' + s, 'metacarp' + s, 0.4), 0.04, 'leg'],
    ['femur' + s, mid('femur' + s, 'tibia' + s), 0.07, 'leg'],
    ['tibia' + s, mid('tibia' + s, 'metatars' + s, 0.4), 0.045, 'leg'],
  );
}
const DAMAGE = { head: 3, neck: 3, chest: 3, body: 1.6, leg: 1 };
export const VITAL = new Set(['head', 'neck', 'chest']);

/** Closest-approach test of segment a->b against a sphere; returns t in [0,1] or -1. */
export function segSphere(a, b, c, r) {
  const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z;
  const fx = a.x - c.x, fy = a.y - c.y, fz = a.z - c.z;
  const A = dx * dx + dy * dy + dz * dz, B = 2 * (fx * dx + fy * dy + fz * dz), C = fx * fx + fy * fy + fz * fz - r * r;
  const disc = B * B - 4 * A * C;
  if (disc < 0 || A === 0) return -1;
  const t = (-B - Math.sqrt(disc)) / (2 * A);
  return t >= 0 && t <= 1 ? t : C < 0 ? 0 : -1;
}

class WolfAgent {
  constructor(index, scene, world, opts) {
    this.index = index;
    this.kind = 'wolf';
    this.world = world;
    this.wolf = createWolf({ resolution: opts.resolution, shells: opts.shells });
    this.wolf.object.visible = false;
    scene.add(this.wolf.object);
    this.anim = new WolfAnimator(this.wolf, { ground: world.height });
    this.zones = HIT_ZONES.map(([bone, c, r, zone]) => ({
      bone: this.wolf.bones[bone], local: new V3(c[0] - BONE_POS[bone][0], c[1] - BONE_POS[bone][1], c[2] - BONE_POS[bone][2]),
      r, zone, world: new V3(),
    }));
    this.active = false;
    this.state = 'idle';
    this.vel = new V3();
    this._prev = new V3();
    this._tmp = new V3();
  }

  spawn(pos, target, { mult = 1, seed = Math.random(), howl = false } = {}) {
    const o = this.wolf.object, a = this.anim;
    o.position.set(pos.x, this.world.height(pos.x, pos.z), pos.z);
    const d = new V3().subVectors(target, o.position);
    a.yaw = Math.atan2(-d.x, -d.z) + (Math.random() - 0.5) * 0.8;
    o.rotation.y = a.yaw;
    a.revive();
    a.pant = 0;
    a.lookTarget = null;
    a.targetSpeed = 0;
    this.wolf.state.eyeshine = 1;
    o.visible = true;
    this.active = true;
    this.hp = 3;
    this.mult = mult;
    this.seed = seed;
    this.target = target.clone();
    this.state = 'emerge';
    this.stateT = 0;
    this.time = 0;
    this.pauseIn = 4 + Math.random() * 6;
    this.wounded = false;
    this.alerted = false;
    this.attackT = 1.2;
    this.wantHowl = howl;
    this.slot = null;
    this.rearing = false;
    a.rearPaws = null;
    this.deathT = 0;
    this.vel.set(0, 0, 0);
    this._prev.copy(o.position);
    this.updateZones();
  }

  get object() { return this.wolf.object; }
  get position() { return this.wolf.object.position; }
  get alive() { return this.active && this.state !== 'dead'; }

  updateZones() {
    this.wolf.object.updateMatrixWorld(true);
    for (const z of this.zones) z.bone.localToWorld(z.world.copy(z.local));
  }

  /** Segment test; `ahead` extrapolates the wolf's motion by that many seconds. */
  segmentHit(a, b, ahead = 0) {
    if (!this.alive) return null;
    const off = this._tmp.copy(this.vel).multiplyScalar(ahead);
    // broad phase: body bounding sphere
    const c = new V3().copy(this.zones[4].world).add(off);
    if (segSphere(a, b, c, 1.1) < 0) return null;
    let best = null;
    for (const z of this.zones) {
      const t = segSphere(a, b, c.copy(z.world).add(off), z.r);
      if (t >= 0 && (!best || t < best.t)) best = { t, zone: z.zone, agent: this };
    }
    return best;
  }

  /** Applies a hit; returns true when it kills. */
  damage(zone, dir, mult = 1) {
    if (!this.alive) return false;
    this.hp -= DAMAGE[zone] * mult;
    if (this.hp <= 0) {
      this.slot = null; this.rearing = false; this.anim.rearPaws = null;
      this.state = 'dead';
      this.stateT = 0;
      // fall away from the shot
      const right = new V3(1, 0, 0).applyQuaternion(this.wolf.object.quaternion);
      this.anim.die(right.dot(dir) > 0 ? -1 : 1);
      return true;
    }
    this.wounded = true;
    this.mult *= 0.8;
    this.setState('flee');
    return false;
  }

  setState(s) {
    if (s !== 'attack') { this.slot = null; this.rearing = false; this.anim.rearPaws = null; }
    this.state = s; this.stateT = 0;
  }

  steer(dir, speed, ctx) {
    const o = this.wolf.object, a = this.anim;
    // obstacle + pack avoidance
    const avoid = new V3();
    for (const ob of this.world.obstacles.near(o.position.x, o.position.z, ctx.near)) {
      const dx = o.position.x - ob.x, dz = o.position.z - ob.z, d = Math.hypot(dx, dz) - ob.r;
      if (d < 3.5) avoid.x += (dx / (d + ob.r + 1e-3)) * (3.5 - d) * 0.6, avoid.z += (dz / (d + ob.r + 1e-3)) * (3.5 - d) * 0.6;
    }
    for (const other of ctx.pack) {
      if (other === this || !other.alive) continue;
      const dx = o.position.x - other.position.x, dz = o.position.z - other.position.z, d = Math.hypot(dx, dz);
      if (d < 3 && d > 1e-3) { avoid.x += (dx / d) * (3 - d) * 0.5; avoid.z += (dz / d) * (3 - d) * 0.5; }
    }
    const dx = dir.x + avoid.x, dz = dir.z + avoid.z;
    const yawD = Math.atan2(-dx, -dz);
    const diff = wrap(yawD - a.yaw);
    const maxTurn = speed > 6 ? 1.4 : speed > 2.5 ? 2.2 : 2.8;
    a.turnRate = clamp(diff * 3, -maxTurn, maxTurn);
    a.targetSpeed = speed * (1 - 0.65 * ss(0.5, 1.5, Math.abs(diff)));
  }

  update(dt, ctx) {
    if (!this.active || (this.state === 'dead' && this.anim.actionT > 6)) return;
    this.time += dt;
    this.stateT += dt;
    const o = this.wolf.object, a = this.anim;
    const toT = new V3().subVectors(this.target, o.position).setY(0);
    const dist = toT.length();
    toT.normalize();
    const perp = new V3(-toT.z, 0, toT.x);
    const m = this.mult;
    const alert = this.alerted;
    a.lookTarget = alert || this.state === 'pause' ? ctx.eye : null;

    switch (this.state) {
      case 'emerge': {
        this.steer(toT, 1.4, ctx);
        if (this.wantHowl && this.stateT > 1.5) { this.wantHowl = false; a.play('howl'); ctx.onHowl?.(this); }
        if (this.stateT > 2.5 + this.seed * 2) this.setState('approach');
        break;
      }
      case 'approach': {
        const weave = Math.sin(this.time * 0.22 + this.seed * 40) * Math.min(38, dist * 0.28);
        const carrot = toT.clone().multiplyScalar(25).addScaledVector(perp, weave).normalize();
        const far = dist > 130;
        const speed = (far ? (alert ? 5.6 : 4.4) : (alert ? 4.6 : 2.8)) * m;
        this.steer(carrot, speed, ctx);
        if (!alert && (this.pauseIn -= dt) <= 0) { this.setState('pause'); this.pauseLen = 1.2 + Math.random() * 1.8; }
        if (dist < (alert ? 85 : 60)) this.setState('charge');
        break;
      }
      case 'pause': {
        a.targetSpeed = 0;
        if (this.stateT > 0.6 && dist > 150 && Math.random() < dt * 0.04) a.play('howl'), ctx.onHowl?.(this);
        if (this.stateT > this.pauseLen || alert) { this.pauseIn = 7 + Math.random() * 8; this.setState('approach'); }
        break;
      }
      case 'charge': {
        const weave = Math.sin(this.time * 0.9 + this.seed * 10) * Math.min(6, dist * 0.12);
        const carrot = toT.clone().multiplyScalar(12).addScaledVector(perp, weave).normalize();
        const speed = Math.min(11, (dist > 12 ? 9.2 : 4 + dist * 0.4) * m);
        this.steer(carrot, speed, ctx);
        if (dist < 1.6) { this.setState('attack'); a.targetSpeed = 0; }
        break;
      }
      case 'attack': {
        a.targetSpeed = 0;
        a.turnRate = 0;
        if (!this.slot) this.slot = ctx.claimSlot?.(this) ?? null;
        if (this.slot) {
          // shuffle onto the spot under the slit, then rear up and claw at it
          const to = this._tmp.subVectors(this.slot.stand, o.position).setY(0);
          const d = to.length();
          const step = Math.min(d, 1.3 * dt);
          if (d > 1e-4) o.position.addScaledVector(to, step / d);
          o.position.y = this.world.height(o.position.x, o.position.z);
          const yawD = d > 0.35 ? Math.atan2(-to.x, -to.z) : Math.PI;
          a.yaw += clamp(wrap(yawD - a.yaw), -2.6 * dt, 2.6 * dt);
          if (!this.rearing && d < 0.04 && Math.abs(wrap(Math.PI - a.yaw)) < 0.08) {
            this.rearing = true;
            a.rearPaws = this.slot.paws;
            this.attackT = 1.3;
            a.play('snarl');
            ctx.onRear?.(this);
          }
          if (this.rearing && (this.attackT -= dt) <= 0) {
            this.attackT = 2.2 + Math.random() * 0.9;
            a.play('swipe');
            this.hitIn = 0.24;
          }
          if (this.hitIn > 0 && (this.hitIn -= dt) <= 0) ctx.onAttack?.(this);
        } else {
          // no room at the slit: pace and snarl below it
          const yawD = Math.atan2(-(ctx.eye.x - o.position.x), -(ctx.eye.z - o.position.z));
          a.yaw += clamp(wrap(yawD - a.yaw), -2 * dt, 2 * dt);
          if (dist > 3) this.setState('charge');
          if ((this.attackT -= dt) <= 0) {
            this.attackT = 2.3 + Math.random() * 1.5;
            a.play('snarl');
            ctx.onSnarl?.(this);
          }
        }
        break;
      }
      case 'flee': {
        const away = toT.clone().negate().addScaledVector(perp, Math.sin(this.seed * 9) * 0.8).normalize();
        this.steer(away, 7.5 * m, ctx);
        if (this.stateT > 2.2 + this.seed) { this.alerted = true; this.setState(dist < 110 ? 'charge' : 'approach'); }
        break;
      }
      case 'dead':
        this.deathT += dt;
        break;
    }

    a.update(dt);
    this.vel.subVectors(o.position, this._prev).divideScalar(Math.max(dt, 1e-4));
    this._prev.copy(o.position);
    this.updateZones();
  }
}

export class WolfPack {
  constructor(scene, world, { count = 8, resolution = 0.009, shells = 24, defer = false } = {}) {
    this.world = world; this._scene = scene; this._opts = { resolution, shells };
    this.agents = [];
    if (!defer) for (let i = 0; i < count; i++) this.addOne();
    this.frustum = new THREE.Frustum();
    this._m = new THREE.Matrix4();
    this._s = new THREE.Sphere();
    this.ctx = { pack: this.agents, near: [], eye: new V3() };
  }

  addOne() { const a = new WolfAgent(this.agents.length, this._scene, this.world, this._opts); this.agents.push(a); return a; }
  get alive() { return this.agents.filter((a) => a.alive); }
  free() { return this.agents.find((a) => !a.active); }

  alertAll() { for (const a of this.agents) if (a.alive) a.alerted = true; }

  /** Nearest hit along a->b; `ahead` extrapolates wolf motion (for prediction). */
  segmentHit(a, b, ahead = 0) {
    let best = null;
    for (const ag of this.agents) {
      const h = ag.segmentHit(a, b, ahead);
      if (h && (!best || h.t < best.t)) best = h;
    }
    return best;
  }

  update(dt, eye, hooks) {
    this.ctx.eye.copy(eye);
    Object.assign(this.ctx, hooks);
    for (const a of this.agents) a.update(dt, this.ctx);
  }

  /** Frustum culling + fur LOD/eyeshine for the camera actually rendering. */
  prepareRender(camera) {
    this._m.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    this.frustum.setFromProjectionMatrix(this._m);
    for (const a of this.agents) {
      if (!a.active) { a.wolf.object.visible = false; continue; }
      this._s.set(a.zones[4].world, 1.4);
      a.wolf.object.visible = this.frustum.intersectsSphere(this._s);
      if (a.wolf.object.visible) a.wolf.update(camera);
    }
  }

  /** Recycles all corpses (between waves). */
  clearDead() {
    for (const a of this.agents) if (a.active && a.state === 'dead') { a.active = false; a.wolf.object.visible = false; }
  }

  reset() { for (const a of this.agents) { a.setState('idle'); a.active = false; a.wolf.object.visible = false; } }
}
