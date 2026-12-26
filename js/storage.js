const SAVE_KEY = 'ipl_auction_manager_v2';
const FIREBASE_KEY = 'ipl_auction_firebase_cfg_v1';

export function saveGame(state) {
  try {
    const snapshot = serializeState(state);
    localStorage.setItem(SAVE_KEY, JSON.stringify({ savedAt: Date.now(), snapshot }));
    return true;
  } catch (err) {
    console.warn('Could not save game:', err);
    return false;
  }
}

export function loadGame() {
  try {
    const raw = localStorage.getItem(SAVE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed?.snapshot ? parsed : null;
  } catch {
    return null;
  }
}

export function clearSave() {
  try {
    localStorage.removeItem(SAVE_KEY);
  } catch {}
}

export function serializeState(state) {
  // Store pure JSON-safe snapshot (team ids instead of object refs in season/lot)
  return {
    screen: state.screen,
    seasonNumber: state.seasonNumber || 1,
    tradeStage: state.tradeStage || 'post',
    settings: state.settings,
    myTeamId: state.myTeamId,
    teams: state.teams.map((t) => ({
      ...t,
      squad: t.squad,
      old: t.old,
      xiIds: t.xiIds || [],
      impactId: t.impactId || null,
    })),
    pool: state.pool,
    unsold: state.unsold,
    lot: state.lot
      ? {
          p: state.lot.p,
          bid: state.lot.bid,
          leadId: state.lot.leadId,
          left: state.lot.left,
          setLabel: state.lot.setLabel,
          phase: state.lot.phase,
          maxMap: state.lot.maxMap || {},
        }
      : null,
    rtmPending: state.rtmPending || null,
    trades: state.trades || { offers: [], history: [] },
    season: state.season
      ? {
          games: state.season.games,
          i: state.season.i,
          log: state.season.log,
          cards: state.season.cards || [],
          champId: state.season.champId,
          q: state.season.q,
          seed: state.season.seed,
          lastCard: state.season.lastCard,
          format: state.season.format,
        }
      : null,
    soldBanner: null,
    room: state.room ? { code: state.room.code, isHost: state.room.isHost, mode: state.room.mode } : null,
  };
}

export function saveFirebaseConfig(cfg) {
  try {
    localStorage.setItem(FIREBASE_KEY, JSON.stringify(cfg));
  } catch {}
}

export function loadFirebaseConfig() {
  try {
    const raw = localStorage.getItem(FIREBASE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}
