// All sounds are synthesized with the Web Audio API, so there are no audio assets to host.

const MUTED_KEY = 'trivia:muted';

let ctx = null;
let master = null;
let noiseBuffer = null;
let muted = localStorage.getItem(MUTED_KEY) === '1';
const listeners = new Set();

function getCtx() {
  if (!ctx) {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    ctx = new AudioCtx();
    master = ctx.createGain();
    master.gain.value = muted ? 0 : 1;
    master.connect(ctx.destination);
    ctx.onstatechange = notify;
  }
  return ctx;
}

const running = () => ctx?.state === 'running';

function notify() {
  const state = getAudioState();
  listeners.forEach((fn) => fn(state));
}

export function getAudioState() {
  return { muted, blocked: !running() };
}

export function subscribeAudio(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** Browsers only allow audio after a user gesture; call this from click/tap handlers. */
export function unlockAudio() {
  const c = getCtx();
  if (c.state !== 'running') c.resume().then(notify, () => {});
}

export function setMuted(value) {
  muted = value;
  localStorage.setItem(MUTED_KEY, value ? '1' : '0');
  if (master) master.gain.setTargetAtTime(value ? 0 : 1, ctx.currentTime, 0.05);
  notify();
}

const midiToFreq = (m) => 440 * 2 ** ((m - 69) / 12);

function getNoise() {
  if (!noiseBuffer) {
    const c = getCtx();
    noiseBuffer = c.createBuffer(1, c.sampleRate * 0.5, c.sampleRate);
    const data = noiseBuffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  }
  return noiseBuffer;
}

/** Electric-piano-ish note: sine fundamental plus a soft octave partial. */
function keyNote(dest, t, midi, dur, vol) {
  const c = getCtx();
  const g = c.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + 0.015);
  g.gain.exponentialRampToValueAtTime(vol * 0.35, t + 0.35);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  g.connect(dest);
  [
    [1, 1],
    [2, 0.25],
  ].forEach(([mult, level]) => {
    const o = c.createOscillator();
    const og = c.createGain();
    o.type = 'sine';
    o.frequency.value = midiToFreq(midi) * mult;
    og.gain.value = level;
    o.connect(og).connect(g);
    o.start(t);
    o.stop(t + dur + 0.05);
  });
}

function bassNote(dest, t, midi, dur, vol) {
  const c = getCtx();
  const o = c.createOscillator();
  const g = c.createGain();
  o.type = 'triangle';
  o.frequency.value = midiToFreq(midi);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + 0.02);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(dest);
  o.start(t);
  o.stop(t + dur + 0.05);
}

function hat(dest, t, vol, decay = 0.05) {
  const c = getCtx();
  const src = c.createBufferSource();
  src.buffer = getNoise();
  const hp = c.createBiquadFilter();
  hp.type = 'highpass';
  hp.frequency.value = 7000;
  const g = c.createGain();
  g.gain.setValueAtTime(vol, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + decay);
  src.connect(hp).connect(g).connect(dest);
  src.start(t);
  src.stop(t + decay + 0.01);
}

function kick(dest, t, vol) {
  const c = getCtx();
  const o = c.createOscillator();
  const g = c.createGain();
  o.frequency.setValueAtTime(150, t);
  o.frequency.exponentialRampToValueAtTime(45, t + 0.12);
  g.gain.setValueAtTime(vol, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + 0.3);
  o.connect(g).connect(dest);
  o.start(t);
  o.stop(t + 0.32);
}

function clap(dest, t, vol) {
  const c = getCtx();
  const src = c.createBufferSource();
  src.buffer = getNoise();
  const bp = c.createBiquadFilter();
  bp.type = 'bandpass';
  bp.frequency.value = 1200;
  bp.Q.value = 0.8;
  const g = c.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + 0.005);
  g.gain.exponentialRampToValueAtTime(0.0001, t + 0.18);
  src.connect(bp).connect(g).connect(dest);
  src.start(t);
  src.stop(t + 0.2);
}

/** Filtered oscillator voice for bass lines, stabs and leads. */
function synth(dest, t, midi, dur, vol, type = 'sawtooth', cutoff = 2500) {
  const c = getCtx();
  const o = c.createOscillator();
  const lp = c.createBiquadFilter();
  const g = c.createGain();
  o.type = type;
  o.frequency.value = midiToFreq(midi);
  lp.type = 'lowpass';
  lp.frequency.value = cutoff;
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(lp).connect(g).connect(dest);
  o.start(t);
  o.stop(t + dur + 0.05);
}

/* ---------------- Question ticking ---------------- */

const TICK_INTERVAL_MS = [1000, 500, 250];
const TICK_PITCH = [1, 1.12, 1.26];

function tick(t, phase, accent) {
  const c = getCtx();
  const o = c.createOscillator();
  const g = c.createGain();
  o.type = 'triangle';
  o.frequency.value = (accent ? 1400 : 1050) * TICK_PITCH[phase];
  const vol = 0.35 + phase * 0.08;
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + 0.003);
  g.gain.exponentialRampToValueAtTime(0.0001, t + 0.06);
  o.connect(g).connect(master);
  o.start(t);
  o.stop(t + 0.08);
}

/**
 * Ticks until `endsAt` (a Date.now() timestamp): once per second for the first half of the question,
 * twice per second until the last quarter, then four times per second. Returns a stop function.
 */
