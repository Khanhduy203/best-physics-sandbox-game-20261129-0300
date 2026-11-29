// audio.js — every sound is synthesised with WebAudio: no audio files.
// A thud is a filtered noise burst plus a low sine; clicks and snaps are
// short blips; success is a little three-note chime.
'use strict';

let audioCtx = null;
let audioMuted = false;

function ensureAudio() {
  if (audioCtx) {
    if (audioCtx.state === 'suspended') audioCtx.resume();
    return audioCtx;
  }
  try {
    const AC = window.AudioContext || window.webkitAudioContext;
    audioCtx = new AC();
  } catch (e) { audioCtx = null; }
  return audioCtx;
}

function playThud(strength) {
  if (audioMuted) return;
  const ctx = ensureAudio();
  if (!ctx) return;
  const vol = clamp(strength / 4000, 0.05, 0.5);
  const t = ctx.currentTime;
  // Noise burst through a low-pass filter.
  const dur = 0.12;
  const buf = ctx.createBuffer(1, ctx.sampleRate * dur, ctx.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / data.length);
  const noise = ctx.createBufferSource();
  noise.buffer = buf;
  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass'; filter.frequency.value = 300 + Math.min(900, strength / 4);
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(vol, t);
  gain.gain.exponentialRampToValueAtTime(0.001, t + dur);
  noise.connect(filter); filter.connect(gain); gain.connect(ctx.destination);
  noise.start(t);
  // Low sine body.
  const osc = ctx.createOscillator();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(90, t);
  osc.frequency.exponentialRampToValueAtTime(45, t + 0.12);
  const og = ctx.createGain();
  og.gain.setValueAtTime(vol * 0.8, t);
  og.gain.exponentialRampToValueAtTime(0.001, t + 0.15);
  osc.connect(og); og.connect(ctx.destination);
  osc.start(t); osc.stop(t + 0.16);
}

function playBlip(freq, dur, vol, type) {
  if (audioMuted) return;
  const ctx = ensureAudio();
  if (!ctx) return;
  const t = ctx.currentTime;
  const osc = ctx.createOscillator();
  osc.type = type || 'triangle';
  osc.frequency.value = freq;
  const g = ctx.createGain();
  g.gain.setValueAtTime(vol || 0.15, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + (dur || 0.07));
  osc.connect(g); g.connect(ctx.destination);
  osc.start(t); osc.stop(t + (dur || 0.07) + 0.02);
}

function playClick() { playBlip(660, 0.05, 0.12, 'square'); }
function playSnap() { playBlip(300, 0.08, 0.2, 'sawtooth'); playBlip(520, 0.06, 0.12, 'triangle'); }
function playSuccess() {
  playBlip(523, 0.14, 0.2, 'triangle');
  setTimeout(() => playBlip(659, 0.14, 0.2, 'triangle'), 120);
  setTimeout(() => playBlip(784, 0.22, 0.22, 'triangle'), 240);
}
function playFail() {
  playBlip(220, 0.18, 0.18, 'sawtooth');
  setTimeout(() => playBlip(165, 0.25, 0.18, 'sawtooth'), 150);
}
