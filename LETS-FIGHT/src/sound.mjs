// Sound, made in the browser like an 8-bit console: pulse waves, a triangle and
// noise. Effects for the game's actions, and an original chiptune battle loop.
// Nothing plays until the first click or key press (browsers require that).

let ctx = null, master = null, sfxBus = null, musicBus = null, noiseBuf = null;
const pulses = {};
const store = (k, v) => { try { if (v === undefined) return localStorage.getItem(k); localStorage.setItem(k, v); } catch { return null; } };
const level = (k, d) => { const v = Number(store(k)); return Number.isFinite(v) && store(k) !== null ? Math.min(1, Math.max(0, v)) : d; };
// on/off for effects and music, and a volume (0 to 1) for each
const settings = {sound: store("lf-sound") !== "off", music: store("lf-music") !== "off", soundVolume: level("lf-sound-volume", 0.8), musicVolume: level("lf-music-volume", 0.7)};
const sfxGain = () => settings.sound ? 0.7 * settings.soundVolume : 0;
const musicGain = () => settings.music ? musicLevel * 1.4 * settings.musicVolume : 0;
const listeners = new Set();

function setup() {
  if (ctx || typeof window === "undefined") return ctx;
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return null;
  ctx = new AC();
  // a limiter at the end, so a pile of blasts at once doesn't crackle
  const limit = ctx.createDynamicsCompressor();
  limit.threshold.value = -10; limit.knee.value = 6; limit.ratio.value = 12; limit.attack.value = 0.003; limit.release.value = 0.15;
  limit.connect(ctx.destination);
  master = ctx.createGain(); master.gain.value = 0.7; master.connect(limit);
  sfxBus = ctx.createGain(); sfxBus.gain.value = sfxGain(); sfxBus.connect(master);
  musicBus = ctx.createGain(); musicBus.gain.value = musicGain(); musicBus.connect(master);
  // white noise, two seconds, for drums and explosions
  noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
  const d = noiseBuf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  // pulse waves of three widths, as on the old consoles
  for (const duty of [0.125, 0.25, 0.5]) {
    const n = 64, re = new Float32Array(n), im = new Float32Array(n);
    for (let k = 1; k < n; k++) im[k] = (2 / (k * Math.PI)) * Math.sin(k * Math.PI * duty);
    pulses[duty] = ctx.createPeriodicWave(re, im);
  }
  return ctx;
}
// Call on any click or key press: starts audio the first time.
export function unlock() {
  const c = setup();
  if (c && c.state === "suspended") c.resume().catch(() => {});
  if (c && wanted && !playing) startMusic(wanted);
}
if (typeof window !== "undefined") {
  const first = () => unlock();
  window.addEventListener("pointerdown", first, true);
  window.addEventListener("keydown", e => {
    unlock();
    if ((e.key === "m" || e.key === "M") && !(e.target instanceof HTMLInputElement) && !(e.target instanceof HTMLTextAreaElement)) toggleAll();
  }, true);
}

export function soundSettings() { return {...settings}; }
export function onSoundSettings(fn) { listeners.add(fn); return () => listeners.delete(fn); }
function changed() {
  store("lf-sound", settings.sound ? "on" : "off"); store("lf-music", settings.music ? "on" : "off");
  store("lf-sound-volume", String(settings.soundVolume)); store("lf-music-volume", String(settings.musicVolume));
  if (ctx) {
    sfxBus.gain.setTargetAtTime(sfxGain(), ctx.currentTime, 0.02);
    musicBus.gain.setTargetAtTime(musicGain(), ctx.currentTime, 0.05);
  }
  for (const fn of listeners) fn({...settings});
}
export function setSound(on) { settings.sound = !!on; changed(); }
export function setMusicOn(on) { settings.music = !!on; changed(); }
// Volumes from 0 to 1; turning one up from nothing also switches it on.
export function setSoundVolume(v) { settings.soundVolume = Math.min(1, Math.max(0, +v || 0)); if (settings.soundVolume > 0) settings.sound = true; changed(); }
export function setMusicVolume(v) { settings.musicVolume = Math.min(1, Math.max(0, +v || 0)); if (settings.musicVolume > 0) settings.music = true; changed(); }
export function toggleAll() { const on = !(settings.sound || settings.music); settings.sound = on; settings.music = on; changed(); }

