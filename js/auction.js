import {
  MEGA_SLABS,
  basePrice,
  bidStep,
  emptyStats,
  fairSalary,
  fix,
  getAuctionSet,
  hydratePlayer,
  resetPlayerStats,
} from './utils.js';

export const MIN_SQUAD = 18;
export const MAX_SQUAD = 25;
export const MAX_OVERSEAS = 8;

export function createNewTeams(teamDefs, allPlayers, purse) {
  return teamDefs.map((def) => ({
    ...def,
    purse: fix(purse),
    initialPurse: fix(purse),
    rtm: 0,
    squad: [],
    old: allPlayers
      .filter((p) => p.team === def.id)
      .sort((a, b) => b.rating - a.rating),
    xiIds: [],
    impactId: null,
    tactics: { pp: 'balanced', mid: 'balanced', death: 'attack' },
    P: 0,
    W: 0,
    L: 0,
    pts: 0,
    rf: 0,
    of: 0,
    ra: 0,
    oa: 0,
  }));
}

export function retentionCost(list, mode) {
  if (mode === 'mega') {
    return fix(list.reduce((s, _, i) => s + (MEGA_SLABS[i] ?? 10), 0));
  }
  // Mini auction: retention cost is the EXACT price paid in the previous auction
  return fix(list.reduce((s, p) => s + (p.acquiredFor > 0 ? p.acquiredFor : fairSalary(p)), 0));
}

export function playerRetentionPrice(p, mode, indexInList = 0) {
  if (mode === 'mega') return MEGA_SLABS[indexInList] ?? 10;
  return fix(p.acquiredFor > 0 ? p.acquiredFor : fairSalary(p));
}

export function startFreshSeason1Auction(state) {
  // Season 1 fresh start: ALL teams start empty (0 players, full purse) and ALL 326 players enter the auction!
  state.seasonNumber = 1;
  state.hasPlayedAuction = false;
  state.tradeStage = 'post';
  state.teams.forEach((t) => {
    t.squad = [];
    t.old = [];
    t.purse = fix(state.settings.purse);
    t.initialPurse = fix(state.settings.purse);
    t.rtm = 0;
    t.xiIds = [];
    t.impactId = null;
  });
  const pool = state.allPlayers.map((p) => resetPlayerStats({ ...p, team: '', acquiredFor: 0, retained: false, career: emptyStats() }));
  const setRank = (p) => {
    if (p.rating >= 90) return 0;
    if (p.rating >= 82 && !p.overseas) return 1;
    if (p.rating >= 82 && p.overseas) return 2;
    if (p.capped) return 3;
    return 4;
  };
  pool.sort((a, b) => setRank(a) - setRank(b) || b.rating - a.rating);
  state.pool = pool;
  state.unsold = [];
  state.soldLog = [];
  state.rtmPending = null;
  state.lot = null;
  state.soldBanner = null;
}

export function prepareNextSeason(state, nextMode, nextPurse) {
  state.seasonNumber = (state.seasonNumber || 1) + 1;
  state.settings.mode = nextMode;
  state.settings.purse = fix(nextPurse || state.settings.purse);
  state.teams.forEach((t) => {
    // Carry forward exact squads & prices from the completed season!
    t.old = [...t.squad]
      .sort((a, b) => b.rating - a.rating)
      .map((p) => resetPlayerStats({ ...p, originTeam: t.id, acquiredFor: fix(p.acquiredFor > 0 ? p.acquiredFor : fairSalary(p)) }));
    t.purse = fix(state.settings.purse);
    t.initialPurse = fix(state.settings.purse);
    t.rtm = 0;
    t.P = 0; t.W = 0; t.L = 0; t.pts = 0; t.rf = 0; t.of = 0; t.ra = 0; t.oa = 0;
  });
  state.pool = [];
  state.unsold = [];
  state.soldLog = [];
  state.lot = null;
  state.rtmPending = null;
  state.soldBanner = null;
  state.season = null;
  // Mini auction opens pre-auction Trade Window BEFORE Retention!
  if (nextMode === 'mini') {
    state.teams.forEach((t) => {
      t.squad = [...t.old];
    });
    state.tradeStage = 'pre_mini';
    state.screen = 'trade';
  } else {
    state.tradeStage = 'post';
    state.screen = 'retention';
  }
}

