// DOM heads-up display and scope overlay.

const el = (tag, cls, parent, html) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (html != null) e.innerHTML = html;
  (parent || document.body).appendChild(e);
  return e;
};

export class HUD {
  constructor() {
    const root = (this.root = el('div', 'hud'));
    this.mask = el('canvas', 'scope-mask', root);
    this.reticle = el('canvas', 'scope-reticle', root);
    this.scopeInfo = el('div', 'scope-info', root);
    this.range = el('div', 'range', this.scopeInfo, '--- m');
    this.zoomEl = el('div', 'zoom', this.scopeInfo, '8×');
    this.breathWrap = el('div', 'breath', this.scopeInfo);
    this.breathBar = el('i', '', this.breathWrap);
    this.dot = el('div', 'hip-dot', root);

    this.top = el('div', 'hud-top', root);
    this.waveEl = el('div', 'wave', this.top);
    this.scoreEl = el('div', 'score', this.top);
    this.feedEl = el('div', 'feed', root);
    this.bottom = el('div', 'hud-bottom', root);
    this.healthWrap = el('div', 'health', this.bottom, '<span>体力</span>');
    this.healthBar = el('i', '', el('b', '', this.healthWrap));
    this.ammoEl = el('div', 'ammo', this.bottom);
    this.hint = el('div', 'hint', root);
    this.hit = el('div', 'hitmarker', root);
    this.damage = el('div', 'damage', root);
    this.bars = el('div', 'letterbox', root, '<i></i><i></i><span>击杀回放</span>');
    this.banner = el('div', 'banner', root);

    this.title = el('div', 'screen title', root);
    this.over = el('div', 'screen over', root);
    this.pause = el('div', 'screen pause', root, '<div class="card"><h2>已暂停</h2><p>点击画面继续</p></div>');
    this.pause.style.display = 'none';

    this.scopeVisible = false;
    this.lastReticle = '';
    this.resize();
    addEventListener('resize', () => this.resize());
  }

