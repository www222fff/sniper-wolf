// DOM heads-up display and scope overlay.

const el = (tag, cls, parent, html) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (html != null) e.innerHTML = html;
  (parent || document.body).appendChild(e);
  return e;
};
const MASK_PAD = 72;

export class HUD {
  constructor({ dprCap = 2 } = {}) {
    this.dprCap = dprCap;
    this.cache = {};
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
    this.pkEl = el('div', 'pk-bar', root);
    this.pkEl.style.display = 'none';
    this.armory = el('div', 'screen armory', root);
    this.armory.style.display = 'none';

    this.title = el('div', 'screen title', root);
    this.over = el('div', 'screen over', root);
    this.controls = el('div', 'touch-controls', root, `
      <button data-action="pause" aria-label="暂停">Ⅱ</button>
      <button data-action="skip">跳过回放</button>
      <div class="touch-left">
        <button data-action="fire">开火</button>
        <div class="stick" role="group" aria-label="移动摇杆"><i></i></div>
      </div>
      <button data-action="scope" aria-label="按住开镜，拖动瞄准" aria-pressed="false">开镜</button>
      <button data-action="breath" aria-pressed="false">屏息</button>`);
    this.pause = el('div', 'screen pause', root, '<div class="card"><h2>已暂停</h2><button class="start">继续</button><button class="start mute" aria-pressed="false">静音</button></div>');
    this.pause.style.display = 'none';

    this.scopeVisible = false;
    this.lastReticle = '';
    this.resize();
    addEventListener('resize', () => this.resize());
  }

  resize() {
    const w = innerWidth, h = innerHeight, dpr = Math.min(devicePixelRatio, this.dprCap);
    this.w = w; this.h = h; this.dpr = dpr;
    this.R = Math.min(w, h) * 0.47;
    // Pad by the maximum parallax instead of allocating four viewport areas.
    const m = this.mask;
    const mw = w + MASK_PAD * 2, mh = h + MASK_PAD * 2;
    m.width = mw * dpr; m.height = mh * dpr;
    m.style.width = mw + 'px'; m.style.height = mh + 'px';
    const g = m.getContext('2d');
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.fillStyle = '#000';
    g.fillRect(0, 0, mw, mh);
    const cx = mw / 2, cy = mh / 2, R = this.R;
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
    // fine crosshair — illuminated red so it never blends into the snow
    g.strokeStyle = 'rgba(255,45,32,0.95)';
    g.shadowColor = 'rgba(255,30,20,0.8)'; g.shadowBlur = 4;
    g.lineWidth = 1.6;
    g.beginPath(); g.moveTo(cx - gap, cy); g.lineTo(cx + gap, cy); g.moveTo(cx, cy - gap); g.lineTo(cx, cy + gap); g.stroke();
    // mil dots and labels (red)
    g.fillStyle = 'rgba(255,45,32,0.95)';
    const r = Math.max(1.8, mil * 0.085);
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
    // illuminated centre: bright red dot with a thin ring, visible on white snow
    g.shadowColor = 'rgba(255,30,20,0.95)'; g.shadowBlur = 8;
    g.fillStyle = 'rgba(255,35,25,1)';
    g.beginPath(); g.arc(cx, cy, Math.max(2.2, r * 0.95), 0, Math.PI * 2); g.fill();
    g.shadowBlur = 0;
    g.strokeStyle = 'rgba(255,60,45,0.85)'; g.lineWidth = 1.2;
    g.beginPath(); g.arc(cx, cy, Math.max(5, r * 2.4), 0, Math.PI * 2); g.stroke();
  }

  setScope(visible, { fovV, zoom, parallaxX = 0, parallaxY = 0 } = {}) {
    if (visible !== this.scopeVisible) {
      this.scopeVisible = visible;
      this.root.classList.toggle('scoped', visible);
    }
    if (!visible) return;
    this.drawReticle(fovV);
    if (this.changed('zoom', zoom)) this.zoomEl.textContent = zoom + '×';
    const offset = (v) => -MASK_PAD + Math.max(-MASK_PAD, Math.min(MASK_PAD, v));
    this.mask.style.transform = `translate(${offset(parallaxX)}px, ${offset(parallaxY)}px)`;
  }

