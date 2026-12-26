import {
  MAX_OVERSEAS,
  MAX_SQUAD,
  MIN_SQUAD,
  applyRetentions,
  autoFillTeam,
  buyUnsoldPlayer,
  canFitPlayer,
  createNewTeams,
  finishAuctionQuick,
  maxRtmForRetained,
  maxSpendable,
  nextAskPrice,
  nextLot,
  resolveCurrentLot,
  retentionCost,
  skipToTradeWindowLoadCurrentSquads,
  stepAiBid,
  unsoldDiscountPrice,
} from './auction.js';
import {
  createOnlineRoom,
  getSavedConfig,
  joinOnlineRoom,
  pushRoomUpdate,
  shareRoomUrl,
  stopRoomListener,
  subscribeRoom,
} from './firebase.js';
import {
  buildAutoXI,
  getAllSeasonPlayers,
  getPointsTable,
  getTeamXI,
  initSeason,
  playNextMatch,
  teamNRR,
} from './season.js';
import {
  clearSave, loadGame, saveGame,
} from './storage.js';
import { isMuted, sfxBid, sfxRtm, sfxSold, sfxTick, sfxUnsold, toggleMute } from './sound.js';
import { aiAcceptsTrade, evaluateTradeOffer, executeTrade } from './trade.js';
import {
  MEGA_SLABS,
  basePrice,
  cr,
  crestSVG,
  esc,
  fix,
  getTier,
  hydratePlayer,
  parseCustomCSV,
  teamBadge,
} from './utils.js';

const appEl = document.getElementById('app');

let teamDefs = [];
let basePlayers = [];
let auctionTimer = null;
let autoPlayTimer = null;
let toastMsg = null;

// UI filter state
let dbFilter = { q: '', team: 'ALL', role: 'ALL', tier: 'ALL', cap: 'ALL' };
let squadViewTeamId = null;
let tradeDraft = { toTeamId: '', giveId: '', recvId: '', cash: 0, msg: '' };
let retentionPicked = new Set();
let lobbyMsg = '';
let selectedTeamId = 'CSK';
let totalLotsAtStart = 0;
let nextLotTimeout = null;

let state = {
  screen: 'home',
  allPlayers: [],
  settings: {
    mode: 'mega',
    purse: 130,
    timer: 10,
    rtmRule: 'std6',
    maxRetain: 5,
    maxTotalKeep: 6,
    leagueFormat: '9',
  },
  myTeamId: 'CSK',
  teams: [],
  pool: [],
  unsold: [],
  soldLog: [],
  lot: null,
  rtmPending: null,
  trades: { offers: [], history: [] },
  season: null,
  soldBanner: null,
  room: null,
};

function stopTimers() {
  if (auctionTimer) { clearInterval(auctionTimer); auctionTimer = null; }
  if (autoPlayTimer) { clearInterval(autoPlayTimer); autoPlayTimer = null; }
  if (nextLotTimeout) { clearTimeout(nextLotTimeout); nextLotTimeout = null; }
}

function getTeam(id) {
  return state.teams.find((t) => t.id === id) || teamDefs.find((t) => t.id === id);
}

function myTeam() {
  return state.teams.find((t) => t.id === state.myTeamId);
}

function persist() {
  if (state.teams.length > 0 && state.screen !== 'home' && state.screen !== 'database') {
    saveGame(state);
    if (state.room?.code && state.room.isHost) {
      pushRoomUpdate(state.room.code, { phase: state.screen, snapshot: state }).catch(() => {});
    }
  }
}

function showBanner(type, text) {
  state.soldBanner = { type, text, at: Date.now() };
}

function renderNav() {
  const hasTeams = state.teams.length > 0;
  const active = (s) => (state.screen === s ? 'active' : '');
  const roomPill = state.room?.code
    ? `<span class="pill tier-world">Room ${esc(state.room.code)} ${state.room.isHost ? '(Host)' : ''}</span>`
    : '';
  return `
    <header class="topbar">
      <div class="brand" data-act="go-home" role="button" tabindex="0">
        ${crestSVG(myTeam() || teamDefs[0], 30)}
        <span>IPL Auction Manager</span>
        ${roomPill}
      </div>
      <nav class="nav-tabs" aria-label="Game navigation">
        <button class="nav-tab btn-sm ${active('home')}" data-act="go-home">Home</button>
        <button class="nav-tab btn-sm ${active('database')}" data-act="go-db">Players (${basePlayers.length})</button>
        ${hasTeams ? `<button class="nav-tab btn-sm ${active('squads')}" data-act="go-squads">Squads</button>` : ''}
        ${hasTeams ? `<button class="nav-tab btn-sm ${active('trade')}" data-act="go-trade">Trade Window</button>` : ''}
        ${state.season ? `<button class="nav-tab btn-sm ${active('season')}" data-act="go-season">Season</button>` : ''}
        <button class="btn-ghost btn-sm" data-act="toggle-mute" title="Toggle sound effects (M)">${isMuted() ? '🔇 Sound Off' : '🔊 Sound On'}</button>
      </nav>
    </header>`;
}