  resize() {
    const w = innerWidth, h = innerHeight, dpr = Math.min(devicePixelRatio, 2);
    this.w = w; this.h = h; this.dpr = dpr;
    this.R = Math.min(w, h) * 0.47;
    // mask is drawn 2x the screen so it can slide for eye-box parallax
    const m = this.mask;
    m.width = w * 2 * dpr; m.height = h * 2 * dpr;
    m.style.width = w * 2 + 'px'; m.style.height = h * 2 + 'px';
    const g = m.getContext('2d');
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.fillStyle = '#000';
    g.fillRect(0, 0, w * 2, h * 2);
    const cx = w, cy = h, R = this.R;
    g.globalCompositeOperation = 'destination-out';
    const gr = g.createRadialGradient(cx, cy, R * 0.82, cx, cy, R);
    gr.addColorStop(0, 'rgba(0,0,0,1)'); gr.addColorStop(0.9, 'rgba(0,0,0,0.75)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = gr;
    g.beginPath(); g.arc(cx, cy, R, 0, Math.PI * 2); g.fill();
    g.globalCompositeOperation = 'source-over';
    // faint coloured fringe at the lens edge
    g.strokeStyle = 'rgba(120,160,255,0.12)'; g.lineWidth = 3;
    g.beginPath(); g.arc(cx, cy, R - 2, 0, Math.PI * 2); g.stroke();
    g.strokeStyle = 'rgba(255,170,90,0.08)'; g.lineWidth = 2;
    g.beginPath(); g.arc(cx, cy, R - 5, 0, Math.PI * 2); g.stroke();
    this.reticle.width = w * dpr; this.reticle.height = h * dpr;
    this.reticle.style.width = w + 'px'; this.reticle.style.height = h + 'px';
    this.lastReticle = '';
  }

  /** First-focal-plane mil-dot reticle: marks stay true milliradians at any zoom. */
  drawReticle(fovV) {
    const key = fovV.toFixed(5) + this.w + 'x' + this.h;
    if (key === this.lastReticle) return;
    this.lastReticle = key;
    const { w, h, dpr, R } = this, g = this.reticle.getContext('2d');
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, w, h);
    const cx = w / 2, cy = h / 2;
    const mil = (h / 2) / Math.tan(fovV / 2) * 0.001;
    g.fillStyle = g.strokeStyle = 'rgba(8,8,8,0.92)';
    // thick posts
    const post = Math.max(3, mil * 0.35), gap = Math.min(R * 0.55, mil * 6);
    g.fillRect(cx - R, cy - post / 2, R - gap, post);
    g.fillRect(cx + gap, cy - post / 2, R - gap, post);
    g.fillRect(cx - post / 2, cy + gap, post, R - gap);
    g.fillRect(cx - post / 2, cy - R, post, R - gap);
    // fine crosshair
    g.lineWidth = 1.2;
    g.beginPath(); g.moveTo(cx - gap, cy); g.lineTo(cx + gap, cy); g.moveTo(cx, cy - gap); g.lineTo(cx, cy + gap); g.stroke();
    // mil dots and labels
    const r = Math.max(1.6, mil * 0.075);
    g.font = '11px ui-monospace, Menlo, monospace';
    g.textAlign = 'left'; g.textBaseline = 'middle';
    for (let i = 1; i <= 5; i++) {
      for (const [x, y] of [[cx + i * mil, cy], [cx - i * mil, cy], [cx, cy + i * mil], [cx, cy - i * mil]]) {
        if (Math.hypot(x - cx, y - cy) > gap) continue;
        g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
      }
      const hy = cy + (i - 0.5) * mil;
      if (i * mil < gap) { g.fillRect(cx - mil * 0.18, hy - 0.5, mil * 0.36, 1); }
      if (i % 2 === 0 && i * mil < gap) g.fillText(String(i), cx + mil * 0.35, cy + i * mil);
    }
    // illuminated centre
    g.fillStyle = 'rgba(255,40,30,0.9)';
    g.beginPath(); g.arc(cx, cy, Math.max(1.2, r * 0.7), 0, Math.PI * 2); g.fill();
  }

  setScope(visible, { fovV, zoom, parallaxX = 0, parallaxY = 0 } = {}) {
    if (visible !== this.scopeVisible) {
      this.scopeVisible = visible;
      this.root.classList.toggle('scoped', visible);
    }
    if (!visible) return;
    this.drawReticle(fovV);
    this.zoomEl.textContent = zoom + '×';
    this.mask.style.transform = `translate(${-this.w / 2 + parallaxX}px, ${-this.h / 2 + parallaxY}px)`;
  }

  setRange(m) { this.range.textContent = m > 0 ? `${m.toFixed(0)} m` : '--- m'; }
  setBreath(v, holding) { this.breathBar.style.width = (v * 100).toFixed(1) + '%'; this.breathWrap.classList.toggle('holding', holding); }
  setAmmo(mag, chambered, busy) {
    let s = '';
    for (let i = 0; i < 5; i++) s += `<i class="${i < mag ? 'full' : ''}"></i>`;
    this.ammoEl.innerHTML = `<div class="rounds">${s}</div><span>${busy ? '上膛中…' : chambered ? '已上膛' : mag ? '拉栓' : '按 R 装弹'}</span>`;
  }
  setHealth(h) { this.healthBar.style.width = Math.max(0, h) + '%'; this.healthWrap.classList.toggle('low', h < 35); }
  setWave(n, wolves, soldiers) { this.waveEl.innerHTML = n ? `第 <b>${n}</b> 波 <span>· 狼 ${wolves} · 日军 ${soldiers}</span>` : '<span>敌人即将出现…</span>'; }
  setScore(s, kills) { this.scoreEl.innerHTML = `<b>${s.toLocaleString()}</b><span>击杀 ${kills}</span>`; }
  setHint(t) { this.hint.textContent = t || ''; this.hint.style.opacity = t ? 1 : 0; }