  changed(key, value) {
    if (this.cache[key] === value) return false;
    this.cache[key] = value;
    return true;
  }
  setRange(m) {
    const text = m > 0 ? `${m.toFixed(0)} m` : '--- m';
    if (this.changed('range', text)) this.range.textContent = text;
  }
  setBreath(v, holding) {
    const pct = (v * 100).toFixed(1);
    if (this.changed('breath', pct)) this.breathBar.style.width = pct + '%';
    this.breathWrap.classList.toggle('holding', holding);
  }
  setAmmo(mag, chambered, busy, capacity = 5) {
    if (!this.changed('ammo', `${mag}:${chambered}:${busy}:${this.touch}:${capacity}`)) return;
    if (this.touch) {
      this.ammoEl.innerHTML = `<span class="ammo-infinity">∞</span><span>${busy || !chambered ? '拉栓中…' : '已上膛'}</span>`;
      return;
    }
    let s = '';
    for (let i = 0; i < capacity; i++) s += `<i class="${i < mag ? 'full' : ''}"></i>`;
    this.ammoEl.innerHTML = `<div class="rounds">${s}</div><span>${busy ? '上膛中…' : chambered ? '已上膛' : mag ? '拉栓' : '按 R 装弹'}</span>`;
  }
  setHealth(h) {
    if (!this.changed('health', h)) return;
    this.healthBar.style.width = Math.max(0, h) + '%';
    this.healthWrap.classList.toggle('low', h < 35);
  }
  setWave(n, wolves, soldiers) {
    if (this.changed('wave', `${n}:${wolves}:${soldiers}`)) this.waveEl.innerHTML = n ? `第 <b>${n}</b> 波 <span>· 狼 ${wolves} · 日军 ${soldiers}</span>` : '<span>敌人即将出现…</span>';
  }
  setScore(s, kills) {
    if (this.changed('score', `${s}:${kills}`)) this.scoreEl.innerHTML = `<b>${s.toLocaleString()}</b><span>击杀 ${kills}</span>`;
  }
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
  setTouch(on) { this.touch = on; document.body.classList.toggle('touch-game', on); }
  setMuted(on) {
    const button = this.pause.querySelector('.mute');
    button.textContent = on ? '取消静音' : '静音';
    button.setAttribute('aria-pressed', on);
  }
  touchState(scoped, breath) {
    const buttons = this.controls;
    const scope = buttons.querySelector('[data-action="scope"]');
    scope.setAttribute('aria-pressed', scoped);
    buttons.querySelector('[data-action="breath"]').setAttribute('aria-pressed', breath);
  }

  showTitle(best, onStart, opts = {}) {
    this.title.innerHTML = `
      <div class="card">
        <div class="kicker">LONE BUNKER · SNOW NIGHT</div>
        <h1>孤堡<span>·</span>雪夜狙狼</h1>
        <p class="story">暴风雪切断了补给线。你守着林边最后一座碉堡，<br>饥饿的狼群和日军正从黑暗的林线里走出来。</p>
        <div class="keys desktop-keys">
          <div><kbd>鼠标</kbd>瞄准</div><div><kbd>右键</kbd>开镜</div><div><kbd>左键</kbd>射击</div>
          <div><kbd>滚轮</kbd>倍率 4/8/16×</div><div><kbd>Shift</kbd>屏息稳枪</div><div><kbd>R</kbd>装弹</div>
        </div>
        <div class="keys touch-keys">
          <div><kbd>左摇杆</kbd>移动</div><div><kbd>右滑</kbd>瞄准</div><div><kbd>按住</kbd>开镜</div>
          <div><kbd>开镜</kbd>固定 8×</div><div><kbd>开火</kbd>射击</div><div><kbd>∞</kbd>无限弹药</div>
        </div>
        <p class="tip">子弹有下坠和飞行时间：远距离要抬高瞄准点，移动目标要提前量。镜内刻度为密位（mil），1 mil 在 100 米处约 10 厘米。</p>
        <button class="start">进入碉堡</button>
        <div class="menu-row">
          <button class="start alt pk-btn">PK 模式 · 人机对决</button>
          <button class="start alt armory-btn">枪械库</button>
        </div>
        <div class="best">🪙 金币 ${opts.coins ?? 0} · 当前武器 ${opts.weaponName || '莫辛纳甘'}${best ? ` · 最高分 ${best.toLocaleString()}` : ''}</div>
      </div>`;
    this.title.style.display = '';
    const start = this.title.querySelector('.start');
    let pointerType;
    start.onpointerdown = (e) => { pointerType = e.pointerType; };
    start.onclick = (e) => { e.stopPropagation(); onStart(e.detail ? pointerType : undefined, 'normal'); };
    const pkBtn = this.title.querySelector('.pk-btn');
    pkBtn.onpointerdown = (e) => { pointerType = e.pointerType; };
    pkBtn.onclick = (e) => { e.stopPropagation(); onStart(e.detail ? pointerType : undefined, 'pk'); };
    this.title.querySelector('.armory-btn').onclick = (e) => { e.stopPropagation(); opts.onArmory?.(); };
  }
  hideTitle() { this.title.style.display = 'none'; }