function renderHome() {
  const saved = loadGame();
  const s = state.settings;
  const urlRoom = new URLSearchParams(window.location.search).get('room') || '';
  const fbCfg = getSavedConfig();

  const teamTiles = teamDefs
    .map(
      (t) => `
      <button class="team-tile ${selectedTeamId === t.id ? 'selected' : ''}" data-pick-team="${t.id}">
        ${crestSVG(t, 40)}
        <span class="meta">
          <span class="tname">${esc(t.name)}</span>
          <span class="tcity">${esc(t.city)} · ${esc(t.motto)}</span>
        </span>
      </button>`
    )
    .join('');

  return `
    ${renderNav()}
    <section class="hero">
      <h1>IPL Auction Manager</h1>
      <p>Full Mega &amp; Mini auctions, retention &amp; RTM cards, smart AI rivals, unsold half-price round, trade window, online rooms, and ball-by-ball season simulation with Orange &amp; Purple Caps.</p>
      <div class="row" style="justify-content:center">
        ${saved ? `<button class="btn-green btn-lg" data-act="continue-save">Continue Saved Game</button>` : ''}
        <button class="btn-gold btn-lg" data-act="start-new">Start Auction</button>
        <button class="btn-ghost btn-lg" data-act="host-skip-trade">Skip Directly to Trade Window</button>
      </div>
    </section>

    <div class="card">
      <div class="between">
        <h3>1. Match &amp; Auction Rules</h3>
        <span class="muted">Zero-build web app · Auto-saves locally</span>
      </div>
      <div class="grid-3" style="margin-top:8px">
        <label class="field">Auction Type
          <select id="set-mode">
            <option value="mega" ${s.mode === 'mega' ? 'selected' : ''}>Mega Auction (Retain + RTM)</option>
            <option value="mini" ${s.mode === 'mini' ? 'selected' : ''}>Mini Auction (No RTM, Unlimited Retain)</option>
          </select>
        </label>
        <label class="field">Purse per Team (₹ Cr)
          <input id="set-purse" type="number" min="60" max="300" step="5" value="${s.purse}">
        </label>
        <label class="field">Bid Timer (seconds)
          <input id="set-timer" type="number" min="4" max="20" value="${s.timer}">
        </label>
        <label class="field">Mega RTM Rule
          <select id="set-rtm">
            <option value="std6" ${s.rtmRule === 'std6' ? 'selected' : ''}>Standard: RTM = 6 − Retained (5→1, 2→4)</option>
            <option value="house3" ${s.rtmRule === 'house3' ? 'selected' : ''}>House Rule: 5→1, 2→3 RTM</option>
          </select>
        </label>
        <label class="field">League Format
          <select id="set-league">
            <option value="9" ${s.leagueFormat === '9' ? 'selected' : ''}>Quick Season (9 matches/team + Playoffs)</option>
            <option value="14" ${s.leagueFormat === '14' ? 'selected' : ''}>Full IPL Season (14 matches/team + Playoffs)</option>
          </select>
        </label>
      </div>
    </div>

    <div class="card">
      <h3>2. Choose Your Franchise</h3>
      <div class="team-grid">${teamTiles}</div>
    </div>

    <div class="grid-2">
      <div class="card">
        <h3>Play Online With Friends (Firebase Rooms)</h3>
        <p class="muted">Create a room code &amp; shareable link. Friends claim teams; AI runs the rest. The host can also skip straight to the Trade Window.</p>
        <div class="grid-2">
          <label class="field">Your Display Name
            <input id="mp-name" placeholder="e.g. Praveen" value="Praveen">
          </label>
          <label class="field">Room Code (to join)
            <input id="mp-code" placeholder="ABC123" value="${esc(urlRoom)}">
          </label>
        </div>
        <details style="margin:10px 0">
          <summary class="muted" style="cursor:pointer">How to enable Online Rooms (Free Firebase Config — 60 sec)</summary>
          <ol class="muted" style="padding-left:18px;margin:6px 0">
            <li>Go to <strong>console.firebase.google.com</strong> → Create a free project.</li>
            <li>Enable <strong>Firestore Database</strong> (Start in test mode).</li>
            <li>Project Settings → Add Web App → copy the <code>firebaseConfig</code> JSON &amp; paste below:</li>
          </ol>
          <textarea id="mp-fb" placeholder='{"apiKey":"...","authDomain":"...","projectId":"...","appId":"..."}'>${fbCfg ? esc(JSON.stringify(fbCfg, null, 2)) : ''}</textarea>
        </details>
        <div class="row">
          <button class="btn-gold" data-act="create-room">Create Online Room</button>
          <button data-act="join-room">Join Room</button>
        </div>
        ${lobbyMsg ? `<div class="alert alert-warn">${esc(lobbyMsg)}</div>` : ''}
      </div>

      <div class="card">
        <h3>Custom Player List (Optional)</h3>
        <p class="muted">Default loads our built-in 260-player rated database. To override, paste 180+ lines: <code>Name,TEAM,BAT/BOWL/AR/WK,overseas(1/0),rating</code></p>
        <textarea id="custom-csv" placeholder="Virat Kohli,RCB,BAT,0,95"></textarea>
        <div id="csv-msg" class="muted"></div>
      </div>
    </div>
  `;
}

function renderLobby() {
  const r = state.room;
  const link = shareRoomUrl(r.code);
  const taken = Object.entries(r.players || {});
  return `
    ${renderNav()}
    <div class="card" style="text-align:center">
      <h2>Online Room Lobby</h2>
      <div class="room-code">${esc(r.code)}</div>
      <p class="muted" style="margin-top:8px">Share this link with friends:<br><code>${esc(link)}</code></p>
      <div class="row" style="justify-content:center;margin:10px 0">
        <button data-act="copy-room-link">Copy Invite Link</button>
        ${r.isHost ? `<button class="btn-gold" data-act="host-start-room">Start Retention / Auction</button>` : ''}
        ${r.isHost ? `<button data-act="host-skip-trade">Skip Directly to Trade Window</button>` : ''}
      </div>
    </div>
    <div class="card">
      <h3>Connected Owners (${taken.length}/10)</h3>
      <div class="team-grid">
        ${teamDefs
          .map((t) => {
            const p = r.players?.[t.id];
            return `<div class="team-tile ${p ? 'selected' : ''}">
              ${crestSVG(t, 36)}
              <span class="meta">
                <span class="tname">${esc(t.name)}</span>
                <span class="tcity">${p ? `${esc(p.name)}${p.isHost ? ' (Host)' : ''}` : 'Computer AI'}</span>
              </span>
            </div>`;
          })
          .join('')}
      </div>
    </div>`;
}

function renderDatabase() {
  const q = dbFilter.q.trim().toLowerCase();
  const rows = basePlayers
    .filter((p) => {
      if (dbFilter.team !== 'ALL' && (dbFilter.team === 'FA' ? p.team !== '' : p.team !== dbFilter.team)) return false;
      if (dbFilter.role !== 'ALL' && p.role !== dbFilter.role) return false;
      if (dbFilter.tier !== 'ALL' && getTier(p.rating).label !== dbFilter.tier) return false;
      if (dbFilter.cap === 'CAPPED' && !p.capped) return false;
      if (dbFilter.cap === 'UNCAPPED' && p.capped) return false;
      if (q && !p.name.toLowerCase().includes(q) && !p.country.toLowerCase().includes(q)) return false;
      return true;
    })
    .sort((a, b) => b.rating - a.rating);

  return `
    ${renderNav()}
    <div class="card">
      <div class="between">
        <h2>Player Database &amp; Ratings (${rows.length})</h2>
        <span class="muted">Role-weighted overall ratings from BAT, BOWL, FIELD, WK, FORM &amp; EXP</span>
      </div>
      <div class="row" style="margin:10px 0">
        <input id="db-q" placeholder="Search player or country…" value="${esc(dbFilter.q)}">
        <select id="db-team">
          <option value="ALL">All Teams</option>
          <option value="FA" ${dbFilter.team === 'FA' ? 'selected' : ''}>Free Agents</option>
          ${teamDefs.map((t) => `<option value="${t.id}" ${dbFilter.team === t.id ? 'selected' : ''}>${t.id}</option>`).join('')}
        </select>
        <select id="db-role">
          <option value="ALL">All Roles</option>
          ${['BAT', 'WK', 'AR', 'BOWL'].map((r) => `<option value="${r}" ${dbFilter.role === r ? 'selected' : ''}>${r}</option>`).join('')}
        </select>
        <select id="db-tier">
          <option value="ALL">All Tiers</option>
          ${['Elite', 'World Class', 'Star', 'Good', 'Rising'].map((t) => `<option value="${t}" ${dbFilter.tier === t ? 'selected' : ''}>${t}</option>`).join('')}
        </select>
        <select id="db-cap">
          <option value="ALL">Capped &amp; Uncapped</option>
          <option value="CAPPED" ${dbFilter.cap === 'CAPPED' ? 'selected' : ''}>Capped Only</option>
          <option value="UNCAPPED" ${dbFilter.cap === 'UNCAPPED' ? 'selected' : ''}>Uncapped Only</option>
        </select>
      </div>
      <div class="table-wrapper" tabindex="0" role="region" aria-label="Player database">
        <table>
          <caption>IPL Auction Player Pool</caption>
          <thead>
            <tr><th>Player</th><th>Team</th><th>Role</th><th>Country</th><th>OVR</th><th>Tier</th><th>BAT</th><th>BOWL</th><th>FLD</th><th>FORM</th><th>EXP</th><th>Base</th></tr>
          </thead>
          <tbody>
            ${rows
              .slice(0, 120)
              .map((p) => {
                const tr = getTier(p.rating);
                return `<tr>
                  <th>${esc(p.name)}${p.overseas ? ' <span title="Overseas">✈️</span>' : ''}</th>
                  <td>${p.team || 'FA'}</td>
                  <td>${p.role}</td>
                  <td>${esc(p.country)}</td>
                  <td class="mono"><strong>${p.rating}</strong></td>
                  <td><span class="pill ${tr.cls}">${tr.label}</span></td>
                  <td class="mono">${p.bat}</td>
                  <td class="mono">${p.bowl}</td>
                  <td class="mono">${p.field}</td>
                  <td class="mono">${p.form}</td>
                  <td class="mono">${p.exp}</td>
                  <td class="mono">${cr(basePrice(p))}</td>
                </tr>`;
              })
              .join('')}
          </tbody>
        </table>
      </div>
      ${rows.length > 120 ? `<p class="muted">Showing top 120 of ${rows.length}. Use filters to narrow down.</p>` : ''}
    </div>`;
}

