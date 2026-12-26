import { loadFirebaseConfig, saveFirebaseConfig } from './storage.js';
import { roomCode } from './utils.js';

const DEFAULT_FIREBASE_CONFIG = {
  apiKey: 'AIzaSyA3dG-r8cqM3zeaiTqSCDVMlS13Hy_uWaQ',
  authDomain: 'ipl-auction-5b7b1.firebaseapp.com',
  projectId: 'ipl-auction-5b7b1',
  storageBucket: 'ipl-auction-5b7b1.firebasestorage.app',
  messagingSenderId: '426830916776',
  appId: '1:426830916776:web:dc99e92ca94f39f73be69d',
  measurementId: 'G-2GMJ5V2N5E',
};

let fbApp = null;
let db = null;
let unsub = null;

export function getSavedConfig() {
  return loadFirebaseConfig() || DEFAULT_FIREBASE_CONFIG;
}

export async function initFirebase(config) {
  const cfg = config || loadFirebaseConfig() || DEFAULT_FIREBASE_CONFIG;
  if (!cfg || !cfg.apiKey || !cfg.projectId) {
    throw new Error('Invalid Firebase config object (apiKey, authDomain, projectId, appId).');
  }
  const { initializeApp, getApps } = await import('https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js');
  const firestore = await import('https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js');
  fbApp = getApps().length ? getApps()[0] : initializeApp(cfg);
  db = firestore.getFirestore(fbApp);
  saveFirebaseConfig(cfg);
  return { db, firestore };
}

export async function createOnlineRoom(hostName, settings, teamId, config) {
  const { db, firestore } = await initFirebase(config);
  const code = roomCode();
  const ref = firestore.doc(db, 'ipl_rooms', code);
  const payload = {
    code,
    createdAt: Date.now(),
    hostName: hostName || 'Host',
    hostTeamId: teamId,
    phase: 'lobby',
    settings,
    players: {
      [teamId]: { name: hostName || 'Host', isHost: true, joinedAt: Date.now() },
    },
    snapshot: null,
  };
  await firestore.setDoc(ref, payload);
  return payload;
}

export async function joinOnlineRoom(code, playerName, teamId, config) {
  const clean = String(code || '').trim().toUpperCase();
  const { db, firestore } = await initFirebase(config);
  const ref = firestore.doc(db, 'ipl_rooms', clean);
  const snap = await firestore.getDoc(ref);
  if (!snap.exists()) throw new Error(`Room ${clean} not found.`);
  const data = snap.data();
  if (data.players?.[teamId] && data.players[teamId].name !== playerName) {
    throw new Error(`${teamId} is already taken in room ${clean}.`);
  }
  await firestore.updateDoc(ref, {
    [`players.${teamId}`]: { name: playerName || 'Player', isHost: false, joinedAt: Date.now() },
  });
  return { ...data, code: clean };
}

export async function subscribeRoom(code, onData) {
  if (!db) await initFirebase();
  const firestore = await import('https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js');
  if (unsub) unsub();
  const ref = firestore.doc(db, 'ipl_rooms', String(code).trim().toUpperCase());
  unsub = firestore.onSnapshot(ref, (snap) => {
    if (snap.exists()) onData(snap.data());
  });
  return unsub;
}

export async function pushRoomUpdate(code, patch) {
  if (!db) await initFirebase();
  const firestore = await import('https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js');
  const ref = firestore.doc(db, 'ipl_rooms', String(code).trim().toUpperCase());
  await firestore.updateDoc(ref, { ...patch, updatedAt: Date.now() });
}

export function stopRoomListener() {
  if (unsub) {
    unsub();
    unsub = null;
  }
}

export function shareRoomUrl(code) {
  const u = new URL(window.location.href);
  u.searchParams.set('room', code);
  return u.toString();
}