// ---- voices -----------------------------------------------------------------------
function tone({type = "square", duty = 0.5, from, to = from, at = 0, dur = 0.1, vol = 0.3, bus = sfxBus, slide = "exp"}) {
  const t = ctx.currentTime + at, o = ctx.createOscillator(), g = ctx.createGain();
  if (type === "pulse") o.setPeriodicWave(pulses[duty]); else o.type = type;
  o.frequency.setValueAtTime(from, t);
  if (to !== from) slide === "exp" ? o.frequency.exponentialRampToValueAtTime(Math.max(20, to), t + dur) : o.frequency.linearRampToValueAtTime(to, t + dur);
  g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  o.connect(g); g.connect(bus); o.start(t); o.stop(t + dur + 0.02);
}
function noise({at = 0, dur = 0.1, vol = 0.3, from = 4000, to = from, q = 0.7, type = "lowpass", bus = sfxBus}) {
  const t = ctx.currentTime + at, s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
  s.buffer = noiseBuf; s.loop = true;
  f.type = type; f.Q.value = q; f.frequency.setValueAtTime(from, t);
  if (to !== from) f.frequency.exponentialRampToValueAtTime(Math.max(30, to), t + dur);
  g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  s.connect(f); f.connect(g); g.connect(bus); s.start(t, Math.random()); s.stop(t + dur + 0.02);
}

// The effects. `level` (0–1) scales the volume, e.g. by distance.
const EFFECTS = {
  shoot: l => { tone({type: "pulse", duty: 0.25, from: 1400, to: 260, dur: 0.09, vol: 0.32 * l}); noise({dur: 0.05, vol: 0.25 * l, from: 6000, to: 1500}); },
  throw: l => { tone({type: "triangle", from: 220, to: 640, dur: 0.12, vol: 0.4 * l}); noise({dur: 0.1, vol: 0.08 * l, from: 2000, to: 5000, type: "bandpass", q: 2}); },
  blast: l => {
    noise({dur: 0.75, vol: 0.7 * l, from: 5000, to: 120});
    tone({type: "sine", from: 120, to: 36, dur: 0.5, vol: 0.7 * l});
    tone({type: "pulse", duty: 0.5, from: 180, to: 50, dur: 0.3, vol: 0.18 * l});
  },
  hit: l => { tone({type: "pulse", duty: 0.125, from: 700, to: 1100, dur: 0.05, vol: 0.25 * l}); noise({dur: 0.06, vol: 0.22 * l, from: 3500, to: 900}); },
  hurt: l => { tone({type: "pulse", duty: 0.5, from: 520, to: 140, dur: 0.16, vol: 0.32 * l}); noise({dur: 0.08, vol: 0.18 * l, from: 2500, to: 600}); },
  knockout: l => {
    [784, 622, 466, 349, 262].forEach((f, i) => tone({type: "pulse", duty: 0.25, from: f, to: f * 0.94, at: i * 0.07, dur: 0.08, vol: 0.26 * l}));
    noise({at: 0.05, dur: 0.5, vol: 0.3 * l, from: 3000, to: 200});
  },
  jump: l => tone({type: "pulse", duty: 0.25, from: 320, to: 760, dur: 0.1, vol: 0.2 * l}),
  doubleJump: l => { tone({type: "pulse", duty: 0.125, from: 520, to: 1040, dur: 0.07, vol: 0.2 * l}); tone({type: "pulse", duty: 0.125, from: 780, to: 1560, at: 0.06, dur: 0.08, vol: 0.18 * l}); },
  land: l => noise({dur: 0.04, vol: 0.14 * l, from: 900, to: 200}),
  move: l => tone({type: "pulse", duty: 0.25, from: 1320, dur: 0.035, vol: 0.14 * l}),
  pick: l => { tone({type: "pulse", duty: 0.25, from: 880, dur: 0.06, vol: 0.2 * l}); tone({type: "pulse", duty: 0.25, from: 1320, at: 0.06, dur: 0.1, vol: 0.2 * l}); },
  back: l => { tone({type: "pulse", duty: 0.25, from: 990, dur: 0.05, vol: 0.18 * l}); tone({type: "pulse", duty: 0.25, from: 660, at: 0.05, dur: 0.08, vol: 0.18 * l}); },
  beep: l => tone({type: "pulse", duty: 0.5, from: 660, dur: 0.12, vol: 0.22 * l}),
  go: l => { tone({type: "pulse", duty: 0.5, from: 990, dur: 0.35, vol: 0.24 * l}); tone({type: "triangle", from: 495, dur: 0.35, vol: 0.3 * l}); },
  respawn: l => [523, 659, 784, 1047].forEach((f, i) => tone({type: "pulse", duty: 0.125, from: f, at: i * 0.045, dur: 0.06, vol: 0.16 * l})),
  win: l => [[523, 0], [659, 0.12], [784, 0.24], [1047, 0.36], [784, 0.54], [1047, 0.66]].forEach(([f, a]) => { tone({type: "pulse", duty: 0.25, from: f, at: a, dur: a > 0.6 ? 0.5 : 0.11, vol: 0.24 * l}); tone({type: "triangle", from: f / 2, at: a, dur: a > 0.6 ? 0.5 : 0.11, vol: 0.3 * l}); }),
  lose: l => [[392, 0], [370, 0.18], [349, 0.36], [330, 0.54]].forEach(([f, a]) => tone({type: "pulse", duty: 0.5, from: f, to: a > 0.5 ? f * 0.8 : f, at: a, dur: a > 0.5 ? 0.6 : 0.16, vol: 0.22 * l})),
};
export function play(name, level = 1) {
  if (!settings.sound || !ctx || ctx.state !== "running" || level <= 0.01) return;
  EFFECTS[name]?.(Math.min(1, level));
}

