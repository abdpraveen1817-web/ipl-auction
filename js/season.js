import { STADIUMS, emptyStats, fix, resetPlayerStats, shuffle } from './utils.js';

export function buildAutoXI(team) {
  const sorted = [...team.squad].sort((a, b) => b.rating - a.rating);
  const xi = [];
  const add = (p) => {
    if (!p || xi.length >= 11 || xi.some((x) => x.id === p.id)) return;
    if (p.overseas && xi.filter((x) => x.overseas).length >= 4) return;
    xi.push(p);
  };
  // 1 WK, at least 5 bowling options (BOWL/AR), then best remaining
  add(sorted.find((p) => p.role === 'WK'));
  sorted.filter((p) => p.role === 'BOWL' || p.role === 'AR').slice(0, 5).forEach(add);
  sorted.filter((p) => p.role === 'BAT' || p.role === 'WK').forEach(add);
  sorted.forEach(add);
  const order = { BAT: 0, WK: 1, AR: 2, BOWL: 3 };
  xi.sort((a, b) => order[a.role] - order[b.role] || b.rating - a.rating);
  team.xiIds = xi.map((p) => p.id);
  const impact = sorted.find((p) => !team.xiIds.includes(p.id) && (!p.overseas || xi.filter((x) => x.overseas).length < 4));
  team.impactId = impact?.id || null;
  return xi;
}

export function getTeamXI(team) {
  if (!team.xiIds || team.xiIds.length < 11) return buildAutoXI(team);
  const xi = team.xiIds.map((id) => team.squad.find((p) => p.id === id)).filter(Boolean);
  return xi.length === 11 ? xi : buildAutoXI(team);
}

export function initSeason(state, format = '9') {
  state.teams.forEach((t) => {
    t.P = 0; t.W = 0; t.L = 0; t.pts = 0;
    t.rf = 0; t.of = 0; t.ra = 0; t.oa = 0;
    t.squad.forEach(resetPlayerStats);
    buildAutoXI(t);
  });

  // 9-match single round robin (45 matches) OR 14-match classic IPL league (70 matches)
  const games = [];
  const ids = state.teams.map((t) => t.id);
  for (let i = 0; i < ids.length; i++) {
    for (let j = i + 1; j < ids.length; j++) {
      games.push([ids[i], ids[j]]);
    }
  }
  if (format === '14') {
    // Add 5 extra matches per team (each team pairs with its group neighbors)
    const extra = shuffle(games).slice(0, 25);
    games.push(...extra);
  }
  state.season = {
    games: shuffle(games),
    i: 0,
    log: [],
    cards: [],
    champId: null,
    q: [],
    seed: [],
    lastCard: null,
    format,
  };
  state.screen = 'season';
}

export function teamNRR(t) {
  if (!t.of || !t.oa) return 0;
  return t.rf / t.of - t.ra / t.oa;
}

export function getPointsTable(teams) {
  return [...teams].sort((a, b) => b.pts - a.pts || teamNRR(b) - teamNRR(a));
}

function phaseMods(tactics, overIdx) {
  const key = overIdx < 6 ? tactics?.pp : overIdx < 15 ? tactics?.mid : tactics?.death;
  if (key === 'attack') return { runShift: -0.05, wkMult: 1.24 };
  if (key === 'steady') return { runShift: 0.045, wkMult: 0.78 };
  return { runShift: 0, wkMult: 1.0 };
}

function addCareerFromMatch(p, runs, balls, fours, sixes, wk, ballsBowled, runsConceded) {
  if (!p.career) p.career = emptyStats();
  p.career.matches += 1;
  p.career.runs += runs;
  p.career.balls += balls;
  p.career.fours += fours;
  p.career.sixes += sixes;
  if (runs > p.career.hs) p.career.hs = runs;
  if (runs >= 100) p.career.hundreds += 1;
  else if (runs >= 50) p.career.fifties += 1;
  p.career.wickets += wk;
  p.career.ballsBowled += ballsBowled;
  p.career.runsConceded += runsConceded;
}

