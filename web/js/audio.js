// =============================================================================
// Web Audio API — Velocity-Reactive Ambient Soundscape
// =============================================================================
import { RADIO_PRESETS } from './config.js';

let audioCtx = null;
let masterGain = null;
let padOscs = [];

export function startSoundscape(state, onStatusChange, onError) {
  try {
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (!audioCtx) {
      audioCtx = new AudioContextClass();
      masterGain = audioCtx.createGain();
      masterGain.gain.value = state.volume * 0.25;
      masterGain.connect(audioCtx.destination);
    }
    if (audioCtx.state === 'suspended') audioCtx.resume();

    stopPadOscs();
    const preset = RADIO_PRESETS.find((r) => r.id === state.radioId) || RADIO_PRESETS[0];

    const filter = audioCtx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 520;
    filter.connect(masterGain);

    preset.chord.forEach((freq, i) => {
      const osc = audioCtx.createOscillator();
      const oscGain = audioCtx.createGain();
      osc.type = i % 2 === 0 ? 'sine' : 'triangle';
      osc.frequency.value = freq;
      oscGain.gain.value = 0.08 / preset.chord.length;
      osc.connect(oscGain);
      oscGain.connect(filter);
      osc.start();
      padOscs.push(osc);
    });

    state.soundPlaying = true;
    onStatusChange?.(true);
    updateEqAnimationState(state);
  } catch {
    onError?.('Audio blocked by browser — click Play again');
  }
}

function stopPadOscs() {
  padOscs.forEach((o) => {
    try { o.stop(); } catch {}
  });
  padOscs = [];
}

export function stopSoundscape(state, onStatusChange) {
  stopPadOscs();
  state.soundPlaying = false;
  onStatusChange?.(false);
  updateEqAnimationState(state);
}

export function setSoundscapeVolume(volume) {
  if (masterGain) masterGain.gain.value = volume * 0.25;
}

export function playVelocityTick(state, intensity = 1) {
  if (!state.soundPlaying || !audioCtx || !masterGain) return;
  try {
    const now = audioCtx.currentTime;
    const osc = audioCtx.createOscillator();
    const g = audioCtx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(660 + Math.min(400, state.tokPerSec * 3), now);
    osc.frequency.exponentialRampToValueAtTime(220, now + 0.045);
    g.gain.setValueAtTime(0.06 * intensity, now);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.05);
    osc.connect(g);
    g.connect(masterGain);
    osc.start(now);
    osc.stop(now + 0.055);
  } catch {
    // ignore
  }
}

export function updateEqAnimationState(state) {
  document.querySelectorAll('.eq-bars').forEach((el) => {
    el.classList.toggle('eq-paused', !state.soundPlaying && !state.autoStream);
  });
}