export function maxRtmForRetained(retainedCount, settings) {
  if (settings.mode !== 'mega') return 0;
  if (settings.rtmRule === 'house3') {
    // User's house rule: retain 5 -> 1 RTM, retain 2 -> 3 RTM (cap at 5 total retained/rtm or max 3)
    return Math.max(0, Math.min(3, 5 - retainedCount + (retainedCount >= 5 ? 1 : 0)));
  }
  // Standard rule: RTM = 6 minus retained
  return Math.max(0, (settings.maxTotalKeep || 6) - retainedCount);
}

export function canFitPlayer(team, player) {
  if (team.squad.length >= MAX_SQUAD) return false;
  if (player.overseas && team.squad.filter((x) => x.overseas).length >= MAX_OVERSEAS) return false;
  return true;
}

export function maxSpendable(team) {
  // Always reserve minimum ₹0.3 cr per remaining slot to reach MIN_SQUAD (18)
  const slotsNeeded = Math.max(0, MIN_SQUAD - 1 - team.squad.length);
  return fix(Math.max(0, team.purse - slotsNeeded * 0.3));
}

export function computeRoleNeed(team, player) {
  const roleCount = team.squad.filter((p) => p.role === player.role).length;
  const targets = { BAT: 6, WK: 2, AR: 4, BOWL: 6 };
  const target = targets[player.role] ?? 4;
  if (roleCount < Math.max(1, target - 2)) return 1.18;
  if (roleCount < target) return 1.05;
  return 0.86;
}

export function computeAiMaxBid(team, player) {
  if (!canFitPlayer(team, player)) return 0;
  const base = fairSalary(player);
  const needMult = computeRoleNeed(team, player);
  const ageMult = player.age <= 24 ? team.youthBias || 1 : player.age >= 33 ? team.expBias || 1 : 1;
  const urgency = team.squad.length < MIN_SQUAD ? 1.08 : 0.82;
  const noise = 0.78 + Math.random() * 0.44;
  const raw = base * (team.aggression || 1) * needMult * ageMult * urgency * noise;
  // Cap so AI doesn't blow half its purse on one player if squad is tiny
  const slotsLeft = Math.max(1, MIN_SQUAD - team.squad.length);
  const avgBudget = maxSpendable(team) / slotsLeft;
  const softCap = Math.max(basePrice(player) * 1.5, Math.min(maxSpendable(team), avgBudget * (player.rating >= 88 ? 2.6 : 1.9)));
  return fix(Math.max(0, Math.min(raw, softCap)));
}

export function applyRetentions(state, myRetainedIds) {
  const { settings, teams, myTeamId } = state;
  const pool = [];
  const existingTeamIds = new Set(teams.map((t) => t.id));

  // Add free agents (players with no franchise or unknown franchise)
  state.allPlayers.forEach((p) => {
    if (!p.team || !existingTeamIds.has(p.team)) {
      pool.push(resetPlayerStats({ ...p }));
    }
  });

  teams.forEach((t) => {
    let kept;
    if (t.id === myTeamId) {
      const idSet = new Set(myRetainedIds);
      kept = t.old.filter((p) => idSet.has(p.id));
    } else {
      const limit = settings.mode === 'mega' ? Math.min(settings.maxRetain || 5, 4 + (Math.random() < 0.35 ? 1 : 0)) : Math.min(14, t.old.length);
      kept = t.old.slice(0, limit);
      while (kept.length > 0 && retentionCost(kept, settings.mode) > settings.purse - 12) {
        kept = kept.slice(0, -1);
      }
      // Enforce max 8 overseas on retention
      while (kept.filter((p) => p.overseas).length > MAX_OVERSEAS) {
        const idx = [...kept].reverse().findIndex((p) => p.overseas);
        kept.splice(kept.length - 1 - idx, 1);
      }
    }

    const cost = retentionCost(kept, settings.mode);
    t.squad = kept.map((p, idx) =>
      resetPlayerStats({
        ...p,
        acquiredFor: playerRetentionPrice(p, settings.mode, idx),
        retained: true,
      })
    );
    t.purse = fix(settings.purse - cost);
    t.rtm = maxRtmForRetained(kept.length, settings);

    const keptIds = new Set(kept.map((p) => p.id));
    t.old.forEach((p) => {
      if (!keptIds.has(p.id)) pool.push(resetPlayerStats({ ...p }));
    });
  });

  // Sort pool into IPL-style auction order: Marquee -> Star Indian -> Star Overseas -> Capped -> Uncapped
  const setRank = (p) => {
    if (p.rating >= 90) return 0;
    if (p.rating >= 82 && !p.overseas) return 1;
    if (p.rating >= 82 && p.overseas) return 2;
    if (p.capped) return 3;
    return 4;
  };
  pool.sort((a, b) => setRank(a) - setRank(b) || b.rating - a.rating);
  state.pool = pool;
  state.unsold = [];
  state.soldLog = [];
}