function simulateInnings(battingXI, bowlingXI, target = null, stadium = null, batTactics = null, impactPlayer = null, bowlPlan = null) {
  let defaultAttack = bowlingXI.filter((p) => p.role === 'BOWL' || p.role === 'AR').sort((a, b) => b.bowl - a.bowl).slice(0, 5);
  if (defaultAttack.length < 5) defaultAttack = bowlingXI.slice(-5);

  // Track exact overs bowled per bowler so PP/MID/DEATH phase plan is strictly respected
  const oversLeft = new Map();
  if (bowlPlan) {
    Object.entries(bowlPlan).forEach(([pid, cfg]) => {
      if (cfg?.overs > 0 && bowlingXI.some((x) => x.id === pid)) {
        oversLeft.set(pid, Math.min(4, cfg.overs));
      }
    });
  }
  const hasCustomPlan = oversLeft.size > 0;
  let lastBowlerId = null;

  function pickBowlerForOver(overIdx) {
    const phase = overIdx < 6 ? 'pp' : overIdx < 15 ? 'mid' : 'death';
    if (hasCustomPlan) {
      const avail = bowlingXI.filter((p) => (oversLeft.get(p.id) || 0) > 0 && p.id !== lastBowlerId);
      const phaseMatch = avail.filter((p) => bowlPlan[p.id]?.[phase]);
      const pool = phaseMatch.length ? phaseMatch : avail.length ? avail : bowlingXI.filter((p) => (oversLeft.get(p.id) || 0) > 0);
      if (pool.length) {
        const chosen = pool.sort((a, b) => (oversLeft.get(b.id) || 0) - (oversLeft.get(a.id) || 0) || b.bowl - a.bowl)[0];
        oversLeft.set(chosen.id, (oversLeft.get(chosen.id) || 1) - 1);
        lastBowlerId = chosen.id;
        return chosen;
      }
    }
    const chosen = defaultAttack[overIdx % defaultAttack.length];
    lastBowlerId = chosen.id;
    return chosen;
  }

  const pitchRun = stadium?.runMult ?? 1.0;
  const pitchWk = stadium?.wkMult ?? 1.0;

  const batLine = new Map(battingXI.map((p) => [p.id, { name: p.name, runs: 0, balls: 0, fours: 0, sixes: 0, out: false }]));
  const bowlLine = new Map();
  const ensureBowlLine = (bw) => {
    if (!bowlLine.has(bw.id)) bowlLine.set(bw.id, { name: bw.name, balls: 0, runs: 0, wk: 0, player: bw });
    return bowlLine.get(bw.id);
  };

  let runs = 0;
  let w = 0;
  let balls = 0;
  let striker = 0;
  let nonStriker = 1;
  let nextIdx = 2;
  let curBowler = pickBowlerForOver(0);

  battingXI.forEach((p) => { p.stats.matches += 1; });

  while (balls < 120 && w < 10 && !(target && runs >= target)) {
    const overIdx = Math.floor(balls / 6);
    if (balls > 0 && balls % 6 === 0) curBowler = pickBowlerForOver(overIdx);

    const batter = battingXI[striker] || battingXI[0];
    const bowler = curBowler;
    const batSkill = (batter.bat || batter.rating) + (impactPlayer ? 1.5 : 0);
    const bowlSkill = bowler.bowl || bowler.rating;
    const edge = (batSkill - bowlSkill) / 100;
    const pm = phaseMods(batTactics, overIdx);

    balls += 1;
    batter.stats.balls += 1;
    const bl = batLine.get(batter.id);
    bl.balls += 1;

    const bwl = ensureBowlLine(bowler);
    bwl.balls += 1;
    bowler.stats.ballsBowled += 1;

    const wicketProb = Math.max(0.02, ((batter.role === 'BOWL' ? 0.088 : 0.05) - edge * 0.11) * pitchWk * pm.wkMult);
    if (Math.random() < wicketProb) {
      w += 1;
      bl.out = true;
      bwl.wk += 1;
      bowler.stats.wickets += 1;
      if (nextIdx < battingXI.length) {
        striker = nextIdx;
        nextIdx += 1;
      } else {
        break;
      }
    } else {
      const r = Math.random() - edge * 0.28 + pm.runShift - (pitchRun - 1) * 0.9;
      const val = r < 0.062 ? 6 : r < 0.185 ? 4 : r < 0.205 ? 3 : r < 0.29 ? 2 : r < 0.67 ? 1 : 0;
      runs += val;
      batter.stats.runs += val;
      bl.runs += val;
      bwl.runs += val;
      bowler.stats.runsConceded += val;
      if (val === 6) { batter.stats.sixes += 1; bl.sixes += 1; }
      if (val === 4) { batter.stats.fours += 1; bl.fours += 1; }
      if (val % 2 === 1) {
        [striker, nonStriker] = [nonStriker, striker];
      }
    }
    if (balls % 6 === 0) {
      [striker, nonStriker] = [nonStriker, striker];
    }
  }

  // Update HS / 50s / 100s and room-scoped Career Stats
  battingXI.forEach((p) => {
    const bl = batLine.get(p.id);
    if (bl.runs > p.stats.hs) p.stats.hs = bl.runs;
    if (bl.runs >= 100) p.stats.hundreds += 1;
    else if (bl.runs >= 50) p.stats.fifties += 1;
    addCareerFromMatch(p, bl.runs, bl.balls, bl.fours, bl.sixes, 0, 0, 0);
  });
  [...bowlLine.values()].forEach((bwl) => {
    const bw = bwl.player;
    if (!bw.career) bw.career = emptyStats();
    bw.career.wickets += bwl.wk;
    bw.career.ballsBowled += bwl.balls;
    bw.career.runsConceded += bwl.runs;
  });

  const oversStr = `${Math.floor(balls / 6)}.${balls % 6}`;
  const fullBat = [...batLine.values()].map((b) => ({
    ...b,
    sr: b.balls > 0 ? fix((b.runs * 100) / b.balls) : 0,
    status: b.out ? 'out' : b.balls > 0 ? 'not out' : 'dnb',
  }));
  const fullBowl = [...bowlLine.values()].map(({ player, ...bw }) => ({
    ...bw,
    overs: `${Math.floor(bw.balls / 6)}.${bw.balls % 6}`,
    econ: bw.balls > 0 ? fix((bw.runs * 6) / bw.balls) : 0,
  }));
  const topBat = [...fullBat].sort((a, b) => b.runs - a.runs).slice(0, 3);
  const topBowl = [...fullBowl].sort((a, b) => b.wk - a.wk || a.runs - b.runs).slice(0, 3);

  return { runs, w, balls, oversStr, topBat, topBowl, fullBat, fullBowl };
}

