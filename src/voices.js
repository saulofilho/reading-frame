// Six instruments. Each one draws a whole note into an array, once per pitch.
import { dice } from './score.js';
const TAU = Math.PI * 2;
export const hz = (m) => 440 * 2 ** ((m - 69) / 12);

function partial(out, sr, f, amp, decay, phase = 0) {
  if (f > sr * 0.45) return;
  const w = TAU * f / sr, k = 2 * Math.cos(w), r = Math.exp(-1 / (decay * sr));
  let a = Math.sin(phase - w), b = Math.sin(phase), g = amp;
  for (let i = 0; i < out.length; i++) { out[i] += b * g; g *= r; const c = k * b - a; a = b; b = c; }
}

function pluck(out, sr, f, bright, sustain, seed, buzz = 0) {
  const period = sr / f, N = Math.floor(period - 1.5), frac = period - 1.5 - N;
  const line = new Float32Array(N + 1);
  let lp = 0, mean = 0;
  for (let i = 0; i <= N; i++) { lp += bright * (dice(seed, i, 7) * 2 - 1 - lp); line[i] = lp; mean += lp / (N + 1); }
  // Plucked off centre: a comb takes out every sixth harmonic.
  const src = line.map((x) => x - mean), off = Math.floor(N / 6);
  for (let i = 0; i <= N; i++) line[i] = src[i] - 0.8 * src[(i + off) % (N + 1)];
  const g = 0.001 ** (1 / (f * sustain));
  const L = N + 1;
  let p = 0, prev = 0, apX = 0, apY = 0;
  const c = (1 - frac) / (1 + frac);
  for (let i = 0; i < out.length; i++) {
    const x = line[p];
    let y = g * 0.5 * (x + prev);
    prev = x;
    if (buzz) y -= buzz * y * y * Math.sign(y);
    const ap = c * (y - apY) + apX; // fractional delay keeps it in tune
    apX = y; apY = ap;
    line[p] = ap;
    p = (p + 1) % L;
    out[i] += x;
  }
}

const MAKE = {
  String(out, sr, m) { pluck(out, sr, hz(m), 0.55, 4.5, m); },
  Tanpura(out, sr, m) {
    pluck(out, sr, hz(m), 0.8, 9, m, 0.12);
    // The thread under the string: harmonics that open one after another.
    for (let h = 3; h < 13; h++) {
      const w = TAU * hz(m) * h / sr, peak = 0.25 + h * 0.11;
      if (hz(m) * h > sr * 0.4) break;
      for (let i = 0; i < out.length; i++) { const t = i / sr; out[i] += 0.05 * Math.sin(w * i) * Math.exp(-((t - peak) ** 2) / 0.3) * Math.min(1, t * 60); }
    }
  },
  Glass(out, sr, m) {
    [[1, 1, 2.8], [2.76, 0.42, 1.5], [5.4, 0.2, 0.7], [8.93, 0.1, 0.35], [1.003, 0.5, 3.2]].forEach(([r, a, d], i) => partial(out, sr, hz(m) * r, a, d * (60 / m) ** 0.8, i));
  },
  FM(out, sr, m) {
    const w = TAU * hz(m) / sr;
    for (let i = 0; i < out.length; i++) {
      const t = i / sr;
      const mod = Math.sin(w * i) * (0.4 + 1.6 * Math.exp(-t * 2.5)) + Math.sin(w * 14 * i) * 0.25 * Math.exp(-t * 14) * (m < 84 ? 1 : 0);
      out[i] = (Math.sin(w * i + mod) + 0.3 * Math.sin(w * 1.002 * i)) * Math.exp(-t * 0.75);
    }
  },
  Analog(out, sr, m) {
    const f = hz(m), top = Math.min(40, Math.floor(sr * 0.4 / f));
    for (const detune of [0.9982, 1.0019]) for (let h = 1; h <= top; h++) {
      const cut = h * f / 900;
      partial(out, sr, f * detune * h, 1 / h / (1 + cut * cut), 5 / (1 + h * 0.16), h * detune * 9);
    }
    for (let i = 0; i < sr * 0.09; i++) out[i] *= i / (sr * 0.09);
  },
  Grains(out, sr, m) {
    const f = hz(m), size = Math.floor(sr * 0.14);
    for (let g = 0; g < 110; g++) {
      const at = Math.floor(dice(m, g, 1) ** 1.3 * (out.length - size));
      const r = [1, 1, 2, 0.5, 1.5, 3][Math.floor(dice(m, g, 2) * 6)] * (1 + (dice(m, g, 3) - 0.5) * 0.008);
      const w = TAU * f * r / sr, amp = (0.3 + dice(m, g, 4)) / Math.sqrt(r) * (1 - at / out.length);
      for (let i = 0; i < size; i++) out[at + i] += amp * Math.sin(w * i + 0.8 * Math.sin(w * 2 * i)) * Math.sin(Math.PI * i / size) ** 2;
    }
  },
};
export const VOICES = Object.keys(MAKE);
const LOUD = { String: 0.14, Tanpura: 0.13, Glass: 0.13, FM: 0.14, Analog: 0.13, Grains: 0.11 };

export function drawNote(kind, midi, sr) {
  const out = new Float32Array(Math.floor(sr * 6));
  MAKE[kind](out, sr, midi);
  // Level by the loudest quarter second, so instruments can be swapped freely.
  const win = Math.floor(sr / 4);
  let best = 0;
  for (let s = 0; s + win <= sr * 2; s += win) { let e = 0; for (let i = s; i < s + win; i++) e += out[i] * out[i]; best = Math.max(best, e / win); }
  const g = LOUD[kind] / Math.sqrt(best || 1), tail = sr * 0.5;
  for (let i = 0; i < out.length; i++) {
    const left = out.length - i;
    out[i] = Math.tanh(out[i] * g) * (left < tail ? left / tail : 1) * Math.min(1, i / 60);
  }
  return out;
}
