export const ROLES = ['BAT', 'WK', 'AR', 'BOWL'];
export const MEGA_SLABS = [18, 14, 11, 18, 14, 4];

export const fix = (x) => Math.round((Number(x) || 0) * 100) / 100;
export const cr = (x) => `₹${fix(x).toFixed(fix(x) % 1 === 0 ? 0 : 2)} cr`;
export const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  })[c]);

export function computeOverall(p) {
  const bat = p.bat ?? 60;
  const bowl = p.bowl ?? 30;
  const field = p.field ?? 70;
  const wk = p.wk ?? 20;
  const form = p.form ?? 72;
  const exp = p.exp ?? 68;
  let score;
  if (p.role === 'BAT') {
    score = bat * 0.62 + form * 0.16 + exp * 0.12 + field * 0.1;
  } else if (p.role === 'WK') {
    score = bat * 0.48 + wk * 0.2 + form * 0.14 + exp * 0.1 + field * 0.08;
  } else if (p.role === 'AR') {
    score = bat * 0.36 + bowl * 0.34 + form * 0.12 + field * 0.09 + exp * 0.09;
  } else {
    score = bowl * 0.62 + form * 0.16 + exp * 0.12 + field * 0.1;
  }
  return Math.max(55, Math.min(98, Math.round(score)));
}

export function getTier(rt) {
  if (rt >= 90) return { label: 'Elite', cls: 'tier-elite' };
  if (rt >= 85) return { label: 'World Class', cls: 'tier-world' };
  if (rt >= 80) return { label: 'Star', cls: 'tier-star' };
  if (rt >= 72) return { label: 'Good', cls: 'tier-good' };
  return { label: 'Rising', cls: 'tier-rising' };
}

export function getAuctionSet(p) {
  if (p.rating >= 90) return 'Marquee';
  if (p.rating >= 82 && !p.overseas) return 'Capped Indian Stars';
  if (p.rating >= 82 && p.overseas) return 'Capped Overseas Stars';
  if (p.capped) return 'Capped Pool';
  return 'Uncapped & Rising';
}

export function basePrice(p) {
  if (p.rating >= 88) return 2;
  if (p.rating >= 82) return 1.5;
  if (p.rating >= 75) return 1;
  if (p.capped) return 0.5;
  return 0.3;
}

export function fairSalary(p) {
  // Exponential curve so elite players feel genuinely expensive
  const d = Math.max(0, p.rating - 58);
  return fix(Math.max(0.3, (d * d) / 48));
}

export function bidStep(bid) {
  if (bid < 1) return 0.1;
  if (bid < 2) return 0.2;
  if (bid < 5) return 0.25;
  if (bid < 10) return 0.5;
  return 0.5;
}

export function shuffle(arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export function roomCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = '';
  for (let i = 0; i < 6; i++) out += chars[Math.floor(Math.random() * chars.length)];
  return out;
}