export function getNextMatchup(state) {
  const s = state.season;
  if (!s || s.champId) return null;
  const isLeague = s.i < s.games.length;
  let idA, idB, label;
  if (isLeague) {
    [idA, idB] = s.games[s.i];
    label = `Match ${s.i + 1}`;
  } else {
    const k = s.i - s.games.length;
    const seed = s.seed?.length ? s.seed : getPointsTable(state.teams).slice(0, 4).map((t) => t.id);
    const matchups = [
      [seed[0], seed[1]],
      [seed[2], seed[3]],
      [s.q[0]?.loseId, s.q[1]?.winId],
      [s.q[0]?.winId, s.q[2]?.winId],
    ];
    [idA, idB] = matchups[k];
    label = ['Qualifier 1', 'Eliminator', 'Qualifier 2', 'FINAL'][k];
  }
  const teamA = state.teams.find((t) => t.id === idA);
  const teamB = state.teams.find((t) => t.id === idB);
  const stadium = STADIUMS[idA] || { name: 'Neutral Stadium', pitch: 'Balanced', runMult: 1, wkMult: 1 };
  return { idA, idB, teamA, teamB, label, isLeague, stadium };
}

export function buildDefaultBowlingPlan(team) {
  const xi = getTeamXI(team);
  const bowlers = xi.filter((p) => p.role === 'BOWL' || p.role === 'AR').sort((a, b) => b.bowl - a.bowl);
  const pool = bowlers.length >= 5 ? bowlers : [...xi].sort((a, b) => b.bowl - a.bowl);
  const plan = {};
  let left = 20;
  pool.forEach((p, idx) => {
    const give = Math.min(4, left, idx < 5 ? 4 : 0);
    if (give > 0) {
      plan[p.id] = { overs: give, pp: idx < 2, mid: idx >= 1 && idx <= 4, death: idx === 0 || idx === 2 };
      left -= give;
    } else {
      plan[p.id] = { overs: 0, pp: false, mid: false, death: false };
    }
  });
  team.bowlPlan = plan;
  return plan;
}

