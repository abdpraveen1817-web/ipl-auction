let audioCtx = null;
let muted = false;

export function isMuted() {
  return muted;
}

export function toggleMute() {
  muted = !muted;
  return muted;
}

function ctx() {
  if (muted) return null;
  if (!audioCtx && typeof window !== 'undefined') {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (AC) audioCtx = new AC();
  }
  if (audioCtx?.state === 'suspended') audioCtx.resume().catch(() => {});
  return audioCtx;
}

function tone(freq, dur, type = 'sine', vol = 0.08, delay = 0) {
  const c = ctx();
  if (!c) return;
  const t = c.currentTime + delay;
  const o = c.createOscillator();
  const g = c.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, t);
  g.gain.setValueAtTime(vol, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g);
  g.connect(c.destination);
  o.start(t);
  o.stop(t + dur);
}

export function sfxBid() {
  tone(520, 0.07, 'triangle', 0.07);
  tone(780, 0.09, 'sine', 0.05, 0.03);
}

export function sfxTick() {
  tone(920, 0.045, 'square', 0.03);
}

export function sfxSold() {
  // Gavel thud + celebratory triad
  tone(120, 0.18, 'triangle', 0.16);
  tone(80, 0.22, 'sine', 0.14, 0.02);
  tone(523.25, 0.18, 'sine', 0.07, 0.12);
  tone(659.25, 0.18, 'sine', 0.07, 0.20);
  tone(783.99, 0.3, 'sine', 0.08, 0.28);
}

export function sfxRtm() {
  tone(440, 0.12, 'triangle', 0.09);
  tone(554.37, 0.14, 'triangle', 0.09, 0.09);
  tone(880, 0.28, 'sine', 0.09, 0.18);
}

export function sfxUnsold() {
  tone(220, 0.16, 'sawtooth', 0.04);
  tone(165, 0.22, 'sawtooth', 0.035, 0.12);
}