export function skipToTradeWindowLoadCurrentSquads(state) {
  // Loads every franchise's current real roster directly so the host can trade immediately
  state.teams.forEach((t) => {
    const squad = t.old.slice(0, MAX_SQUAD).map((p) =>
      resetPlayerStats({ ...p, acquiredFor: fairSalary(p), retained: true })
    );
    const spent = fix(squad.reduce((s, p) => s + p.acquiredFor, 0));
    t.squad = squad;
    t.purse = fix(Math.max(10, state.settings.purse - spent));
    t.rtm = 0;
  });
  state.pool = [];
  state.unsold = [];
  state.lot = null;
  state.rtmPending = null;
  state.screen = 'trade';
}

export function nextLot(state) {
  const p = state.pool.shift();
  if (!p) {
    state.lot = null;
    return null;
  }
  const maxMap = {};
  state.teams.forEach((t) => {
    if (t.id !== state.myTeamId) {
      maxMap[t.id] = computeAiMaxBid(t, p);
    }
  });
  const lot = {
    p,
    bid: 0,
    leadId: null,
    left: state.settings.timer || 10,
    setLabel: getAuctionSet(p),
    phase: 'live',
    bidHistory: [],
    maxMap,
  };
  state.lot = lot;
  return lot;
}

export function nextAskPrice(lot) {
  if (!lot) return 0;
  return fix(lot.leadId ? lot.bid + bidStep(lot.bid) : basePrice(lot.p));
}

export function stepAiBid(state) {
  const lot = state.lot;
  if (!lot) return false;
  const ask = nextAskPrice(lot);
  const candidates = state.teams.filter((t) => {
    if (t.id === state.myTeamId) return false;
    if (t.id === lot.leadId) return false;
    const cap = lot.maxMap[t.id] ?? 0;
    return cap >= ask && maxSpendable(t) >= ask && canFitPlayer(t, lot.p);
  });
  if (!candidates.length) return false;
  // Slightly prefer teams with higher cap for realism
  candidates.sort((a, b) => (lot.maxMap[b.id] - lot.maxMap[a.id]) + (Math.random() - 0.5) * 4);
  const winner = candidates[0];
  lot.leadId = winner.id;
  lot.bid = ask;
  lot.left = state.settings.timer || 10;
  lot.bidHistory = [{ teamId: winner.id, bid: ask }, ...(lot.bidHistory || [])].slice(0, 6);
  return winner;
}

export function assignPlayer(team, player, price) {
  team.squad.push({ ...player, acquiredFor: fix(price), retained: false });
  team.purse = fix(Math.max(0, team.purse - price));
}

