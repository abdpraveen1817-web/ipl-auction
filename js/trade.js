import { fix, fairSalary } from './utils.js';
import { MAX_OVERSEAS, MAX_SQUAD, MIN_SQUAD } from './auction.js';

export function evaluateTradeOffer(state, { fromTeamId, toTeamId, givePlayerId, receivePlayerId, cashDelta }) {
  // cashDelta > 0 means fromTeam pays toTeam extra cash
  const fromTeam = state.teams.find((t) => t.id === fromTeamId);
  const toTeam = state.teams.find((t) => t.id === toTeamId);
  if (!fromTeam || !toTeam || fromTeam.id === toTeam.id) {
    return { ok: false, reason: 'Select two different franchises.' };
  }
  const giveP = givePlayerId ? fromTeam.squad.find((p) => p.id === givePlayerId) : null;
  const recvP = receivePlayerId ? toTeam.squad.find((p) => p.id === receivePlayerId) : null;
  if (!giveP && !recvP) {
    return { ok: false, reason: 'Select at least one player to trade.' };
  }
  const cash = fix(Number(cashDelta) || 0);
  if (cash > fromTeam.purse) return { ok: false, reason: `${fromTeam.short} doesn't have enough purse.` };
  if (cash < 0 && Math.abs(cash) > toTeam.purse) return { ok: false, reason: `${toTeam.short} doesn't have enough purse.` };

  // Check overseas & squad size bounds
  const fromOSAfter = fromTeam.squad.filter((p) => p.overseas).length - (giveP?.overseas ? 1 : 0) + (recvP?.overseas ? 1 : 0);
  const toOSAfter = toTeam.squad.filter((p) => p.overseas).length - (recvP?.overseas ? 1 : 0) + (giveP?.overseas ? 1 : 0);
  if (fromOSAfter > MAX_OVERSEAS) return { ok: false, reason: `${fromTeam.short} would exceed 8 overseas players.` };
  if (toOSAfter > MAX_OVERSEAS) return { ok: false, reason: `${toTeam.short} would exceed 8 overseas players.` };

  const fromSize = fromTeam.squad.length - (giveP ? 1 : 0) + (recvP ? 1 : 0);
  const toSize = toTeam.squad.length - (recvP ? 1 : 0) + (giveP ? 1 : 0);
  if (fromSize < MIN_SQUAD - 2 || fromSize > MAX_SQUAD) return { ok: false, reason: `${fromTeam.short} squad size invalid after trade.` };
  if (toSize < MIN_SQUAD - 2 || toSize > MAX_SQUAD) return { ok: false, reason: `${toTeam.short} squad size invalid after trade.` };

  return { ok: true, fromTeam, toTeam, giveP, recvP, cash };
}

export function aiAcceptsTrade(check) {
  // Value received by toTeam vs value given up
  const recvVal = check.giveP ? fairSalary(check.giveP) + (check.giveP.rating - 70) * 0.15 : 0;
  const giveVal = check.recvP ? fairSalary(check.recvP) + (check.recvP.rating - 70) * 0.15 : 0;
  const netForToTeam = recvVal + check.cash - giveVal;
  return {
    accepted: netForToTeam >= -0.8,
    note:
      netForToTeam >= -0.8
        ? `${check.toTeam.short} accepted! Fair value swap.`
        : `${check.toTeam.short} rejected — add about ₹${fix(Math.abs(netForToTeam) + 0.5)} cr or offer a higher-rated player.`,
  };
}

export function executeTrade(state, check) {
  const { fromTeam, toTeam, giveP, recvP, cash } = check;
  if (giveP) {
    fromTeam.squad = fromTeam.squad.filter((p) => p.id !== giveP.id);
    toTeam.squad.push({ ...giveP, team: toTeam.id });
  }
  if (recvP) {
    toTeam.squad = toTeam.squad.filter((p) => p.id !== recvP.id);
    fromTeam.squad.push({ ...recvP, team: fromTeam.id });
  }
  fromTeam.purse = fix(fromTeam.purse - cash);
  toTeam.purse = fix(toTeam.purse + cash);

  state.trades = state.trades || { offers: [], history: [] };
  const summary = `${fromTeam.short} sends ${giveP ? giveP.name : 'cash'}${cash > 0 ? ` + ₹${cash} cr` : ''} ⇄ ${toTeam.short} sends ${recvP ? recvP.name : 'cash'}${cash < 0 ? ` + ₹${Math.abs(cash)} cr` : ''}`;
  state.trades.history.unshift({ at: Date.now(), summary });
  return summary;
}