export function startTicking(endsAt, totalMs) {
  const c = getCtx();
  let next = Date.now();
  let count = 0;
  const schedule = () => {
    const now = Date.now();
    while (next < now + 150 && next < endsAt) {
      const remaining = endsAt - next;
      const phase = remaining > totalMs / 2 ? 0 : remaining > totalMs / 4 ? 1 : 2;
      if (running() && next >= now - 30) {
        tick(Math.max(c.currentTime, c.currentTime + (next - now) / 1000), phase, count % 2 === 0);
      }
      count++;
      next += TICK_INTERVAL_MS[phase];
    }
  };
  schedule();
  const id = setInterval(schedule, 25);
  return () => clearInterval(id);
}

/** Bright chime used when answers are revealed. */
export function playReveal() {
  if (!running()) return;
  const c = getCtx();
  const t = c.currentTime + 0.02;
  [72, 76, 79, 84].forEach((m, i) => keyNote(master, t + i * 0.06, m, 1.4, 0.18));
}

/* ---------------- Music loops ---------------- */

/**
 * Runs `onStep(t, step, eighth, bus)` for every eighth note, scheduled slightly ahead on the audio clock.
 * `intro(t, bus)` can schedule something before the loop, which starts `introSeconds` later.
 * Returns a stop function that fades the loop out.
 */
function startLoop({ bpm, volume, cutoff, onStep, intro, introSeconds = 0 }) {
  const c = getCtx();
  const bus = c.createGain();
  const lowpass = c.createBiquadFilter();
  lowpass.type = 'lowpass';
  lowpass.frequency.value = cutoff;
  bus.gain.value = 0.0001;
  bus.connect(lowpass).connect(master);
  bus.gain.setTargetAtTime(volume, c.currentTime, 0.3);

  const eighth = 60 / bpm / 2;
  let step = 0;
  let nextTime = null;

  const schedule = () => {
    if (!running()) return;
    if (nextTime === null) {
      const t = c.currentTime + 0.05;
      intro?.(t, bus);
      nextTime = t + introSeconds;
    }
    while (nextTime < c.currentTime + 0.25) {
      onStep(nextTime, step, eighth, bus);
      nextTime += eighth;
      step++;
    }
  };
  schedule();
  const id = setInterval(schedule, 50);

  return () => {
    clearInterval(id);
    bus.gain.cancelScheduledValues(c.currentTime);
    bus.gain.setTargetAtTime(0.0001, c.currentTime, 0.25);
    setTimeout(() => bus.disconnect(), 1500);
  };
}

// Lounge: Fmaj7 → Em7 → Dm7 → Cmaj7, one bar each.
const LOUNGE_BARS = [
  { chord: [53, 57, 60, 64], bass: 41 },
  { chord: [52, 55, 59, 62], bass: 40 },
  { chord: [50, 53, 57, 60], bass: 38 },
  { chord: [48, 52, 55, 59], bass: 36 },
];
const LOUNGE_ARP = [0, 2, 1, 3, 2, 1, 3, null];

/** Chill electric-piano chord loop for the lobby. Returns a stop function. */
export function startLounge() {
  return startLoop({
    bpm: 84,
    volume: 0.55,
    cutoff: 2600,
    onStep(t, step, eighth, bus) {
      const bar = LOUNGE_BARS[Math.floor(step / 8) % LOUNGE_BARS.length];
      const pos = step % 8;
      if (pos === 0) bar.chord.forEach((m) => keyNote(bus, t, m, eighth * 6, 0.07));
      if (pos === 5) bar.chord.slice(1).forEach((m) => keyNote(bus, t, m, eighth * 2.5, 0.04));
      if (pos === 0) bassNote(bus, t, bar.bass, eighth * 3.5, 0.22);
      if (pos === 4) bassNote(bus, t, bar.bass + 7, eighth * 3, 0.16);
      const arp = LOUNGE_ARP[pos];
      if (arp !== null && step % 32 >= 8) keyNote(bus, t, bar.chord[arp] + 12, eighth * 1.6, 0.035);
      if (pos % 2 === 1) hat(bus, t, 0.05);
    },
  });
}

// Party: C → G → Am → F, one bar each.
const PARTY_BARS = [
  { chord: [60, 64, 67], bass: 36 },
  { chord: [59, 62, 67], bass: 43 },
  { chord: [57, 60, 64], bass: 45 },
  { chord: [57, 60, 65], bass: 41 },
];
const PARTY_LEAD = [2, 1, 0, 1, 2, 2, 1, 0];

/** Upbeat four-on-the-floor dance loop with a short fanfare intro, for the final results. */
export function startParty() {
  return startLoop({
    bpm: 124,
    volume: 0.6,
    cutoff: 6000,
    introSeconds: 1.3,
    intro(t, bus) {
      [67, 72, 76].forEach((m, i) => synth(bus, t + i * 0.12, m, 0.25, 0.12, 'square', 3500));
      [72, 76, 79, 84].forEach((m) => synth(bus, t + 0.36, m, 0.9, 0.08, 'sawtooth', 4000));
      clap(bus, t + 0.36, 0.3);
    },
    onStep(t, step, eighth, bus) {
      const bar = PARTY_BARS[Math.floor(step / 8) % PARTY_BARS.length];
      const pos = step % 8;
      if (pos % 2 === 0) kick(bus, t, 0.9);
      if (pos === 2 || pos === 6) clap(bus, t, 0.35);
      if (pos % 2 === 1) hat(bus, t, 0.12, 0.12);
      synth(bus, t, bar.bass + (pos % 2 ? 12 : 0), eighth * 0.8, 0.16, 'square', 900);
      if (pos === 1 || pos === 3 || pos === 6) {
        bar.chord.forEach((m) => synth(bus, t, m, eighth * 0.9, 0.06, 'sawtooth', 3000));
      }
      if (step % 64 >= 32) synth(bus, t, bar.chord[PARTY_LEAD[pos]] + 12, eighth * 0.9, 0.07, 'square', 4500);
    },
  });
}
