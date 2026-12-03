// Every enemy on the field (wolves and soldiers) behind one interface for the game loop and ballistics.
import * as THREE from 'three';

export class Horde {
  constructor(wolves, squad) {
    this.wolves = wolves;
    this.squad = squad;
    this.agents = [...wolves.agents, ...squad.agents];
    this.ctx = { pack: this.agents, near: [], eye: new THREE.Vector3() };
  }

  get alive() { return this.agents.filter((a) => a.alive); }
  free(kind) { return (kind === 'soldier' ? this.squad : this.wolves).free(); }
  alertAll() { for (const a of this.agents) if (a.alive) a.alerted = true; }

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

  prepareRender(camera) { this.wolves.prepareRender(camera); this.squad.prepareRender(camera); }

  clearDead() { for (const a of this.agents) if (a.active && a.state === 'dead') { a.active = false; a.object.visible = false; } }

  reset() { for (const a of this.agents) { a.setState('idle'); a.active = false; a.object.visible = false; } }
}