// ---- music ------------------------------------------------------------------------
// An original battle loop in E minor at 152 beats a minute, sixteen bars: a driving
// triangle bass, a pulse lead, pulse arpeggios and noise drums.
const NOTE = n => { const m = /^([A-G])(#?)(\d)$/.exec(n); const i = {C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11}[m[1]] + (m[2] ? 1 : 0); return 440 * 2 ** ((i + 12 * (+m[3] + 1) - 69) / 12); };
const CHORDS = { Em: ["E", "G", "B"], C: ["C", "E", "G"], D: ["D", "F#", "A"], B: ["B", "D#", "F#"], Am: ["A", "C", "E"], G: ["G", "B", "D"] };
const PROGRESSION = ["Em", "Em", "C", "D", "Em", "Em", "C", "B", "Am", "Am", "Em", "Em", "C", "D", "B", "B"];
const ROOT = { Em: "E2", C: "C2", D: "D2", B: "B1", Am: "A1", G: "G1" };
// The lead, a bar to a line: note and length in sixteenths ("-" is a rest).
const LEAD = [
  "E5:2 E5:1 G5:1 -:2 E5:2 D5:2 B4:4 D5:2", "E5:2 G5:2 A5:2 B5:4 A5:2 G5:2 E5:2",
  "G5:3 E5:1 C5:2 E5:2 G5:4 A5:2 G5:2", "F#5:4 D5:2 A4:2 D5:4 F#5:2 A5:2",
  "E5:2 E5:1 G5:1 -:2 E5:2 D5:2 B4:4 D5:2", "E5:2 G5:2 B5:2 E6:4 D6:2 B5:2 G5:2",
  "C6:4 B5:2 G5:2 E5:4 G5:2 C6:2", "B5:6 A5:2 F#5:4 D#5:4",
  "A5:3 C6:1 A5:2 E5:2 A5:4 G5:2 E5:2", "C5:2 E5:2 A5:2 C6:4 B5:2 A5:2 G5:2",
  "B5:3 G5:1 E5:2 G5:2 B5:4 E6:4", "D6:2 B5:2 G5:2 E5:2 G5:4 B5:4",
  "C6:2 G5:2 E5:2 G5:2 C6:4 E6:4", "D6:2 A5:2 F#5:2 A5:2 D6:4 F#6:4",
  "D#6:4 B5:4 F#5:4 B5:4", "D#5:2 F#5:2 A5:2 B5:2 D#6:4 F#6:4",
].map(bar => bar.split(" ").map(t => { const [n, l] = t.split(":"); return [n, +l]; }));

const BPM = 152, SIX = 60 / BPM / 4;
let wanted = null, playing = null, timer = 0, nextStep = 0, step = 0, musicLevel = 0.32;
// (declared before use in musicGain above, which only runs after setup)
function scheduleStep(s, t) {
  const bar = Math.floor(s / 16) % 16, i = s % 16, chord = PROGRESSION[bar], root = NOTE(ROOT[chord]);
  const calm = playing === "menu";
  // bass: eighths, the root with an octave jump on the off-beats
  if (i % 2 === 0) {
    const f = i % 4 === 2 ? root * 2 : (i === 14 ? root * 1.5 : root);
    tone({type: "triangle", from: f, at: t - ctx.currentTime, dur: SIX * 1.8, vol: 0.55, bus: musicBus});
  }
  // arpeggio: the chord's notes in sixteenths, high and quiet
  if (!calm || i % 2 === 0) {
    const notes = CHORDS[chord], n = notes[i % 3] + (i % 6 < 3 ? "4" : "5");
    tone({type: "pulse", duty: 0.125, from: NOTE(n), at: t - ctx.currentTime, dur: SIX * 0.9, vol: calm ? 0.05 : 0.07, bus: musicBus});
  }
  // drums: kick on the beat and the "and" of two, snare on two and four, hats between
  const at = t - ctx.currentTime;
  if (i === 0 || i === 6 || i === 8 || (i === 10 && bar % 2)) { tone({type: "sine", from: 150, to: 45, at, dur: 0.12, vol: calm ? 0.35 : 0.6, bus: musicBus}); }
  if (!calm && (i === 4 || i === 12)) noise({at, dur: 0.12, vol: 0.32, from: 3200, to: 1200, type: "bandpass", q: 0.8, bus: musicBus});
  if (i % 2 === 1) noise({at, dur: 0.03, vol: calm ? 0.05 : 0.09, from: 9000, type: "highpass", q: 0.5, bus: musicBus});
  if (!calm && bar % 4 === 3 && i >= 12) noise({at, dur: 0.07, vol: 0.2, from: 2600, to: 900, type: "bandpass", bus: musicBus});
  // lead: starts a note where one begins in this bar
  let pos = 0;
  for (const [n, len] of LEAD[bar]) {
    if (pos === i && n !== "-") {
      const f = NOTE(n), d = SIX * len * 0.92;
      tone({type: "pulse", duty: 0.25, from: f, at, dur: d, vol: calm ? 0.09 : 0.16, bus: musicBus});
      if (!calm) tone({type: "pulse", duty: 0.5, from: f * 1.005, at: at + 0.012, dur: d * 0.9, vol: 0.04, bus: musicBus});
    }
    pos += len;
  }
}
function startMusic(track) {
  if (!ctx || ctx.state === "closed") return;
  playing = track; step = 0; nextStep = ctx.currentTime + 0.08;
  musicLevel = track === "menu" ? 0.24 : 0.32;
  musicBus.gain.setTargetAtTime(musicGain(), ctx.currentTime, 0.1);
  clearInterval(timer);
  timer = setInterval(() => {
    if (!ctx || ctx.state !== "running") return;
    while (nextStep < ctx.currentTime + 0.12) { scheduleStep(step, nextStep); step++; nextStep += SIX; }
  }, 25);
}
// "battle", "menu" (the same loop, softer and sparser) or null for silence.
export function music(track) {
  if (track === wanted && (track === playing || !ctx)) return;
  wanted = track;
  if (!ctx) return;
  if (!track) { clearInterval(timer); playing = null; return; }
  if (track !== playing) startMusic(track);
}
// Lower the music for a moment (a jingle on top), then bring it back.
export function duck(seconds = 2) {
  if (!ctx || !settings.music) return;
  const t = ctx.currentTime;
  musicBus.gain.cancelScheduledValues(t);
  musicBus.gain.setTargetAtTime(musicGain() * 0.25, t, 0.05);
  musicBus.gain.setTargetAtTime(musicGain(), t + seconds, 0.3);
}