function renderRetention() {
  const me = myTeam();
  const s = state.settings;
  const kept = me.old.filter((p) => retentionPicked.has(p.id));
  const cost = retentionCost(kept, s.mode);
  const rtm = maxRtmForRetained(kept.length, s);
  const osCount = kept.filter((p) => p.overseas).length;
  const isMega = s.mode === 'mega';
  const tooManyMega = isMega && kept.length > (s.maxRetain || 5);
  const tooManyOS = osCount > MAX_OVERSEAS;
  const tooCostly = cost > s.purse - 5;
  const valid = !tooManyMega && !tooManyOS && !tooCostly;

  return `
    ${renderNav()}
    <div class="card">
      <div class="between">
        <div class="row">${crestSVG(me, 48)}<div><h2>${esc(me.name)} — Retention Room</h2><span class="muted">${isMega ? `Mega Auction: retain up to ${s.maxRetain || 5} players (${s.rtmRule === 'house3' ? 'House rule: 5→1, 2→3 RTM' : 'Standard: RTM = 6 − retained'})` : 'Mini Auction: unlimited retentions within purse, no RTM'}</span></div></div>
        <div class="row">
          <button class="btn-ghost" data-act="host-skip-trade">Skip to Trade Window</button>
          <button class="btn-gold btn-lg" data-act="confirm-retain" ${valid ? '' : 'disabled'}>Confirm &amp; Enter Auction</button>
        </div>
      </div>

      <div class="kpi-strip" style="margin-top:12px">
        <div class="kpi"><div class="label">Retained</div><div class="val">${kept.length}${isMega ? ' / ' + (s.maxRetain || 5) : ''}</div></div>
        <div class="kpi"><div class="label">RTM Cards</div><div class="val gold">${rtm}</div></div>
        <div class="kpi"><div class="label">Retention Cost</div><div class="val">${cr(cost)}</div></div>
        <div class="kpi"><div class="label">Purse Left</div><div class="val gold">${cr(fix(s.purse - cost))}</div></div>
        <div class="kpi"><div class="label">Overseas Kept</div><div class="val">${osCount} / ${MAX_OVERSEAS}</div></div>
      </div>

      ${tooManyMega ? `<div class="alert alert-err">Mega auction allows up to ${s.maxRetain || 5} retentions.</div>` : ''}
      ${tooManyOS ? `<div class="alert alert-err">Maximum 8 overseas players allowed.</div>` : ''}
      ${tooCostly ? `<div class="alert alert-err">Leave at least ₹5 cr purse for the auction.</div>` : ''}

      <div class="ret-list">
        ${me.old
          .map((p) => {
            const on = retentionPicked.has(p.id);
            const tr = getTier(p.rating);
            const idx = kept.findIndex((x) => x.id === p.id);
            const slotCost = isMega ? (on ? MEGA_SLABS[idx] ?? 10 : MEGA_SLABS[kept.length] ?? 10) : null;
            return `<label class="ret-item ${on ? 'checked' : ''}">
              <input type="checkbox" data-ret-id="${p.id}" ${on ? 'checked' : ''}>
              <div style="flex:1;min-width:0">
                <div><strong>${esc(p.name)}</strong> ${p.overseas ? '✈️' : ''}</div>
                <div class="muted">${p.role} · Age ${p.age} · ${esc(p.country)} ${isMega && on ? `· <strong>${cr(slotCost)}</strong>` : ''}</div>
              </div>
              <span class="pill ${tr.cls}">${p.rating}</span>
            </label>`;
          })
          .join('')}
      </div>
    </div>`;
}