export function resolveCurrentLot(state, allowHumanRtm = true) {
  const lot = state.lot;
  if (!lot) return { outcome: 'none' };
  const { p, leadId, bid } = lot;
  if (!leadId) {
    state.unsold.push(p);
    state.soldLog.unshift({ type: 'unsold', player: p.name, rating: p.rating, role: p.role });
    state.lot = null;
    return { outcome: 'unsold', player: p };
  }

  const winner = state.teams.find((t) => t.id === leadId);
  const oldTeam = (p.originTeam || p.team) ? state.teams.find((t) => t.id === (p.originTeam || p.team)) : null;

  // Check RTM eligibility in Mega Auction
  if (
    oldTeam &&
    oldTeam.id !== winner.id &&
    oldTeam.rtm > 0 &&
    maxSpendable(oldTeam) >= bid &&
    canFitPlayer(oldTeam, p)
  ) {
    if (oldTeam.id === state.myTeamId && allowHumanRtm) {
      state.rtmPending = { player: p, winnerId: winner.id, bid };
      return { outcome: 'rtm_prompt', player: p, winner, bid };
    }
    const aiWilling = (lot.maxMap[oldTeam.id] ?? 0) >= bid * 0.92;
    if (oldTeam.id !== state.myTeamId && aiWilling) {
      oldTeam.rtm -= 1;
      assignPlayer(oldTeam, p, bid);
      state.soldLog.unshift({
        type: 'rtm',
        player: p.name,
        teamId: oldTeam.id,
        teamName: oldTeam.name,
        price: bid,
      });
      state.lot = null;
      return { outcome: 'rtm_ai', player: p, team: oldTeam, bid };
    }
  }

  assignPlayer(winner, p, bid);
  state.soldLog.unshift({
    type: 'sold',
    player: p.name,
    teamId: winner.id,
    teamName: winner.name,
    price: bid,
  });
  state.lot = null;
  return { outcome: 'sold', player: p, team: winner, bid };
}

export function unsoldDiscountPrice(p, discount = 0.5) {
  return fix(Math.max(0.15, basePrice(p) * discount));
}

export function buyUnsoldPlayer(state, team, playerId, discount = 0.5) {
  const idx = state.unsold.findIndex((p) => p.id === playerId);
  if (idx === -1) return { ok: false, error: 'Player not found.' };
  const p = state.unsold[idx];
  const price = unsoldDiscountPrice(p, discount);
  if (!canFitPlayer(team, p)) return { ok: false, error: 'Squad or overseas limit reached.' };
  if (team.purse < price) return { ok: false, error: 'Insufficient purse.' };
  assignPlayer(team, p, price);
  state.unsold.splice(idx, 1);
  return { ok: true, player: p, price };
}

export function autoFillTeam(state, team, discount = 0.5) {
  const sorted = [...state.unsold].sort((a, b) => b.rating - a.rating);
  for (const p of sorted) {
    if (team.squad.length >= MIN_SQUAD) break;
    const price = unsoldDiscountPrice(p, discount);
    const reserve = Math.max(0, MIN_SQUAD - 1 - team.squad.length) * 0.15;
    if (canFitPlayer(team, p) && team.purse - reserve >= price) {
      buyUnsoldPlayer(state, team, p.id, discount);
    }
  }
  // Last resort rookies so every team can field 18 players
  let k = 1;
  while (team.squad.length < MIN_SQUAD) {
    const role = ['BAT', 'BOWL', 'AR', 'WK'][team.squad.length % 4];
    team.squad.push(
      hydratePlayer({
        id: `rookie_${team.id}_${Date.now()}_${k++}`,
        name: `${team.id} Rookie ${team.squad.length + 1}`,
        team: team.id,
        role,
        country: 'India',
        overseas: 0,
        capped: 0,
        age: 20,
        bat: role === 'BOWL' ? 35 : 64,
        bowl: role === 'BAT' || role === 'WK' ? 20 : 65,
        wk: role === 'WK' ? 66 : 15,
        field: 68,
        form: 62,
        exp: 52,
        rating: 62,
      })
    );
  }
}

export function finishAuctionQuick(state) {
  if (state.lot) {
    while (stepAiBid(state)) {}
    resolveCurrentLot(state, false);
  }
  while (state.pool.length > 0) {
    nextLot(state);
    while (stepAiBid(state)) {}
    resolveCurrentLot(state, false);
  }
  // Fill AI teams automatically
  state.teams.forEach((t) => {
    if (t.id !== state.myTeamId) autoFillTeam(state, t, 0.5);
  });
}
