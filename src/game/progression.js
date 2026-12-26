// Weapon arsenal, coins, tasks and persistence (localStorage).
// Unlock loop: kills / headshots / cleared waves earn coins and complete tasks;
// coins buy better rifles. The "recharge" button is a demo only — no real payment.

export const WEAPONS = [
  {
    id: 'mosin', name: '莫辛纳甘', price: 0,
    desc: '碉堡里的老伙计，均衡可靠。',
    damage: 1.0, boltTime: 1.05, mag: 5, zooms: [4, 8, 16], velocity: 820, sway: 1.0,
  },
  {
    id: 'kar98k', name: 'Kar98K', price: 300,
    desc: '拉栓更快，镜子更亮，弹道更平。',
    damage: 1.15, boltTime: 0.88, mag: 5, zooms: [6, 12, 20], velocity: 865, sway: 0.9,
  },
  {
    id: 'awm', name: 'AWM', price: 800,
    desc: '重型狙击枪，一发入魂，远距离下坠极小。',
    damage: 2.0, boltTime: 1.3, mag: 5, zooms: [8, 16, 24], velocity: 945, sway: 1.1,
  },
  {
    id: 'svd', name: 'SVD 半自动', price: 1500,
    desc: '半自动连发，10 发弹匣，狼群逼近时的救命稻草。',
    damage: 1.1, boltTime: 0.34, mag: 10, zooms: [4, 8, 12], velocity: 830, sway: 0.85,
  },
];

export const TASKS = [
  { id: 'kill10', name: '累计击杀 10', stat: 'kills', goal: 10, reward: 100 },
  { id: 'kill50', name: '累计击杀 50', stat: 'kills', goal: 50, reward: 400 },
  { id: 'kill150', name: '累计击杀 150', stat: 'kills', goal: 150, reward: 1000 },
  { id: 'head5', name: '累计爆头 5', stat: 'headshots', goal: 5, reward: 200 },
  { id: 'head20', name: '累计爆头 20', stat: 'headshots', goal: 20, reward: 600 },
  { id: 'wave3', name: '打到第 3 波', stat: 'wave', goal: 3, reward: 300 },
  { id: 'wave5', name: '打到第 5 波', stat: 'wave', goal: 5, reward: 800 },
  { id: 'long3', name: '150 米外击杀 3 次', stat: 'longshots', goal: 3, reward: 500 },
  { id: 'pk1', name: '赢下 1 场 PK', stat: 'pkWins', goal: 1, reward: 400 },
];

const KEY = 'sniperwolf.profile.v1';

export function loadProfile() {
  let p = {};
  try { p = JSON.parse(localStorage.getItem(KEY) || '{}'); } catch { p = {}; }
  return {
    coins: Number(p.coins) || 0,
    owned: Array.isArray(p.owned) && p.owned.length ? p.owned : ['mosin'],
    equipped: WEAPONS.some((w) => w.id === p.equipped) ? p.equipped : 'mosin',
    claimed: Array.isArray(p.claimed) ? p.claimed : [],
    stats: { kills: 0, headshots: 0, wave: 0, longshots: 0, pkWins: 0, ...(p.stats || {}) },
  };
}

export function saveProfile(p) {
  try { localStorage.setItem(KEY, JSON.stringify(p)); } catch { /* private mode */ }
}

export const weaponById = (id) => WEAPONS.find((w) => w.id === id) || WEAPONS[0];

/** Auto-claim any newly completed tasks. Returns list of {task} just claimed. */
export function claimTasks(profile) {
  const done = [];
  for (const t of TASKS) {
    if (profile.claimed.includes(t.id)) continue;
    if ((profile.stats[t.stat] || 0) >= t.goal) {
      profile.claimed.push(t.id);
      profile.coins += t.reward;
      done.push(t);
    }
  }
  if (done.length) saveProfile(profile);
  return done;
}