function renderAuction() {
  const me = myTeam();
  const banner = state.soldBanner
    ? `<div class="sold-banner ${state.soldBanner.type}">${esc(state.soldBanner.text)}</div>`
    : '';

  // RTM Decision Prompt
  if (state.rtmPending) {
    const { player: p, winnerId, bid } = state.rtmPending;
    const winT = getTeam(winnerId);
    return `
      ${renderNav()}
      <div class="stage">
        <span class="pill tier-world">RIGHT TO MATCH (RTM)</span>
        <h1 style="margin-top:8px">${esc(p.name)}</h1>
        <p class="muted">${esc(winT.name)} won the bid at <strong>${cr(bid)}</strong>. You have <strong>${me.rtm}</strong> RTM card(s) left.</p>
        <div class="stage-price">${cr(bid)}</div>
        <div class="row" style="justify-content:center;margin-top:14px">
          <button class="btn-gold btn-lg" data-act="use-rtm">Use RTM &amp; Match ${cr(bid)}</button>
          <button class="btn-red btn-lg" data-act="skip-rtm">Let ${esc(winT.short)} Take Him</button>
        </div>
      </div>`;
  }

  const lot = state.lot;
  if (!lot) {
    return `${renderNav()}<div class="card" style="text-align:center"><h2>Preparing next lot…</h2></div>`;
  }
  const p = lot.p;
  const lead = lot.leadId ? getTeam(lot.leadId) : null;
  const ask = nextAskPrice(lot);
  const tr = getTier(p.rating);
  const canBid = lot.leadId !== me.id && maxSpendable(me) >= ask && canFitPlayer(me, p);
  const pct = Math.max(0, Math.min(100, (lot.left / (state.settings.timer || 10)) * 100));

  return `
    ${renderNav()}
    ${banner}
    <div class="kpi-strip">
      <div class="kpi"><div class="label">${esc(me.short)} Purse</div><div class="val gold">${cr(me.purse)}</div></div>
      <div class="kpi"><div class="label">Squad</div><div class="val">${me.squad.length} / ${MAX_SQUAD}</div></div>
      <div class="kpi"><div class="label">Overseas</div><div class="val">${me.squad.filter((x) => x.overseas).length} / ${MAX_OVERSEAS}</div></div>
      <div class="kpi"><div class="label">RTM Left</div><div class="val">${me.rtm}</div></div>
      <div class="kpi"><div class="label">Lots Remaining</div><div class="val">${state.pool.length}</div></div>
    </div>

    <div class="grid-2" style="grid-template-columns:minmax(0,2fr) minmax(260px,1fr)">
      <div class="stage">
        ${totalLotsAtStart > 0 ? `<div class="between" style="font-size:12px"><span class="muted">LOT <strong>${totalLotsAtStart - state.pool.length}</strong> / ${totalLotsAtStart}</span><span class="muted">${esc(lot.setLabel)}</span></div><div class="set-progress"><div style="width:${Math.min(100, ((totalLotsAtStart - state.pool.length) / totalLotsAtStart) * 100)}%"></div></div>` : ''}
        <div class="row" style="justify-content:center;gap:6px">
          <span class="pill ${tr.cls}">${tr.label} · ${p.rating}</span>
          <span class="pill ${p.capped ? 'tier-star' : 'tier-good'}">${p.capped ? 'Capped' : 'Uncapped'}</span>
          <span class="pill tier-star">${p.role}</span>
          ${p.overseas ? '<span class="pill tier-world">Overseas ✈️</span>' : '<span class="pill tier-good">India</span>'}
          ${p.team ? `<span class="pill tier-rising">Ex-${esc(p.team)}</span>` : ''}
        </div>
        <h1 style="margin-top:8px">${esc(p.name)}</h1>
        <div class="muted">${esc(p.country)} · Age ${p.age} · Base ${cr(basePrice(p))}</div>

        <div class="attr-grid">
          <div class="attr"><div class="ak">BAT</div><div class="av">${p.bat}</div></div>
          <div class="attr"><div class="ak">BOWL</div><div class="av">${p.bowl}</div></div>
          <div class="attr"><div class="ak">FIELD</div><div class="av">${p.field}</div></div>
          <div class="attr"><div class="ak">FORM</div><div class="av">${p.form}</div></div>
          <div class="attr"><div class="ak">EXP</div><div class="av">${p.exp}</div></div>
        </div>

        <div class="stage-price">${cr(lead ? lot.bid : basePrice(p))}</div>
        <div style="min-height:36px">${lead ? teamBadge(lead, 32) + ` <span class="muted">leading bid</span>` : `<span class="muted">Opening at base price</span>`}</div>

        <div class="bid-war" aria-label="Recent bids on this player">
          ${(lot.bidHistory || []).map((b, i) => `<span class="bid-chip ${i === 0 ? 'latest' : ''}">${esc(b.teamId)} ${cr(b.bid)}</span>`).join('')}
        </div>

        <div class="timer-bar" aria-label="Bid countdown timer">
          <div class="timer-fill ${lot.left <= 3 ? 'low' : ''}" style="width:${pct}%"></div>
        </div>
        <div class="muted mono" style="margin-bottom:12px">Closing in <strong>${lot.left}s</strong></div>

        <div class="row" style="justify-content:center">
          <button class="btn-gold btn-lg" data-act="bid" ${canBid ? '' : 'disabled'}>Bid ${cr(ask)}</button>
          <button class="btn-ghost" data-act="pass">Pass Lot</button>
          <button class="btn-green" data-act="quick-finish">Auto-Finish Auction</button>
        </div>
        <div class="muted" style="margin-top:8px;font-size:11.5px">Shortcuts: <span class="kbd">Space</span> Bid · <span class="kbd">P</span> Pass · <span class="kbd">M</span> Sound</div>
        ${!canBid && lot.leadId !== me.id ? `<div class="muted" style="margin-top:6px">Max spendable (keeping reserve for 18 players): ${cr(maxSpendable(me))}</div>` : ''}
      </div>

      <div class="card" style="margin:0">
        <h3>Recent Activity</h3>
        <div class="log-list">
          ${state.soldLog.length
            ? state.soldLog.slice(0, 14).map((e) =>
                e.type === 'unsold'
                  ? `<div class="log-item">❌ <strong>${esc(e.player)}</strong> (${e.role}, ${e.rating}) — Unsold</div>`
                  : `<div class="log-item">${e.type === 'rtm' ? '🟣 RTM' : '✅ SOLD'} <strong>${esc(e.player)}</strong> → ${esc(e.teamId)} (${cr(e.price)})</div>`
              ).join('')
            : '<div class="muted">Bids will appear here as lots close.</div>'}
        </div>
      </div>
    </div>

    <div class="card" style="margin-top:14px">
      <h3>All Franchise Purses</h3>
      <div class="row">
        ${state.teams
          .map((t) => `<span class="pill ${t.id === me.id ? 'tier-elite' : 'tier-rising'}">${esc(t.id)}: ${cr(t.purse)} (${t.squad.length})</span>`)
          .join('')}
      </div>
    </div>`;
}

function renderUnsold() {
  const me = myTeam();
  const need = Math.max(0, MIN_SQUAD - me.squad.length);
  const sorted = [...state.unsold].sort((a, b) => b.rating - a.rating);

  return `
    ${renderNav()}
    <div class="card">
      <div class="between">
        <div>
          <h2>Unsold Round — 50% Discount</h2>
          <p class="muted">You have <strong>${me.squad.length}</strong> players and <strong>${cr(me.purse)}</strong>. ${need > 0 ? `Buy <strong>${need}</strong> more to hit the 18-player minimum.` : 'You reached 18 players — you can still grab bargains or continue!'}</p>
        </div>
        <div class="row">
          <button class="btn-green" data-act="auto-fill-me">Auto-Fill to 18</button>
          <button class="btn-gold" data-act="go-trade" ${me.squad.length >= MIN_SQUAD ? '' : 'disabled'}>Go to Trade Window</button>
          <button data-act="start-season" ${me.squad.length >= MIN_SQUAD ? '' : 'disabled'}>Start Season</button>
        </div>
      </div>
      <div class="table-wrapper" tabindex="0" role="region" aria-label="Unsold players">
        <table>
          <caption>Available Unsold Players (Half Base Price)</caption>
          <thead><tr><th>Player</th><th>Role</th><th>Country</th><th>OVR</th><th>Half Price</th><th>Action</th></tr></thead>
          <tbody>
            ${sorted
              .map((p) => {
                const disc = unsoldDiscountPrice(p, 0.5);
                const ok = canFitPlayer(me, p) && me.purse >= disc;
                return `<tr>
                  <th>${esc(p.name)} ${p.overseas ? '✈️' : ''}</th>
                  <td>${p.role}</td>
                  <td>${esc(p.country)}</td>
                  <td class="mono">${p.rating}</td>
                  <td class="mono">${cr(disc)}</td>
                  <td><button class="btn-sm btn-gold" data-buy-unsold="${p.id}" ${ok ? '' : 'disabled'}>Sign</button></td>
                </tr>`;
              })
              .join('') || '<tr><td colspan="6" class="muted">No unsold players remaining.</td></tr>'}
          </tbody>
        </table>
      </div>
    </div>`;
}

