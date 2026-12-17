let ctx = null;

function getCtx() {
  if (typeof window === "undefined") return null;
  if (!ctx) {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (AudioCtx) ctx = new AudioCtx();
  }
  if (ctx && ctx.state === "suspended") {
    ctx.resume().catch(() => {});
  }
  return ctx;
}

function tone(freq, duration, type = "sine", volume = 0.06, delay = 0) {
  const c = getCtx();
  if (!c) return;
  const now = c.currentTime + delay;
  const osc = c.createOscillator();
  const gain = c.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, now);
  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.exponentialRampToValueAtTime(volume, now + 0.015);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
  osc.connect(gain);
  gain.connect(c.destination);
  osc.start(now);
  osc.stop(now + duration + 0.02);
}

export const sfx = {
  start(enabled) {
    if (!enabled) return;
    tone(392, 0.14, "triangle", 0.05, 0);
    tone(523.25, 0.2, "triangle", 0.055, 0.07);
  },
  link(enabled) {
    if (!enabled) return;
    tone(440, 0.12, "sine", 0.05, 0);
    tone(587.33, 0.16, "sine", 0.055, 0.05);
  },
  error(enabled) {
    if (!enabled) return;
    tone(196, 0.16, "sawtooth", 0.035, 0);
    tone(164.81, 0.18, "sawtooth", 0.03, 0.08);
  },
  hint(enabled) {
    if (!enabled) return;
    tone(659.25, 0.18, "sine", 0.045, 0);
  },
  win(enabled) {
    if (!enabled) return;
    tone(523.25, 0.16, "triangle", 0.06, 0);
    tone(659.25, 0.16, "triangle", 0.06, 0.08);
    tone(783.99, 0.22, "triangle", 0.065, 0.16);
    tone(1046.5, 0.36, "sine", 0.06, 0.24);
  },
};