  hitMarker(kill) {
    this.hit.className = 'hitmarker ' + (kill ? 'kill' : 'hit');
    void this.hit.offsetWidth;
    this.hit.classList.add('show');
  }

  feed(text, cls = '') {
    const e = el('div', 'item ' + cls, this.feedEl, text);
    setTimeout(() => e.classList.add('out'), 3200);
    setTimeout(() => e.remove(), 4000);
    while (this.feedEl.children.length > 5) this.feedEl.firstChild.remove();
  }

  showBanner(title, sub = '', ms = 2600) {
    this.banner.innerHTML = `<h3>${title}</h3>${sub ? `<p>${sub}</p>` : ''}`;
    this.banner.classList.remove('show');
    void this.banner.offsetWidth;
    this.banner.classList.add('show');
    clearTimeout(this._bt);
    this._bt = setTimeout(() => this.banner.classList.remove('show'), ms);
  }

  flashDamage(k = 1) {
    this.damage.style.transition = 'none';
    this.damage.style.opacity = String(Math.min(1, 0.35 + k * 0.5));
    void this.damage.offsetWidth;
    this.damage.style.transition = 'opacity 0.9s ease-out';
    this.damage.style.opacity = '0';
  }

  letterbox(on) { this.root.classList.toggle('cinema', on); }
  playing(on) { this.root.classList.toggle('playing', on); }

  showTitle(best, onStart) {
    this.title.innerHTML = `
      <div class="card">
        <div class="kicker">LONE BUNKER · SNOW NIGHT</div>
        <h1>孤堡<span>·</span>雪夜狙狼</h1>
        <p class="story">暴风雪切断了补给线。你守着林边最后一座碉堡，<br>饥饿的狼群和日军正从黑暗的林线里走出来。</p>
        <div class="keys">
          <div><kbd>鼠标</kbd>瞄准</div><div><kbd>右键</kbd>开镜</div><div><kbd>左键</kbd>射击</div>
          <div><kbd>滚轮</kbd>倍率 4/8/16×</div><div><kbd>Shift</kbd>屏息稳枪</div><div><kbd>R</kbd>装弹</div>
        </div>
        <p class="tip">子弹有下坠和飞行时间：远距离要抬高瞄准点，移动目标要提前量。镜内刻度为密位（mil），1 mil 在 100 米处约 10 厘米。</p>
        <button class="start">进入碉堡</button>
        ${best ? `<div class="best">最高分 ${best.toLocaleString()}</div>` : ''}
      </div>`;
    this.title.style.display = '';
    this.title.querySelector('.start').onclick = (e) => { e.stopPropagation(); onStart(); };
  }
  hideTitle() { this.title.style.display = 'none'; }

  showGameOver(stats, onRestart) {
    const acc = stats.shots ? Math.round((stats.hits / stats.shots) * 100) : 0;
    this.over.innerHTML = `
      <div class="card">
        <div class="kicker">THE BUNKER HAS FALLEN</div>
        <h1>碉堡失守</h1>
        <div class="stats">
          <div><b>${stats.score.toLocaleString()}</b><span>得分${stats.newBest ? ' · 新纪录' : ''}</span></div>
          <div><b>${stats.wave}</b><span>坚持波次</span></div>
          <div><b>${stats.kills}</b><span>击杀</span></div>
          <div><b>${stats.headshots}</b><span>爆头</span></div>
          <div><b>${acc}%</b><span>命中率</span></div>
          <div><b>${stats.longest.toFixed(0)} m</b><span>最远击杀</span></div>
        </div>
        <button class="start">再守一夜</button>
      </div>`;
    this.over.style.display = 'grid';
    this.over.querySelector('.start').onclick = (e) => { e.stopPropagation(); onRestart(); };
  }
  hideGameOver() { this.over.style.display = 'none'; }
  showPause(on) { this.pause.style.display = on ? '' : 'none'; }
}