function renderSquads() {
  const me = myTeam();
  const viewId = squadViewTeamId || me?.id || state.teams[0]?.id;
  const team = getTeam(viewId);
  const xi = getTeamXI(team);
  const xiSet = new Set(xi.map((p) => p.id));

  return `
    ${renderNav()}
    <div class="card">
      <div class="between">
        <h2>Franchise Squads &amp; Playing XI</h2>
        <div class="row">
          ${state.teams
            .map((t) => `<button class="btn-sm ${t.id === viewId ? 'btn-gold' : ''}" data-squad-team="${t.id}">${esc(t.id)}</button>`)
            .join('')}
        </div>
      </div>
      <div class="kpi-strip" style="margin-top:12px">
        <div class="kpi"><div class="label">Franchise</div><div class="val">${esc(team.short)}</div></div>
        <div class="kpi"><div class="label">Squad Size</div><div class="val">${team.squad.length} / ${MAX_SQUAD}</div></div>
        <div class="kpi"><div class="label">Overseas</div><div class="val">${team.squad.filter((x) => x.overseas).length} / ${MAX_OVERSEAS}</div></div>
        <div class="kpi"><div class="label">Purse Left</div><div class="val gold">${cr(team.purse)}</div></div>
        <div class="kpi"><div class="label">XI Selected</div><div class="val">${xi.length} / 11</div></div>
      </div>
      <div class="table-wrapper" tabindex="0" role="region" aria-label="Squad list">
        <table>
          <caption>${esc(team.name)} (${team.id}) Roster</caption>
          <thead><tr><th>Player</th><th>Role</th><th>Country</th><th>OVR</th><th>Tier</th><th>Status</th>${team.id === me.id ? '<th>Playing XI</th>' : ''}</tr></thead>
          <tbody>
            ${[...team.squad]
              .sort((a, b) => b.rating - a.rating)
              .map((p) => {
                const tr = getTier(p.rating);
                const inXI = xiSet.has(p.id);
                return `<tr class="${inXI ? 'me-row' : ''}">
                  <th>${esc(p.name)} ${p.overseas ? '✈️' : ''}</th>
                  <td>${p.role}</td>
                  <td>${esc(p.country)}</td>
                  <td class="mono"><strong>${p.rating}</strong></td>
                  <td><span class="pill ${tr.cls}">${tr.label}</span></td>
                  <td>${p.retained ? 'Retained' : p.acquiredFor ? cr(p.acquiredFor) : '—'}</td>
                  ${team.id === me.id ? `<td><button class="btn-sm ${inXI ? 'btn-green' : 'btn-ghost'}" data-toggle-xi="${p.id}">${inXI ? 'In XI' : 'Bench'}</button></td>` : ''}
                </tr>`;
              })
              .join('')}
          </tbody>
        </table>
      </div>
    </div>`;
}

function renderTrade() {
  const me = myTeam();
  const others = state.teams.filter((t) => t.id !== me.id);
  if (!tradeDraft.toTeamId || tradeDraft.toTeamId === me.id) tradeDraft.toTeamId = others[0]?.id || '';
  const partner = getTeam(tradeDraft.toTeamId);

  return `
    ${renderNav()}
    <div class="card">
      <div class="between">
        <div>
          <h2>Trade Window</h2>
          <p class="muted">Swap players or add cash between franchises. Both teams must keep valid squads &amp; max 8 overseas.</p>
        </div>
        <button class="btn-gold btn-lg" data-act="start-season">Finish Trades &amp; Start Season</button>
      </div>
      <div class="grid-2" style="margin-top:12px">
        <div class="card" style="margin:0;background:var(--card-2)">
          <h3>Your Offer (${esc(me.short)} · Purse ${cr(me.purse)})</h3>
          <label class="field">Player You Send
            <select id="tr-give">
              <option value="">None (Cash-only deal)</option>
              ${[...me.squad].sort((a, b) => b.rating - a.rating).map((p) => `<option value="${p.id}" ${tradeDraft.giveId === p.id ? 'selected' : ''}>${esc(p.name)} (${p.role}, ${p.rating})${p.overseas ? ' ✈️' : ''}</option>`).join('')}
            </select>
          </label>
          <label class="field" style="margin-top:8px">Cash You Pay (+₹ cr) or Receive (−₹ cr)
            <input id="tr-cash" type="number" step="0.5" value="${tradeDraft.cash}">
          </label>
        </div>
        <div class="card" style="margin:0;background:var(--card-2)">
          <h3>Partner Franchise</h3>
          <label class="field">Select Team
            <select id="tr-team">
              ${others.map((t) => `<option value="${t.id}" ${t.id === partner?.id ? 'selected' : ''}>${esc(t.name)} (${cr(t.purse)})</option>`).join('')}
            </select>
          </label>
          <label class="field" style="margin-top:8px">Player You Receive
            <select id="tr-recv">
              <option value="">None (Cash-only deal)</option>
              ${[...(partner?.squad || [])].sort((a, b) => b.rating - a.rating).map((p) => `<option value="${p.id}" ${tradeDraft.recvId === p.id ? 'selected' : ''}>${esc(p.name)} (${p.role}, ${p.rating})${p.overseas ? ' ✈️' : ''}</option>`).join('')}
            </select>
          </label>
        </div>
      </div>
      <div class="row" style="margin-top:12px">
        <button class="btn-gold" data-act="propose-trade">Propose Trade</button>
      </div>
      ${tradeDraft.msg ? `<div class="alert ${tradeDraft.ok ? 'alert-ok' : 'alert-err'}">${esc(tradeDraft.msg)}</div>` : ''}
    </div>
    <div class="card">
      <h3>Completed Trades (${state.trades?.history?.length || 0})</h3>
      ${(state.trades?.history || []).length
        ? `<div class="log-list">${state.trades.history.map((h) => `<div class="log-item">🔁 ${esc(h.summary)}</div>`).join('')}</div>`
        : '<p class="muted">No trades completed yet.</p>'}
    </div>`;
}

function renderLeaderTable(title, list, valFn, suffix = '') {
  return `
    <div class="card" style="margin:0">
      <h3>${title}</h3>
      <div class="table-wrapper" style="max-block-size:290px">
        <table>
          <thead><tr><th>#</th><th>Player</th><th>Team</th><th>Value</th></tr></thead>
          <tbody>
            ${list.slice(0, 5).map((p, i) => `<tr><td>${i + 1}</td><th>${esc(p.name)}</th><td>${esc(p.teamId)}</td><td class="mono"><strong>${valFn(p)}${suffix}</strong></td></tr>`).join('') || '<tr><td colspan="4" class="muted">No stats yet</td></tr>'}
          </tbody>
        </table>
      </div>
    </div>`;
}