const EMBLEM_ICONS = {
  CSK: `<path d="M22 23 l4-6 6 4 6-4 4 6-2 7H24z" fill="#fff3b0" stroke="#7a5200" stroke-width="1.2"/><circle cx="32" cy="30" r="2.2" fill="#7a5200"/>`,
  DC: `<path d="M20 29 l6-9 6 5 6-5 6 9-4 5H24z" fill="#fff" opacity="0.92"/><circle cx="32" cy="24" r="3" fill="#ff3b47"/>`,
  GT: `<polygon points="35,14 23,31 31,31 28,44 42,26 33,26" fill="#f5d77a" stroke="#fff" stroke-width="1"/>`,
  KKR: `<path d="M24 28 l-2-9 6 3 4-7 4 7 6-3-2 9-8 4z" fill="#f7dc7e" stroke="#2d134e" stroke-width="1.2"/>`,
  LSG: `<path d="M16 26 c7-2 11-7 16-11 5 4 9 9 16 11-5 2-9 4-16 8-7-4-11-6-16-8z" fill="#fff" opacity="0.92"/><circle cx="32" cy="24" r="4" fill="#ff8f3f"/>`,
  MI: `<circle cx="32" cy="25" r="8" fill="none" stroke="#ffd85d" stroke-width="2.4"/><path d="M32 14v22M21 25h22M24 17l16 16M40 17L24 33" stroke="#ffd85d" stroke-width="1.6"/>`,
  PBKS: `<path d="M21 27 c2-9 7-13 11-14 4 1 9 5 11 14 l-4 3-7-5-7 5z" fill="#ffd85d" stroke="#7d091c" stroke-width="1.2"/>`,
  RR: `<path d="M19 29 l3-10 6 5 4-8 4 8 6-5 3 10z" fill="#ffd85d" stroke="#fff" stroke-width="1"/>`,
  RCB: `<path d="M23 26 l3-9 6 4 6-4 3 9-9 6z" fill="#f5c542" stroke="#1a1200" stroke-width="1"/><path d="M28 19l4-4 4 4" fill="none" stroke="#f5c542" stroke-width="2"/>`,
  SRH: `<path d="M16 29 a16 16 0 0 1 32 0z" fill="#ffcb45"/><path d="M32 10v6M20 14l4 4M44 14l-4 4M14 23h5M45 23h5" stroke="#fff3b0" stroke-width="2" stroke-linecap="round"/>`,
};

export function crestSVG(team, size = 38) {
  const id = esc(team?.id || 'IPL');
  const c1 = esc(team?.color || '#334155');
  const c2 = esc(team?.color2 || '#0f172a');
  const txt = esc(team?.text || '#ffffff');
  const gid = `g-${id}-${size}-${Math.floor(Math.random() * 10000)}`;
  const icon = EMBLEM_ICONS[id] || '';
  return `<svg class="crest" width="${size}" height="${size}" viewBox="0 0 64 64" aria-hidden="true">
    <defs>
      <linearGradient id="${gid}" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="${c1}"/>
        <stop offset="100%" stop-color="${c2}"/>
      </linearGradient>
    </defs>
    <path d="M32 3 L57 12 V32 C57 47 46 57 32 61 C18 57 7 47 7 32 V12 Z" fill="url(#${gid})" stroke="rgba(255,255,255,0.78)" stroke-width="2.4"/>
    <path d="M32 8 L52 15.5 V31.5 C52 43.5 43 51.5 32 55 C21 51.5 12 43.5 12 31.5 V15.5 Z" fill="rgba(0,0,0,0.16)" stroke="rgba(255,255,255,0.28)" stroke-width="1.2"/>
    <g transform="translate(0,-1) scale(1)">${icon}</g>
    <text x="32" y="47" text-anchor="middle" fill="${txt}" font-family="Barlow Condensed, sans-serif" font-weight="800" font-size="${id.length > 3 ? 13.5 : 15.5}" letter-spacing="0.8">${id}</text>
  </svg>`;
}

export function teamBadge(team, size = 28) {
  return `<span class="team-chip">${crestSVG(team, size)}<span>${esc(team?.short || team?.id || '')}</span></span>`;
}

export const emptyStats = () => ({ matches: 0, runs: 0, balls: 0, fours: 0, sixes: 0, hs: 0, fifties: 0, hundreds: 0, wickets: 0, ballsBowled: 0, runsConceded: 0 });

