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

export function crestSVG(team, size = 38) {
  const id = esc(team?.id || 'IPL');
  const c1 = esc(team?.color || '#334155');
  const c2 = esc(team?.color2 || '#0f172a');
  const txt = esc(team?.text || '#ffffff');
  return `<svg class="crest" width="${size}" height="${size}" viewBox="0 0 64 64" aria-hidden="true">
    <defs>
      <linearGradient id="g-${id}-${size}" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="${c1}"/>
        <stop offset="100%" stop-color="${c2}"/>
      </linearGradient>
    </defs>
    <path d="M32 4 L56 14 V33 C56 47 45 56 32 60 C19 56 8 47 8 33 V14 Z" fill="url(#g-${id}-${size})" stroke="rgba(255,255,255,0.65)" stroke-width="2.5"/>
    <path d="M32 10 L50 18 V32 C50 43 42 50 32 54 C22 50 14 43 14 32 V18 Z" fill="none" stroke="rgba(255,255,255,0.22)" stroke-width="1.2"/>
    <text x="32" y="39" text-anchor="middle" fill="${txt}" font-family="Barlow Condensed, sans-serif" font-weight="800" font-size="${id.length > 3 ? 16 : 19}" letter-spacing="0.5">${id}</text>
  </svg>`;
}

export function teamBadge(team, size = 28) {
  return `<span class="team-chip">${crestSVG(team, size)}<span>${esc(team?.short || team?.id || '')}</span></span>`;
}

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
    stats: raw.stats || { matches: 0, runs: 0, balls: 0, fours: 0, sixes: 0, hs: 0, fifties: 0, hundreds: 0, wickets: 0, ballsBowled: 0, runsConceded: 0 },
  };
  p.rating = raw.rating ? Math.round(Number(raw.rating)) : computeOverall(p);
  return p;
}

export function resetPlayerStats(p) {
  p.stats = { matches: 0, runs: 0, balls: 0, fours: 0, sixes: 0, hs: 0, fifties: 0, hundreds: 0, wickets: 0, ballsBowled: 0, runsConceded: 0 };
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