function renderSeason() {
  const s = state.season;
  if (!s) return renderHome();
  const me = myTeam();
  const champ = s.champId ? getTeam(s.champId) : null;
  const tbl = getPointsTable(state.teams);
  const allP = getAllSeasonPlayers(state.teams);

  const orange = [...allP].filter((p) => p.stats.runs > 0).sort((a, b) => b.stats.runs - a.stats.runs);
  const purple = [...allP].filter((p) => p.stats.wickets > 0).sort((a, b) => b.stats.wickets - a.stats.wickets || a.econ - b.econ);
  const mvp = [...allP].filter((p) => p.mvp > 0).sort((a, b) => b.mvp - a.mvp);
  const emerging = [...allP].filter((p) => (p.age <= 24 || p.rating < 80) && p.mvp > 0).sort((a, b) => b.mvp - a.mvp);
  const bestSR = [...allP].filter((p) => p.stats.balls >= 60).sort((a, b) => b.sr - a.sr);
  const sixes = [...allP].filter((p) => p.stats.sixes > 0).sort((a, b) => b.stats.sixes - a.stats.sixes);

  const card = s.lastCard;
  const totalGames = s.games.length + 4;
  const progress = Math.min(totalGames, s.i);

  return `
    ${renderNav()}
    <div class="card">
      <div class="between">
        <div>
          <h2>${champ ? `🏆 ${esc(champ.name)} Are IPL Champions!` : `IPL Season (${progress} / ${totalGames} played)`}</h2>
          <span class="muted">${champ ? 'Final standings &amp; official season awards below.' : 'Match-by-match live points table, Orange Cap &amp; Purple Cap.'}</span>
        </div>
        <div class="row">
          ${champ ? '' : `<button class="btn-gold" data-act="next-match">Next Match</button>
          <button class="${autoPlayTimer ? 'btn-red' : 'btn-green'}" data-act="toggle-auto">${autoPlayTimer ? 'Pause Autoplay' : 'Autoplay'}</button>
          <button class="btn-ghost" data-act="skip-season">Skip to Final</button>`}
          <button data-act="new-season-reset">New Auction</button>
        </div>
      </div>

      ${card
        ? `<div class="score-hero" style="margin-top:12px">
            <div>${teamBadge(getTeam(card.teamA.id), 36)}<div class="score-big">${esc(card.teamA.score)} <span class="muted" style="font-size:1rem">(${esc(card.teamA.overs)})</span></div><div class="muted">${card.teamA.topBat.map((b) => `${esc(b.name)} ${b.runs}(${b.balls})`).join(' · ')}</div></div>
            <div><span class="pill ${card.isPlayoff ? 'tier-elite' : 'tier-star'}">${esc(card.label)}</span><div style="margin-top:6px;font-weight:700">${esc(card.winId)} won<br><span class="muted">by ${esc(card.margin)}</span></div></div>
            <div>${teamBadge(getTeam(card.teamB.id), 36)}<div class="score-big">${esc(card.teamB.score)} <span class="muted" style="font-size:1rem">(${esc(card.teamB.overs)})</span></div><div class="muted">${card.teamB.topBat.map((b) => `${esc(b.name)} ${b.runs}(${b.balls})`).join(' · ')}</div></div>
          </div>`
        : '<div class="alert alert-warn">Click <strong>Next Match</strong> or <strong>Autoplay</strong> to kick off the season!</div>'}
    </div>

    <div class="grid-2" style="grid-template-columns:minmax(0,1.4fr) minmax(280px,1fr)">
      <div class="card" style="margin:0">
        <h3>Points Table</h3>
        <div class="table-wrapper" tabindex="0" role="region" aria-label="Points table">
          <table>
            <caption>Top 4 Qualify for Playoffs</caption>
            <thead><tr><th>#</th><th>Team</th><th>P</th><th>W</th><th>L</th><th>NRR</th><th>Pts</th></tr></thead>
            <tbody>
              ${tbl
                .map(
                  (t, i) => `<tr class="${i < 4 ? 'q-zone' : ''} ${t.id === me.id ? 'me-row' : ''}">
                  <td>${i + 1}</td>
                  <th>${teamBadge(t, 24)}</th>
                  <td class="mono">${t.P}</td>
                  <td class="mono">${t.W}</td>
                  <td class="mono">${t.L}</td>
                  <td class="mono">${teamNRR(t) >= 0 ? '+' : ''}${teamNRR(t).toFixed(2)}</td>
                  <td class="mono"><strong>${t.pts}</strong></td>
                </tr>`
                )
                .join('')}
            </tbody>
          </table>
        </div>
      </div>

      <div class="card" style="margin:0">
        <h3>Match Feed</h3>
        <div class="log-list">
          ${s.log.length ? s.log.slice(0, 12).map((l) => `<div class="log-item">${esc(l)}</div>`).join('') : '<div class="muted">No matches played yet.</div>'}
        </div>
      </div>
    </div>

    <div class="grid-3" style="margin-top:14px">
      ${renderLeaderTable('🟠 Orange Cap (Runs)', orange, (p) => p.stats.runs)}
      ${renderLeaderTable('🟣 Purple Cap (Wickets)', purple, (p) => p.stats.wickets)}
      ${renderLeaderTable('🏆 Player of the Season', mvp, (p) => p.mvp)}
      ${champ ? renderLeaderTable('🌟 Emerging Player', emerging, (p) => p.mvp) : ''}
      ${champ ? renderLeaderTable('⚡ Best Strike Rate (60+ balls)', bestSR, (p) => p.sr, '') : ''}
      ${champ ? renderLeaderTable('💥 Most Sixes', sixes, (p) => p.stats.sixes) : ''}
    </div>`;
}

function render() {
  let html = '';
  if (state.screen === 'home') html = renderHome();
  else if (state.screen === 'lobby') html = renderLobby();
  else if (state.screen === 'database') html = renderDatabase();
  else if (state.screen === 'retention') html = renderRetention();
  else if (state.screen === 'auction') html = renderAuction();
  else if (state.screen === 'unsold') html = renderUnsold();
  else if (state.screen === 'squads') html = renderSquads();
  else if (state.screen === 'trade') html = renderTrade();
  else if (state.screen === 'season') html = renderSeason();
  else html = renderHome();
  appEl.innerHTML = html;
}

function startAuctionTimer() {
  if (auctionTimer) clearInterval(auctionTimer);
  auctionTimer = setInterval(() => {
    if (state.screen !== 'auction' || !state.lot || state.rtmPending) return;
    if (Math.random() < 0.58 && stepAiBid(state)) {
      sfxBid();
      render();
      return;
    }
    state.lot.left -= 1;
    if (state.lot.left > 0 && state.lot.left <= 3) sfxTick();
    if (state.lot.left <= 0) {
      closeCurrentLot();
    } else {
      render();
    }
  }, 850);
}

function advanceAuction() {
  const lot = nextLot(state);
  if (!lot) {
    stopTimers();
    state.teams.forEach((t) => {
      if (t.id !== state.myTeamId) autoFillTeam(state, t, 0.5);
    });
    state.screen = 'unsold';
    persist();
    render();
    return;
  }
  state.screen = 'auction';
  render();
  startAuctionTimer();
}