  showGameOver(stats, onRestart, opts = {}) {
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
        ${stats.pk ? `<p class="story">${stats.pk}</p>` : ''}
        <button class="start">再守一夜</button>
        <div class="menu-row">
          <button class="start alt pk-btn">再来一场 PK</button>
          <button class="start alt armory-btn">枪械库</button>
        </div>
        <div class="best">🪙 金币 ${opts.coins ?? 0}</div>
      </div>`;
    this.over.style.display = 'grid';
    this.over.querySelector('.start').onclick = (e) => { e.stopPropagation(); onRestart(undefined, 'normal'); };
    this.over.querySelector('.pk-btn').onclick = (e) => { e.stopPropagation(); onRestart(undefined, 'pk'); };
    this.over.querySelector('.armory-btn').onclick = (e) => { e.stopPropagation(); opts.onArmory?.(); };
  }
  hideGameOver() { this.over.style.display = 'none'; }
  showPause(on) {
    this.pause.style.display = on ? '' : 'none';
    this.root.classList.toggle('paused', on);
  }

  // ---------------------------------------------------------------- PK
  showPK(on) { this.pkEl.style.display = on ? '' : 'none'; this._pkCache = ''; }
  setPK({ timeLeft, myScore, myKills, aiScore, aiKills }) {
    const t = Math.max(0, Math.ceil(timeLeft));
    const key = `${t}:${myScore}:${aiScore}`;
    if (this._pkCache === key) return;
    this._pkCache = key;
    const lead = myScore === aiScore ? '平局' : myScore > aiScore ? '你领先' : '对手领先';
    this.pkEl.innerHTML = `<span class="pk-me">你 <b>${myScore}</b> · 击杀 ${myKills}</span>` +
      `<span class="pk-time">${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}<small>${lead}</small></span>` +
      `<span class="pk-ai">AI 狙击手 <b>${aiScore}</b> · 击杀 ${aiKills}</span>`;
  }

  // ---------------------------------------------------------------- armory
  showArmory(profile, weapons, tasks, handlers) {
    const stars = (v, max) => '●'.repeat(Math.max(1, Math.round(v / max * 5))) + '○'.repeat(5 - Math.max(1, Math.round(v / max * 5)));
    const cards = weapons.map((w) => {
      const owned = profile.owned.includes(w.id);
      const equipped = profile.equipped === w.id;
      const afford = profile.coins >= w.price;
      const btn = equipped ? '<button class="start alt" disabled>使用中</button>'
        : owned ? `<button class="start alt" data-equip="${w.id}">装备</button>`
        : `<button class="start alt" data-buy="${w.id}" ${afford ? '' : 'disabled'}>🪙 ${w.price} 解锁</button>`;
      return `<div class="gun ${equipped ? 'equipped' : ''}">
        <h4>${w.name}</h4><p>${w.desc}</p>
        <div class="gun-stats">
          <span>伤害 ${stars(w.damage, 2)}</span><span>射速 ${stars(1.4 - w.boltTime, 1.1)}</span>
          <span>弹匣 ${w.mag} 发</span><span>倍镜 ${w.zooms.join('/') }×</span>
          <span>初速 ${w.velocity} m/s</span>
        </div>${btn}</div>`;
    }).join('');
    const taskRows = tasks.map((t) => {
      const cur = Math.min(profile.stats[t.stat] || 0, t.goal);
      const done = profile.claimed.includes(t.id);
      return `<div class="task ${done ? 'done' : ''}"><span>${done ? '✅' : '🎯'} ${t.name}</span><span>${cur}/${t.goal} · 奖励 🪙${t.reward}</span></div>`;
    }).join('');
    this.armory.innerHTML = `<div class="card armory-card">
      <div class="kicker">ARSENAL</div><h2>枪械库</h2>
      <div class="best">🪙 金币 ${profile.coins} · 击杀 +10 · 爆头额外 +15 · 过波次有奖励</div>
      <div class="guns">${cards}</div>
      <h3 class="armory-sub">任务</h3><div class="tasks">${taskRows}</div>
      <div class="menu-row">
        <button class="start alt demo-pay">演示充值 +500 金币（不真付）</button>
        <button class="start close-armory">返回</button>
      </div>
      <p class="tip">演示充值仅供体验解锁流程，不接真实支付。</p>
    </div>`;
    this.armory.style.display = 'grid';
    this.armory.querySelector('.close-armory').onclick = (e) => { e.stopPropagation(); this.hideArmory(); handlers.onClose?.(); };
    this.armory.querySelector('.demo-pay').onclick = (e) => { e.stopPropagation(); handlers.onDemoRecharge(); };
    this.armory.querySelectorAll('[data-buy]').forEach((b) => b.onclick = (e) => { e.stopPropagation(); handlers.onBuy(b.dataset.buy); });
    this.armory.querySelectorAll('[data-equip]').forEach((b) => b.onclick = (e) => { e.stopPropagation(); handlers.onEquip(b.dataset.equip); });
  }
  hideArmory() { this.armory.style.display = 'none'; }
}
