// Synthesised wolf vocalisations (no audio assets).
const ss = (e0, e1, x) => { const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0))); return t * t * (3 - 2 * t); };

function render(ctx, seconds, fn) {
  const sr = ctx.sampleRate, n = Math.floor(seconds * sr);
  const buf = ctx.createBuffer(1, n, sr);
  const d = buf.getChannelData(0);
  fn(d, sr, n);
  let peak = 0;
  for (let i = 0; i < n; i++) peak = Math.max(peak, Math.abs(d[i]));
  if (peak > 0) for (let i = 0; i < n; i++) d[i] *= 0.9 / peak;
  return buf;
}

export class WolfVoice {
  /** @param ctx optional shared AudioContext; @param destination optional node to mix into */
  constructor(ctx = null, destination = null) {
    this.ctx = ctx;
    this.destination = destination;
    this.buffers = null;
  }

  ensure() {
    if (this.buffers) return this.ctx;
    const Context = globalThis.AudioContext || globalThis.webkitAudioContext;
    if (!this.ctx && !Context) return null;
    const ctx = this.ctx || new Context();
    this.ctx = ctx;
    const dest = this.destination || ctx.destination;
    this.out = ctx.createGain();
    this.out.gain.value = 0.8;
    // simple stereo slap-back to suggest an open, snowy valley
    const delay = ctx.createDelay(1.0);
    delay.delayTime.value = 0.42;
    const fb = ctx.createGain(); fb.gain.value = 0.28;
    const wet = ctx.createGain(); wet.gain.value = 0.35;
    this.out.connect(dest);
    this.out.connect(delay); delay.connect(fb); fb.connect(delay); delay.connect(wet); wet.connect(dest);

    this.buffers = {
      howl: render(ctx, 4.2, (d, sr, n) => {
        let ph = 0;
        const L = n / sr;
        for (let i = 0; i < n; i++) {
          const t = i / sr, u = t / L;
          const f = 340 + 300 * ss(0, 0.16, u) - 30 * ss(0.3, 0.55, u) - 150 * ss(0.72, 1, u)
            + Math.sin(t * Math.PI * 2 * 5.3) * 6 * ss(0.15, 0.3, u);
          ph += (Math.PI * 2 * f) / sr;
          const env = ss(0, 0.06, u) * (1 - ss(0.8, 1, u));
          const bright = 0.35 + 0.25 * ss(0.1, 0.3, u);
          d[i] = (Math.sin(ph) + bright * Math.sin(2 * ph) + 0.1 * Math.sin(3 * ph)) * env
            + (Math.random() * 2 - 1) * 0.025 * env;
        }
      }),
      growl: render(ctx, 2.6, (d, sr, n) => {
        let lp = 0, ph = 0;
        for (let i = 0; i < n; i++) {
          const t = i / sr, u = t / (n / sr);
          const nz = Math.random() * 2 - 1;
          lp += (nz - lp) * 0.06;
          ph += (Math.PI * 2 * (78 + 10 * Math.sin(t * 3))) / sr;
          const saw = (ph / (Math.PI * 2)) % 1 * 2 - 1;
          const am = 0.55 + 0.45 * Math.sin(Math.PI * 2 * 26 * t + Math.sin(t * 9));
          const env = ss(0, 0.05, u) * (1 - ss(0.75, 1, u));
          d[i] = (lp * 3.2 + saw * 0.3) * am * env;
        }
      }),
    };
    return ctx;
  }

  /** Plays a call; `gain`, `pan` (-1..1), `rate` and `when` (seconds from now) are optional. */
  play(name, { gain = 1, pan = 0, rate = 1, when = 0 } = {}) {
    const ctx = this.ensure();
    if (!ctx) return null;
    if (ctx.state !== 'running' && ctx.state !== 'closed') ctx.resume().catch(() => {});
    const src = ctx.createBufferSource();
    src.buffer = this.buffers[name];
    src.playbackRate.value = rate;
    const g = ctx.createGain();
    g.gain.value = gain;
    const p = ctx.createStereoPanner();
    p.pan.value = Math.max(-1, Math.min(1, pan));
    src.connect(g).connect(p).connect(this.out);
    src.start(ctx.currentTime + when);
    return src;
  }
}