function closeCurrentLot() {
  if (auctionTimer) { clearInterval(auctionTimer); auctionTimer = null; }
  const res = resolveCurrentLot(state, true);
  if (res.outcome === 'rtm_prompt') {
    sfxRtm();
    render();
    return;
  }
  if (res.outcome === 'sold') { sfxSold(); showBanner('sold', `🔨 SOLD! ${res.player.name} → ${res.team.name} (${cr(res.bid)})`); }
  else if (res.outcome === 'rtm_ai') { sfxRtm(); showBanner('rtm', `🟣 RTM! ${res.team.name} retained ${res.player.name} (${cr(res.bid)})`); }
  else if (res.outcome === 'unsold') { sfxUnsold(); showBanner('unsold', `UNSOLD: ${res.player.name}`); }
  persist();
  render();
  nextLotTimeout = setTimeout(() => advanceAuction(), 950);
}

function readSetupFromDom() {
  const mode = document.getElementById('set-mode')?.value || state.settings.mode;
  const purse = Math.max(60, Number(document.getElementById('set-purse')?.value) || 130);
  const timer = Math.max(4, Math.min(20, Number(document.getElementById('set-timer')?.value) || 10));
  const rtmRule = document.getElementById('set-rtm')?.value || state.settings.rtmRule;
  const leagueFormat = document.getElementById('set-league')?.value || state.settings.leagueFormat;
  state.settings = { ...state.settings, mode, purse, timer, rtmRule, leagueFormat };

  const csvEl = document.getElementById('custom-csv');
  if (csvEl && csvEl.value.trim()) {
    const parsed = parseCustomCSV(csvEl.value);
    if (!parsed.ok) {
      document.getElementById('csv-msg').textContent = parsed.error;
      return false;
    }
    state.allPlayers = parsed.players;
  } else {
    state.allPlayers = basePlayers.map((p) => hydratePlayer(p));
  }
  return true;
}

function initFreshGame(goToTradeDirectly = false) {
  stopTimers();
  if (!readSetupFromDom()) return;
  state.myTeamId = selectedTeamId;
  state.teams = createNewTeams(teamDefs, state.allPlayers, state.settings.purse);
  state.trades = { offers: [], history: [] };
  state.season = null;
  state.soldBanner = null;
  state.rtmPending = null;

  if (goToTradeDirectly) {
    skipToTradeWindowLoadCurrentSquads(state);
    persist();
    render();
    return;
  }

  // Pre-select suggested retentions
  const me = myTeam();
  retentionPicked = new Set();
  let running = 0;
  me.old.forEach((p, idx) => {
    if (state.settings.mode === 'mega') {
      if (idx < 4) retentionPicked.add(p.id);
    } else if (running + 4 < state.settings.purse - 12 && idx < 10) {
      retentionPicked.add(p.id);
      running += 4;
    }
  });
  state.screen = 'retention';
  persist();
  render();
}

function parseFbInput() {
  const txt = document.getElementById('mp-fb')?.value?.trim();
  if (!txt) return getSavedConfig();
  try {
    return JSON.parse(txt);
  } catch {
    throw new Error('Firebase config JSON is invalid.');
  }
}

