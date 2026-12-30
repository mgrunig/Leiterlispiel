// Klänge direkt aus dem Synthesizer des Browsers, keine Audiodateien nötig.
let ctx = null;
let muted = false;

export function setMuted(value) {
  muted = value;
}

/** Muss aus einer Benutzeraktion heraus aufgerufen werden. */
export function unlock() {
  const Ctx = window.AudioContext ?? window.webkitAudioContext;
  if (!Ctx) return;
  ctx ??= new Ctx();
  if (ctx.state === 'suspended') ctx.resume().catch(() => {});
}

function tone(from, to, seconds, { type = 'sine', gain = 0.12, delay = 0 } = {}) {
  if (muted || !ctx || ctx.state !== 'running') return;
  const start = ctx.currentTime + delay;
  const osc = ctx.createOscillator();
  const amp = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(from, start);
  osc.frequency.exponentialRampToValueAtTime(to, start + seconds);
  amp.gain.setValueAtTime(gain, start);
  amp.gain.exponentialRampToValueAtTime(0.0001, start + seconds);
  osc.connect(amp).connect(ctx.destination);
  osc.start(start);
  osc.stop(start + seconds);
}

export const sound = {
  step: (i) => tone(420 + i * 45, 380 + i * 45, 0.09, { type: 'triangle' }),
  climb: (i) => tone(330 * 2 ** (i / 12), 340 * 2 ** (i / 12), 0.12, { type: 'triangle' }),
  die: () => [0, 0.16, 0.3, 0.42].forEach((delay) => tone(190, 90, 0.06, { type: 'square', gain: 0.05, delay })),
  gulp: () => tone(300, 80, 0.3),
  slide: () => tone(720, 150, 0.9, { gain: 0.08 }),
  rocket: () => tone(70, 420, 1.7, { type: 'sawtooth', gain: 0.05 }),
  grow: () => tone(220, 660, 1.1, { gain: 0.09 }),
  move: () => tone(500, 900, 0.35, { gain: 0.05 }),
  again: () => [660, 880].forEach((f, i) => tone(f, f, 0.14, { delay: i * 0.12 })),
  pause: () => tone(240, 170, 0.4, { type: 'triangle' }),
  win: () => [523, 659, 784, 1047].forEach((f, i) => tone(f, f, 0.32, { type: 'triangle', delay: i * 0.15 })),
};