export function playNextMatch(state) {
  const s = state.season;
  if (!s || s.champId) return null;

  const isLeague = s.i < s.games.length;
  let idA, idB, label;
  if (isLeague) {
    [idA, idB] = s.games[s.i];
    label = `Match ${s.i + 1}`;
  } else {
    const k = s.i - s.games.length;
    if (k === 0) s.seed = getPointsTable(state.teams).slice(0, 4).map((t) => t.id);
    const d = s.seed;
    const matchups = [
      [d[0], d[1]],
      [d[2], d[3]],
      [s.q[0]?.loseId, s.q[1]?.winId],
      [s.q[0]?.winId, s.q[2]?.winId],
    ];
    [idA, idB] = matchups[k];
    label = ['Qualifier 1', 'Eliminator', 'Qualifier 2', 'FINAL'][k];
  }

  let teamA = state.teams.find((t) => t.id === idA);
  let teamB = state.teams.find((t) => t.id === idB);
  if (Math.random() < 0.5) [teamA, teamB] = [teamB, teamA];

  const xiA = getTeamXI(teamA);
  const xiB = getTeamXI(teamB);
  const stadium = STADIUMS[teamA.id] || { name: 'Neutral Stadium', pitch: 'Balanced', runMult: 1, wkMult: 1 };
  const impA = teamA.impactId ? teamA.squad.find((p) => p.id === teamA.impactId) : null;
  const impB = teamB.impactId ? teamB.squad.find((p) => p.id === teamB.impactId) : null;

  const inn1 = simulateInnings(xiA, xiB, null, stadium, teamA.tactics, impA, teamA.bowlPlan ? teamB.bowlPlan : null);
  const inn2 = simulateInnings(xiB, xiA, inn1.runs + 1, stadium, teamB.tactics, impB, teamA.bowlPlan);

  const superOver = inn1.runs === inn2.runs;
  const winTeam = inn2.runs > inn1.runs ? teamB : inn2.runs < inn1.runs ? teamA : Math.random() < 0.5 ? teamA : teamB;
  const loseTeam = winTeam.id === teamA.id ? teamB : teamA;

  if (isLeague) {
    const ov1 = inn1.w === 10 ? 20 : inn1.balls / 6;
    const ov2 = inn2.w === 10 ? 20 : inn2.balls / 6;
    teamA.P += 1; teamA.rf += inn1.runs; teamA.of += ov1; teamA.ra += inn2.runs; teamA.oa += ov2;
    teamB.P += 1; teamB.rf += inn2.runs; teamB.of += ov2; teamB.ra += inn1.runs; teamB.oa += ov1;
    winTeam.W += 1; winTeam.pts += 2;
    loseTeam.L += 1;
  } else {
    s.q.push({ label, winId: winTeam.id, loseId: loseTeam.id });
    if (label === 'FINAL') s.champId = winTeam.id;
  }

  const margin = superOver
    ? 'Super Over'
    : winTeam.id === teamA.id
      ? `${inn1.runs - inn2.runs} runs`
      : `${10 - inn2.w} wickets`;

  // Pick Player of the Match from highest impact across both innings
  const potmCandidates = [
    ...inn1.fullBat.map((b) => ({ name: b.name, teamId: teamA.id, score: b.runs + b.sixes * 2, line: `${b.runs}(${b.balls})` })),
    ...inn2.fullBat.map((b) => ({ name: b.name, teamId: teamB.id, score: b.runs + b.sixes * 2, line: `${b.runs}(${b.balls})` })),
    ...inn1.fullBowl.map((bw) => ({ name: bw.name, teamId: teamB.id, score: bw.wk * 26 - bw.runs * 0.2, line: `${bw.wk}/${bw.runs}` })),
    ...inn2.fullBowl.map((bw) => ({ name: bw.name, teamId: teamA.id, score: bw.wk * 26 - bw.runs * 0.2, line: `${bw.wk}/${bw.runs}` })),
  ];
  potmCandidates.sort((a, b) => b.score - a.score);
  const potm = potmCandidates[0] || null;

  const card = {
    id: `m_${s.i + 1}`,
    matchNo: s.i + 1,
    label,
    isPlayoff: !isLeague,
    teamA: {
      id: teamA.id, name: teamA.name,
      score: `${inn1.runs}/${inn1.w}`, overs: inn1.oversStr,
      topBat: inn1.topBat, topBowl: inn1.topBowl,
      fullBat: inn1.fullBat, fullBowl: inn1.fullBowl,
    },
    teamB: {
      id: teamB.id, name: teamB.name,
      score: `${inn2.runs}/${inn2.w}`, overs: inn2.oversStr,
      topBat: inn2.topBat, topBowl: inn2.topBowl,
      fullBat: inn2.fullBat, fullBowl: inn2.fullBowl,
    },
    winId: winTeam.id,
    winName: winTeam.name,
    margin,
    stadium: stadium.name,
    pitch: stadium.pitch,
    potm,
  };
  s.lastCard = card;
  s.cards = s.cards || [];
  s.cards.unshift(card);
  s.log.unshift(`${label}: ${teamA.id} ${inn1.runs}/${inn1.w} (${inn1.oversStr}) vs ${teamB.id} ${inn2.runs}/${inn2.w} (${inn2.oversStr}) — ${winTeam.name} won by ${margin}`);
  s.i += 1;
  return card;
}

export function getAllSeasonPlayers(teams) {
  return teams.flatMap((t) =>
    t.squad.map((p) => ({
      ...p,
      teamId: t.id,
      teamColor: t.color,
      mvp: p.stats.runs + p.stats.wickets * 24 + p.stats.sixes * 2 + p.stats.fours * 1,
      sr: p.stats.balls >= 1 ? fix((p.stats.runs * 100) / p.stats.balls) : 0,
      econ: p.stats.ballsBowled >= 6 ? fix((p.stats.runsConceded * 6) / p.stats.ballsBowled) : 0,
    }))
  );
}