// Event Delegation
document.addEventListener('click', async (e) => {
  const btn = e.target.closest('[data-act], [data-pick-team], [data-buy-unsold], [data-squad-team], [data-toggle-xi]');
  if (!btn || btn.disabled) return;

  if (btn.dataset.pickTeam) {
    selectedTeamId = btn.dataset.pickTeam;
    render();
    return;
  }
  if (btn.dataset.buyUnsold) {
    const res = buyUnsoldPlayer(state, myTeam(), btn.dataset.buyUnsold, 0.5);
    if (res.ok) persist();
    render();
    return;
  }
  if (btn.dataset.squadTeam) {
    squadViewTeamId = btn.dataset.squadTeam;
    render();
    return;
  }
  if (btn.dataset.toggleXi) {
    const me = myTeam();
    const id = btn.dataset.toggleXi;
    const xi = new Set(me.xiIds);
    if (xi.has(id)) {
      if (xi.size > 1) xi.delete(id);
    } else if (xi.size < 11) {
      const p = me.squad.find((x) => x.id === id);
      const osInXI = [...xi].filter((x) => me.squad.find((y) => y.id === x)?.overseas).length;
      if (!p.overseas || osInXI < 4) xi.add(id);
    }
    me.xiIds = [...xi];
    persist();
    render();
    return;
  }

  const act = btn.dataset.act;
  if (act === 'go-home') { stopTimers(); state.screen = 'home'; render(); }
  else if (act === 'go-db') { stopTimers(); state.screen = 'database'; render(); }
  else if (act === 'go-squads') { stopTimers(); state.screen = 'squads'; render(); }
  else if (act === 'go-trade') { stopTimers(); state.screen = 'trade'; render(); }
  else if (act === 'go-season') { stopTimers(); state.screen = 'season'; render(); }
  else if (act === 'start-new') initFreshGame(false);
  else if (act === 'host-skip-trade') {
    if (state.teams.length === 0) initFreshGame(true);
    else { stopTimers(); skipToTradeWindowLoadCurrentSquads(state); persist(); render(); }
  }
  else if (act === 'continue-save') {
    const saved = loadGame();
    if (saved?.snapshot) {
      state = { ...state, ...saved.snapshot, allPlayers: basePlayers.map((p) => hydratePlayer(p)) };
      render();
      if (state.screen === 'auction' && state.lot) startAuctionTimer();
    }
  }
  else if (act === 'toggle-mute') { toggleMute(); render(); }
  else if (act === 'confirm-retain') {
    applyRetentions(state, [...retentionPicked]);
    totalLotsAtStart = state.pool.length;
    state.soldBanner = null;
    advanceAuction();
  }
  else if (act === 'bid') {
    if (!state.lot) return;
    const me = myTeam();
    const ask = nextAskPrice(state.lot);
    if (maxSpendable(me) >= ask && canFitPlayer(me, state.lot.p)) {
      state.lot.bid = ask;
      state.lot.leadId = me.id;
      state.lot.left = state.settings.timer || 10;
      state.lot.bidHistory = [{ teamId: me.id, bid: ask }, ...(state.lot.bidHistory || [])].slice(0, 6);
      sfxBid();
      render();
    }
  }
  else if (act === 'pass') {
    if (auctionTimer) { clearInterval(auctionTimer); auctionTimer = null; }
    while (stepAiBid(state)) {}
    closeCurrentLot();
  }
  else if (act === 'quick-finish') {
    stopTimers();
    finishAuctionQuick(state);
    state.screen = 'unsold';
    persist();
    render();
  }
  else if (act === 'use-rtm') {
    const { player, bid } = state.rtmPending;
    const me = myTeam();
    me.rtm -= 1;
    me.squad.push({ ...player, acquiredFor: bid, retained: false });
    me.purse = fix(me.purse - bid);
    state.soldLog.unshift({ type: 'rtm', player: player.name, teamId: me.id, teamName: me.name, price: bid });
    showBanner('rtm', `RTM USED! ${player.name} stays with ${me.name} (${cr(bid)})`);
    state.rtmPending = null;
    persist();
    advanceAuction();
  }
  else if (act === 'skip-rtm') {
    const { player, winnerId, bid } = state.rtmPending;
    const winT = getTeam(winnerId);
    winT.squad.push({ ...player, acquiredFor: bid, retained: false });
    winT.purse = fix(winT.purse - bid);
    state.soldLog.unshift({ type: 'sold', player: player.name, teamId: winT.id, teamName: winT.name, price: bid });
    showBanner('sold', `SOLD! ${player.name} → ${winT.name} (${cr(bid)})`);
    state.rtmPending = null;
    persist();
    advanceAuction();
  }
  else if (act === 'auto-fill-me') {
    autoFillTeam(state, myTeam(), 0.5);
    persist();
    render();
  }
  else if (act === 'propose-trade') {
    const giveId = document.getElementById('tr-give')?.value || '';
    const recvId = document.getElementById('tr-recv')?.value || '';
    const toTeamId = document.getElementById('tr-team')?.value || '';
    const cash = Number(document.getElementById('tr-cash')?.value) || 0;
    tradeDraft = { toTeamId, giveId, recvId, cash, msg: '', ok: false };
    const check = evaluateTradeOffer(state, {
      fromTeamId: state.myTeamId,
      toTeamId,
      givePlayerId: giveId,
      receivePlayerId: recvId,
      cashDelta: cash,
    });
    if (!check.ok) {
      tradeDraft.msg = check.reason;
      render();
      return;
    }
    const ai = aiAcceptsTrade(check);
    if (!ai.accepted) {
      tradeDraft.msg = ai.note;
      render();
      return;
    }
    executeTrade(state, check);
    tradeDraft = { toTeamId, giveId: '', recvId: '', cash: 0, msg: ai.note, ok: true };
    persist();
    render();
  }
  else if (act === 'start-season') {
    stopTimers();
    state.teams.forEach((t) => { if (t.squad.length < MIN_SQUAD) autoFillTeam(state, t, 0.5); });
    initSeason(state, state.settings.leagueFormat);
    persist();
    render();
  }
  else if (act === 'next-match') {
    playNextMatch(state);
    persist();
    render();
  }
  else if (act === 'toggle-auto') {
    if (autoPlayTimer) {
      clearInterval(autoPlayTimer);
      autoPlayTimer = null;
    } else {
      autoPlayTimer = setInterval(() => {
        playNextMatch(state);
        if (state.season?.champId) {
          clearInterval(autoPlayTimer);
          autoPlayTimer = null;
        }
        persist();
        render();
      }, 650);
    }
    render();
  }
  else if (act === 'skip-season') {
    stopTimers();
    while (state.season && !state.season.champId) playNextMatch(state);
    persist();
    render();
  }
  else if (act === 'new-season-reset') {
    stopTimers();
    clearSave();
    stopRoomListener();
    state.room = null;
    state.teams = [];
    state.season = null;
    state.screen = 'home';
    render();
  }
  else if (act === 'create-room') {
    try {
      lobbyMsg = 'Creating room…'; render();
      readSetupFromDom();
      const cfg = parseFbInput();
      const name = document.getElementById('mp-name')?.value?.trim() || 'Host';
      const room = await createOnlineRoom(name, state.settings, selectedTeamId, cfg);
      state.myTeamId = selectedTeamId;
      state.room = { ...room, isHost: true };
      lobbyMsg = '';
      state.screen = 'lobby';
      subscribeRoom(room.code, (data) => {
        state.room = { ...state.room, ...data };
        if (state.screen === 'lobby') render();
      });
      render();
    } catch (err) {
      lobbyMsg = err.message || 'Could not create room. Check your Firebase config.';
      render();
    }
  }
  else if (act === 'join-room') {
    try {
      lobbyMsg = 'Joining room…'; render();
      const cfg = parseFbInput();
      const name = document.getElementById('mp-name')?.value?.trim() || 'Player';
      const code = document.getElementById('mp-code')?.value?.trim().toUpperCase();
      if (!code) throw new Error('Enter a 6-character room code.');
      const room = await joinOnlineRoom(code, name, selectedTeamId, cfg);
      state.myTeamId = selectedTeamId;
      state.settings = { ...state.settings, ...(room.settings || {}) };
      state.room = { ...room, isHost: false };
      lobbyMsg = '';
      state.screen = 'lobby';
      subscribeRoom(code, (data) => {
        state.room = { ...state.room, ...data };
        if (data.snapshot && !state.room.isHost && data.phase && data.phase !== 'lobby') {
          state = { ...state, ...data.snapshot, room: state.room, allPlayers: basePlayers.map((p) => hydratePlayer(p)) };
        }
        render();
      });
      render();
    } catch (err) {
      lobbyMsg = err.message || 'Could not join room.';
      render();
    }
  }
  else if (act === 'copy-room-link' && state.room?.code) {
    navigator.clipboard?.writeText(shareRoomUrl(state.room.code)).catch(() => {});
  }
  else if (act === 'host-start-room') {
    initFreshGame(false);
  }
});

document.addEventListener('change', (e) => {
  const t = e.target;
  if (t.dataset?.retId) {
    if (t.checked) retentionPicked.add(t.dataset.retId);
    else retentionPicked.delete(t.dataset.retId);
    render();
  } else if (t.id === 'db-team') { dbFilter.team = t.value; render(); }
  else if (t.id === 'db-role') { dbFilter.role = t.value; render(); }
  else if (t.id === 'db-tier') { dbFilter.tier = t.value; render(); }
  else if (t.id === 'db-cap') { dbFilter.cap = t.value; render(); }
  else if (t.id === 'tr-team') { tradeDraft.toTeamId = t.value; tradeDraft.recvId = ''; tradeDraft.msg = ''; render(); }
});

document.addEventListener('keydown', (e) => {
  if (['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName)) return;
  if (e.key === 'm' || e.key === 'M') { toggleMute(); render(); return; }
  if (state.screen === 'auction' && state.lot && !state.rtmPending) {
    if (e.code === 'Space') {
      e.preventDefault();
      document.querySelector('[data-act="bid"]')?.click();
    } else if (e.key === 'p' || e.key === 'P') {
      document.querySelector('[data-act="pass"]')?.click();
    }
  }
});

document.addEventListener('input', (e) => {
  if (e.target.id === 'db-q') {
    dbFilter.q = e.target.value;
    const pos = e.target.selectionStart;
    render();
    const el = document.getElementById('db-q');
    if (el) { el.focus(); el.setSelectionRange(pos, pos); }
  }
});

async function boot() {
  try {
    const [teamsRes, playersRes] = await Promise.all([
      fetch('./data/teams.json'),
      fetch('./data/players.json'),
    ]);
    teamDefs = await teamsRes.json();
    const rawPlayers = await playersRes.json();
    basePlayers = rawPlayers.map((p, i) => hydratePlayer(p, i));
    state.allPlayers = basePlayers.map((p) => hydratePlayer(p));
    selectedTeamId = teamDefs[0]?.id || 'CSK';
    render();
  } catch (err) {
    appEl.innerHTML = `<div class="card alert-err"><h2>Could not load game data</h2><p>${esc(err.message)}</p><p class="muted">If opening locally, serve with <code>python3 -m http.server</code> or deploy directly to Vercel / GitHub Pages.</p></div>`;
  }
}

boot();