export const STADIUMS = {
  CSK: { name: 'MA Chidambaram Stadium, Chennai', pitch: 'Spin / Balanced', runMult: 0.94, wkMult: 1.07 },
  DC: { name: 'Arun Jaitley Stadium, Delhi', pitch: 'Batting Friendly', runMult: 1.06, wkMult: 0.98 },
  GT: { name: 'Narendra Modi Stadium, Ahmedabad', pitch: 'Balanced', runMult: 1.01, wkMult: 1.0 },
  KKR: { name: 'Eden Gardens, Kolkata', pitch: 'Batting Friendly', runMult: 1.05, wkMult: 1.01 },
  LSG: { name: 'Ekana Cricket Stadium, Lucknow', pitch: 'Bowler Friendly', runMult: 0.91, wkMult: 1.1 },
  MI: { name: 'Wankhede Stadium, Mumbai', pitch: 'Batting Friendly', runMult: 1.07, wkMult: 0.97 },
  PBKS: { name: 'Mullanpur Stadium, Chandigarh', pitch: 'Balanced / Pace', runMult: 1.0, wkMult: 1.04 },
  RR: { name: 'Sawai Mansingh Stadium, Jaipur', pitch: 'Balanced', runMult: 0.98, wkMult: 1.01 },
  RCB: { name: 'M. Chinnaswamy Stadium, Bengaluru', pitch: 'High Scoring', runMult: 1.12, wkMult: 0.95 },
  SRH: { name: 'Rajiv Gandhi Stadium, Hyderabad', pitch: 'Batting Friendly', runMult: 1.08, wkMult: 0.97 },
};

export function hydratePlayer(raw, idx = 0) {
  const p = {
    id: raw.id || `p_${idx}_${String(raw.name).toLowerCase().replace(/[^a-z0-9]+/g, '_')}`,
    name: String(raw.name).trim(),
    team: String(raw.team || '').trim().toUpperCase(),
    role: ROLES.includes(raw.role) ? raw.role : 'BAT',
    country: raw.country || (raw.overseas ? 'Overseas' : 'India'),
    overseas: raw.overseas ? 1 : 0,
    capped: raw.capped === undefined ? (raw.rating >= 74 ? 1 : 0) : (raw.capped ? 1 : 0),
    age: Number(raw.age) || 25,
    bat: Number(raw.bat) || 55,
    bowl: Number(raw.bowl) || 25,
    field: Number(raw.field) || 72,
    wk: Number(raw.wk) || (raw.role === 'WK' ? 78 : 15),
    form: Number(raw.form) || 74,
    exp: Number(raw.exp) || 70,
    stats: raw.stats || emptyStats(),
    career: raw.career || emptyStats(),
  };
  p.rating = raw.rating ? Math.round(Number(raw.rating)) : computeOverall(p);
  return p;
}

export function resetPlayerStats(p) {
  p.stats = emptyStats();
  if (!p.career) p.career = emptyStats();
  return p;
}

export function parseCustomCSV(text) {
  const lines = text
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith('#'));
  const parsed = lines.map((line, i) => {
    const [name, team, role, overseas, rating] = line.split(',').map((x) => (x ?? '').trim());
    const rt = Number(rating);
    if (!name || !ROLES.includes(role?.toUpperCase()) || !(rt >= 40 && rt <= 99)) return null;
    const r = role.toUpperCase();
    return hydratePlayer(
      {
        id: `custom_${i}`,
        name,
        team: (team || '').toUpperCase(),
        role: r,
        overseas: overseas === '1' || overseas?.toLowerCase() === 'true' ? 1 : 0,
        capped: rt >= 75 ? 1 : 0,
        rating: rt,
        bat: r === 'BOWL' ? Math.max(25, rt - 35) : rt,
        bowl: r === 'BAT' || r === 'WK' ? Math.max(15, rt - 50) : rt,
        wk: r === 'WK' ? rt : 15,
        field: Math.min(95, Math.max(60, rt - 4)),
        form: rt,
        exp: Math.min(95, Math.max(55, rt - 3)),
      },
      i
    );
  });
  if (parsed.some((x) => !x) || parsed.length < 180) {
    return { ok: false, error: 'Need at least 180 valid lines: name,team,BAT/BOWL/AR/WK,overseas(1/0),rating(40-99)' };
  }
  return { ok: true, players: parsed };
}
