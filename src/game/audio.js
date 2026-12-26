// Procedural effects and ambience, with recorded voice samples for the infantry.
import { WolfVoice } from '../wolf/voice.js';

const SPEED_OF_SOUND = 343;

function renderBuffer(ctx, seconds, fn, channels = 1) {
  const sr = ctx.sampleRate, n = Math.max(1, Math.floor(seconds * sr));
  const buf = ctx.createBuffer(channels, n, sr);
  for (let c = 0; c < channels; c++) fn(buf.getChannelData(c), sr, n, c);
  let peak = 0;
  for (let c = 0; c < channels; c++) { const d = buf.getChannelData(c); for (let i = 0; i < n; i++) peak = Math.max(peak, Math.abs(d[i])); }
  if (peak > 0) for (let c = 0; c < channels; c++) { const d = buf.getChannelData(c); for (let i = 0; i < n; i++) d[i] *= 0.95 / peak; }
  return buf;
}

const noise = () => Math.random() * 2 - 1;
const ss01 = (x) => { x = Math.min(1, Math.max(0, x)); return x * x * (3 - 2 * x); };

export class GameAudio {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.paused = false;
    this.heartT = 0;
    this.sources = new Map();
  }

  init() {
    if (this.ctx) { this.resume(); return; }
    const Context = globalThis.AudioContext || globalThis.webkitAudioContext;
    if (!Context) return;
    let ctx;
    try { ctx = this.ctx = new Context(); } catch { return; }
    // Unlock in the click/tap handler; build buffers after the first gameplay paint.
    this.resume();
    ctx.addEventListener('statechange', () => { if (ctx.state !== 'running') this.stopCues(); });
    this.master = ctx.createGain();
    this.master.gain.value = this.muted || this.paused ? 0 : 0.9;
    this.slow = ctx.createBiquadFilter();
    this.slow.type = 'lowpass';
    this.slow.frequency.value = 20000;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -10; comp.ratio.value = 4; comp.attack.value = 0.002; comp.release.value = 0.25;
    this.master.connect(this.slow).connect(comp).connect(ctx.destination);
    this.ready = new Promise((resolve) => setTimeout(resolve, 32)).then(() => this.buildBank(ctx));
  }

  resume() {
    if (this.ctx && this.ctx.state !== 'running' && this.ctx.state !== 'closed' && !document.hidden) {
      this.ctx.resume().catch(() => { /* retry on the next player gesture */ });
    }
  }

  buildBank(ctx) {

    // valley reverb
    this.reverb = ctx.createConvolver();
    this.reverb.buffer = renderBuffer(ctx, 3.6, (d, sr, n) => {
      let lp = 0;
      for (let i = 0; i < n; i++) {
        const t = i / sr;
        lp += (noise() - lp) * (0.5 - 0.4 * Math.min(1, t / 3));
        d[i] = lp * Math.exp(-t / 0.85) * (t < 0.03 ? t / 0.03 : 1);
      }
    }, 2);
    this.reverbSend = ctx.createGain();
    this.reverbSend.gain.value = 0.55;
    this.reverbSend.connect(this.reverb).connect(this.master);

    this.buf = {
      shot: renderBuffer(ctx, 1.8, (d, sr, n, c) => {
        // full-bore rifle report heard from inside a concrete bunker: layers are built separately,
        // each normalised, then mixed, reflected off the walls and softly saturated
        const layer = (fn) => {
          const a = new Float32Array(n);
          let peak = 0;
          for (let i = 0; i < n; i++) { a[i] = fn(i / sr); peak = Math.max(peak, Math.abs(a[i])); }
          for (let i = 0; i < n; i++) a[i] /= peak || 1;
          return a;
        };
        const atk = (t) => Math.min(1, t / 0.0008);
        const crack = layer((t) => noise() * Math.exp(-t / 0.0018));
        let b1 = 0, b2 = 0, b3 = 0;
        const boom = layer((t) => {
          b1 += (noise() - b1) * 0.03; b2 += (b1 - b2) * 0.03; b3 += (b2 - b3) * 0.05;
          return b3 * atk(t) * (Math.exp(-t / 0.075) + 0.1 * Math.exp(-t / 0.35));
        });
        let m1 = 0, m2 = 0;
        const body = layer((t) => {
          m1 += (noise() - m1) * 0.14; m2 += (m1 - m2) * 0.03;
          return (m1 - m2) * Math.exp(-t / 0.05);
        });
        let ph = 0;
        const sub = layer((t) => {
          ph += (2 * Math.PI * (36 + 90 * Math.exp(-t / 0.025))) / sr;
          return Math.sin(ph) * atk(t) * Math.exp(-t / 0.17);
        });
        let r1 = 0, r2 = 0;
        const rumble = layer((t) => {
          r1 += (noise() - r1) * 0.008; r2 += (r1 - r2) * 0.02;
          return r2 * Math.min(1, t / 0.05) * Math.exp(-t / 0.38);
        });
        const mix = new Float32Array(n);
        for (let i = 0; i < n; i++) mix[i] = crack[i] * 0.5 + boom[i] * 1.0 + body[i] * 0.4 + sub[i] * 0.85 + rumble[i] * 0.2;
        // concrete walls a couple of metres away: early reflections, duller each bounce
        const taps = [[0.0058, 0.5], [0.0097, 0.4], [0.0151, 0.3], [0.0224, 0.2], [0.031, 0.13], [0.043, 0.08]];
        const w = c ? 1.06 : 1;
        for (const [dt, g] of taps) {
          const o = Math.round(dt * w * sr);
          let lp = 0;
          for (let i = o; i < n; i++) { lp += (mix[i - o] - lp) * 0.35; d[i] += lp * g; }
        }
        for (let i = 0; i < n; i++) d[i] = Math.tanh(1.3 * (d[i] + mix[i]));
      }, 2),
      echo: renderBuffer(ctx, 1.2, (d, sr, n) => {
        let lp = 0;
        for (let i = 0; i < n; i++) { const t = i / sr; lp += (noise() - lp) * 0.04; d[i] = lp * Math.exp(-t / 0.25) * (t < 0.02 ? t / 0.02 : 1); }
      }),
      dry: this.click(ctx, [2600, 4100], 0.03, 0.5),
      boltUp: this.click(ctx, [1800, 3100, 5200], 0.05, 0.8),
      boltBack: this.click(ctx, [900, 2300, 3600], 0.12, 1, true),
      boltForward: this.click(ctx, [1100, 2600, 4300], 0.1, 1, true),
      boltDown: this.click(ctx, [2100, 3900, 6100], 0.045, 0.9),
      roundIn: this.click(ctx, [1500, 2900], 0.06, 0.7),
      zoom: this.click(ctx, [3400, 5600], 0.018, 0.35),
      casing: renderBuffer(ctx, 0.7, (d, sr, n) => {
        // brass case bouncing on concrete: a few hits, each a set of inharmonic partials
        const hits = [[0, 1], [0.13, 0.55], [0.22, 0.3], [0.27, 0.15]];
        const partials = [3150, 4870, 7230, 9610];
        for (let i = 0; i < n; i++) {
          const t = i / sr;
          let s = 0;
          for (const [t0, a] of hits) {
            if (t < t0) continue;
            const u = t - t0;
            for (let k = 0; k < partials.length; k++) s += a * Math.sin(2 * Math.PI * partials[k] * (1 + 0.02 * k) * u) * Math.exp(-u / (0.05 - k * 0.008)) / (k + 1);
            s += a * noise() * Math.exp(-u / 0.002) * 0.6;
          }
          d[i] = s * 0.5;
        }
      }),
      cloth: renderBuffer(ctx, 0.3, (d, sr, n) => {
        let lp = 0;
        for (let i = 0; i < n; i++) { const t = i / sr; lp += (noise() - lp) * 0.25; d[i] = (noise() - lp) * 0.35 * Math.sin(Math.PI * Math.min(1, t / 0.3)) ** 2; }
      }),
      roll: renderBuffer(ctx, 3.2, (d, sr, n) => {
        // the shot rolling back off the mountains
        let lp = 0, lp2 = 0;
        for (let i = 0; i < n; i++) {
          const t = i / sr;
          lp += (noise() - lp) * 0.012; lp2 += (lp - lp2) * 0.05;
          const env = Math.min(1, t / 0.4) * Math.exp(-t / 0.9) * (0.75 + 0.25 * Math.sin(t * 9.3) * Math.sin(t * 3.1));
          d[i] = lp2 * env * 9;
        }
      }),
      flesh: renderBuffer(ctx, 0.25, (d, sr, n) => {
        let lp = 0, ph = 0;
        for (let i = 0; i < n; i++) { const t = i / sr; lp += (noise() - lp) * 0.08; ph += (2 * Math.PI * 95) / sr; d[i] = (lp * 2 + Math.sin(ph) * 0.8) * Math.exp(-t / 0.045); }
      }),
      snow: renderBuffer(ctx, 0.3, (d, sr, n) => {
        let lp = 0, hp = 0;
        for (let i = 0; i < n; i++) { const t = i / sr; const x = noise(); lp += (x - lp) * 0.25; hp = lp - hp * 0.6; d[i] = hp * Math.exp(-t / 0.06); }
      }),
      step: renderBuffer(ctx, 0.22, (d, sr, n) => {
        let body = 0, soft = 0;
        for (let i = 0; i < n; i++) {
          const t = i / sr, z = noise();
          body += (z - body) * 0.045;
          soft += (z - soft) * 0.34;
          const compression = Math.min(1, t / 0.018) * Math.exp(-t / 0.047);
          d[i] = (body * 1.8 + (soft - body) * (0.25 + 0.15 * Math.sin(440 * t))) * compression;
        }
      }),
      whoosh: renderBuffer(ctx, 1.6, (d, sr, n) => {
        let lp = 0, bp = 0;
        for (let i = 0; i < n; i++) {
          const t = i / sr, u = t / 1.6;
          const k = 0.02 + 0.12 * u;
          lp += (noise() - lp) * k; bp += (lp - bp) * k * 0.5;
          d[i] = (lp - bp) * Math.sin(Math.PI * Math.min(1, u * 1.2)) ;
        }
      }),
      heart: renderBuffer(ctx, 0.5, (d, sr, n) => {
        let ph = 0;
        for (let i = 0; i < n; i++) {
          const t = i / sr;
          ph += (2 * Math.PI * (55 - 15 * t)) / sr;
          const e = Math.exp(-t / 0.05) + (t > 0.2 ? 0.7 * Math.exp(-(t - 0.2) / 0.06) : 0);
          d[i] = Math.sin(ph) * e;
        }
      }),
      hurt: renderBuffer(ctx, 0.6, (d, sr, n) => {
        let lp = 0;
        for (let i = 0; i < n; i++) { const t = i / sr; lp += (noise() - lp) * 0.05; d[i] = lp * Math.exp(-t / 0.15) * (1 + Math.sin(t * 2 * Math.PI * 30)); }
      }),
      farShot: renderBuffer(ctx, 1.6, (d, sr, n) => {
        // A short midrange report against the player's much fuller indoor boom.
        let a1 = 0, a2 = 0, t1 = 0, t2 = 0;
        for (let i = 0; i < n; i++) {
          const t = i / sr, x = noise();
          a1 += (x - a1) * 0.09; a2 += (a1 - a2) * 0.09;
          t1 += (x - t1) * 0.02; t2 += (t1 - t2) * 0.04;
          d[i] = (a1 - a2) * Math.exp(-t / 0.013) * 0.7 +
            a2 * Math.min(1, t / 0.0015) * Math.exp(-t / 0.035) * 1.4 + t2 * Math.min(1, t / 0.03) * Math.exp(-t / 0.34) * 1.8;
        }
      }),
      snap: renderBuffer(ctx, 0.12, (d, sr, n) => {
        // supersonic bullet passing close: an N-wave followed by a hiss
        for (let i = 0; i < n; i++) {
          const t = i / sr, u = t / 0.0011;
          d[i] = (u < 1 ? 1 - 2 * u : 0) + noise() * 0.35 * Math.exp(-t / 0.012);
        }
      }),
      chip: renderBuffer(ctx, 0.5, (d, sr, n) => {
        // round striking the concrete face, a spray of grit after it
        let lp = 0;
        for (let i = 0; i < n; i++) {
          const t = i / sr;
          lp += (noise() - lp) * 0.4;
          const grit = t > 0.02 ? noise() * (Math.random() < 0.02 ? 1 : 0.08) * Math.exp(-(t - 0.02) / 0.12) : 0;
          d[i] = lp * Math.exp(-t / 0.006) + Math.sin(2 * Math.PI * 1900 * t) * Math.exp(-t / 0.01) * 0.4 + grit;
        }
      }),
      bugle: renderBuffer(ctx, 3.4, (d, sr, n) => {
        // charge call on a natural bugle: harmonics 3-6 of C4, brassy and slightly unsteady
        const f0 = 261.6 * 0.94;
        const call = [[3, 0.16], [4, 0.16], [5, 0.16], [6, 0.34], [5, 0.12], [6, 0.34], [5, 0.12], [6, 0.12], [5, 0.12], [6, 0.12], [4, 0.16], [6, 0.7]];
        let t0 = 0.05;
        for (const [h, len] of call) {
          const f = f0 * h, a = Math.floor(t0 * sr), b = Math.min(n, Math.floor((t0 + len) * sr));
          for (let i = a; i < b; i++) {
            const t = (i - a) / sr;
            const env = Math.min(1, t / 0.02) * (1 - ss01((t - (len - 0.03)) / 0.03)) * (1 + 0.15 * Math.exp(-t / 0.03));
            const vib = 1 + 0.004 * Math.sin(t * 2 * Math.PI * 5.5);
            let v = 0;
            for (let k = 1; k <= 7; k++) v += Math.sin(2 * Math.PI * f * k * vib * t) * (k === 1 ? 1 : 0.7 / k) * (1 + 0.6 * Math.min(1, t / 0.08) * (k > 2));
            d[i] += v * env;
          }
          t0 += len + 0.025;
        }
      }),
    };
    this.shouts = {};
    for (const w of (location.protocol === 'file:' ? [] : ['totsugeki', 'ute', 'banzai', 'susume'])) {
      this.shouts[w] = [];
      for (const v of ['eddy', 'reed', 'rocko']) {
        fetch(`${import.meta.env.BASE_URL}sfx/${w}_${v}.mp3`).then((r) => {
          if (!r.ok) throw new Error(`Voice sample: ${r.status}`);
          return r.arrayBuffer();
        }).then((b) => ctx.decodeAudioData(b)).then((buf) => this.shouts[w].push(buf)).catch(() => {});
      }
    }

    // wind bed
    const wind = ctx.createBufferSource();
    wind.buffer = renderBuffer(ctx, 8, (d, sr, n) => {
      let lp = 0, lp2 = 0;
      for (let i = 0; i < n; i++) {
        const t = i / sr;
        lp += (noise() - lp) * 0.02; lp2 += (lp - lp2) * 0.05;
        const gust = 0.6 + 0.4 * Math.sin((t / 8) * Math.PI * 2 * 2) * Math.sin((t / 8) * Math.PI * 2 * 3 + 1);
        d[i] = lp2 * gust;
      }
    }, 2);
    wind.loop = true;
    this.windGain = ctx.createGain();
    this.windGain.gain.value = 0.095;
    wind.connect(this.windGain).connect(this.master);
    wind.start();

    this.voice = new WolfVoice(ctx, this.master);
    this.voice.ensure();

    // Tension drone
    this.droneFilter = this.ctx.createBiquadFilter();
    this.droneFilter.type = 'lowpass';
    this.droneFilter.frequency.value = 180;
    this.droneFilter.Q.value = 0.7;

    this.droneGain = this.ctx.createGain();
    this.droneGain.gain.value = 0;

    this.droneFilter.connect(this.droneGain);
    this.droneGain.connect(this.master);

    const lfo = this.ctx.createOscillator();
    const lfoGain = this.ctx.createGain();
    lfoGain.gain.value = 60;
    lfo.connect(lfoGain);
    lfoGain.connect(this.droneFilter.frequency);

    lfo.type = 'sine';
    lfo.frequency.value = 0.13;

    const osc1 = this.ctx.createOscillator();
    osc1.type = 'sawtooth';
    osc1.frequency.value = 55;
    osc1.detune.value = 7;
    osc1.connect(this.droneFilter);

    const osc2 = this.ctx.createOscillator();
    osc2.type = 'triangle';
    osc2.frequency.value = 82.41;
    osc2.connect(this.droneFilter);

    lfo.start();
    osc1.start();
    osc2.start();
  }

  click(ctx, freqs, len, gain, scrape = false) {
    return renderBuffer(ctx, len + 0.02, (d, sr, n) => {
      let lp = 0;
      for (let i = 0; i < n; i++) {
        const t = i / sr;
        let v = noise() * Math.exp(-t / 0.002) * 0.8;
        for (const f of freqs) v += Math.sin(2 * Math.PI * f * t) * Math.exp(-t / (0.012 + 300 / f / 1000)) * 0.4;
        if (scrape) { lp += (noise() - lp) * 0.3; v += lp * 0.5 * Math.sin(Math.PI * Math.min(1, t / len)); }
        d[i] = v * gain;
      }
    });
  }

  canPlay(bus) {
    if (this.ctx?.state !== 'running' || this.muted || this.paused) return false;
    const limit = { step: 4, call: 3, enemy: 10 }[bus];
    if (!limit) return true;
    let count = 0;
    for (const b of this.sources.values()) if (b === bus && ++count >= limit) return false;
    return true;
  }

  track(src, bus) {
    if (!src) return;
    this.sources.set(src, bus);
    src.addEventListener('ended', () => this.sources.delete(src), { once: true });
  }

  stopCues() {
    for (const src of this.sources.keys()) src.stop();
    this.sources.clear();
    this.heartT = 0.15;
  }

  updateMaster() {
    if (!this.master) return;
    this.master.gain.setTargetAtTime(this.muted || this.paused ? 0 : 0.9, this.ctx.currentTime, 0.018);
  }

  setPaused(on) {
    if (this.paused === on) return;
    this.paused = on;
    if (on) this.stopCues();
    this.updateMaster();
  }

  play(name, options) { this.playBuffer(this.buf?.[name], options); }

  playBuffer(buffer, { gain = 1, when = 0, rate = 1, pan = 0, reverb = 0, lowpass = 0, bus = 'player' } = {}) {
    if (!buffer || !this.canPlay(bus)) return;
    const ctx = this.ctx, src = ctx.createBufferSource();
    src.buffer = buffer;
    src.playbackRate.value = rate;
    const g = ctx.createGain();
    g.gain.value = gain;
    const p = ctx.createStereoPanner();
    p.pan.value = Math.max(-1, Math.min(1, pan));
    if (lowpass) {
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = lowpass;
      src.connect(filter).connect(g);
    } else src.connect(g);
    g.connect(p).connect(this.master);
    if (reverb > 0) { const s = ctx.createGain(); s.gain.value = reverb; p.connect(s).connect(this.reverbSend); }
    src.start(ctx.currentTime + Math.max(0, when));
    this.track(src, bus);
  }

  gunshot() {
    this.play('shot', { gain: 1, reverb: 1 });
    this.play('echo', { gain: 0.35, when: 0.62, rate: 0.9 });
    this.play('echo', { gain: 0.18, when: 1.35, rate: 0.8, pan: -0.4 });
    this.play('echo', { gain: 0.12, when: 2.1, rate: 0.75, pan: 0.5 });
    this.play('roll', { gain: 0.65, when: 0.85, rate: 0.95 });
  }

  /** Impact heard from the bunker: delayed by the speed of sound, quieter with range. */
  impact(kind, distance, { immediate = false } = {}) {
    const g = 1 / (1 + distance / 45);
    this.play(kind, { gain: (kind === 'flesh' ? 1.4 : 0.6) * g, when: immediate ? 0 : distance / SPEED_OF_SOUND, reverb: 0.3 });
  }

  /** Wolf call at world position relative to the listener (camera). */
  wolf(name, distance, pan, rate = 1) {
    if (!this.voice || !this.canPlay('call')) return;
    this.track(this.voice.play(name, { gain: Math.min(0.94, 40 / (24 + distance)), pan, rate, when: distance / SPEED_OF_SOUND }), 'call');
  }

  footstep(soldier, distance, pan, speed) {
    if (distance > 42) return;
    const g = 1 / (1 + distance / 7) ** 2;
    this.play('step', { gain: g * (soldier ? 0.36 : 0.23) * Math.min(1, 0.55 + speed * 0.12), pan, bus: 'step',
      when: distance / SPEED_OF_SOUND, rate: (soldier ? 0.84 : 1.22) + Math.random() * 0.14,
      lowpass: 4600 / (1 + distance / 12) });
  }

  /** Enemy rifle fired at the bunker; `near` adds the bullet's snap, `wall` its strike on the concrete. */
  enemyShot(distance, pan, { near = false, wall = false } = {}) {
    if (!this.ctx) return;
    const when = distance / SPEED_OF_SOUND, flight = distance / 720;
    if (near) this.play('snap', { gain: 0.42, when: flight, pan: pan * 0.55, bus: 'enemy' });
    if (wall) this.play('chip', { gain: 0.52, when: flight, pan: pan * 0.4, rate: 0.85 + Math.random() * 0.3, bus: 'enemy' });
    this.play('farShot', { gain: Math.min(0.8, 63 / (30 + distance)), when, pan, reverb: 0.7, rate: 0.95 + Math.random() * 0.1,
      lowpass: 9200 / (1 + distance / 30), bus: 'enemy' });
    if (distance < 150) this.play('roll', { gain: 0.09, when: when + 0.36, rate: 1.15, bus: 'enemy' });
  }

  bugle(distance, pan) {
    this.play('bugle', { gain: Math.min(0.38, 35 / (20 + distance)), when: distance / SPEED_OF_SOUND, pan: pan * 0.7, reverb: 0.75, bus: 'call' });
  }

  shout(word, distance, pan) {
    const list = this.shouts?.[word];
    if (!list?.length) return;
    this.playBuffer(list[Math.floor(Math.random() * list.length)], { rate: 0.92 + Math.random() * 0.16,
      gain: Math.min(0.82, 30 / (15 + distance)), lowpass: 6000 / (1 + distance / 60),
      pan, reverb: 0.45, when: distance / SPEED_OF_SOUND, bus: 'call' });
  }

  slowmo(on) {
    if (!this.slow) return;
    const f = this.slow.frequency, t = this.ctx.currentTime;
    f.cancelScheduledValues(t);
    f.setTargetAtTime(on ? 700 : 20000, t, on ? 0.05 : 0.3);
    if (on) this.play('whoosh', { gain: 0.6 });
  }

  setThreat(level) {
    if (!this.droneGain) return;
    level = Math.min(1, Math.max(0, level));
    const t = this.ctx.currentTime;
    this.droneGain.gain.setTargetAtTime(0.075 * level * level, t, 1.2);
    this.droneFilter.frequency.setTargetAtTime(180 + 700 * level, t, 1.2);
  }

  /** Heartbeat while holding breath; call every frame. */
  breath(holding, dt, rate = 1) {
    if (!holding) { this.heartT = 0.15; return; }
    this.heartT -= dt;
    if (this.heartT <= 0) { this.heartT = 0.95 / rate; this.play('heart', { gain: 0.55 }); }
  }

  setMuted(m) {
    this.muted = m;
    if (m) this.stopCues();
    else this.resume();
    this.updateMaster();
  }
}
