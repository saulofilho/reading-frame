// The film: each gene is a sequencing gel, four lanes, one band per letter.
import { dice, noteName } from './score.js';

// Light: an exposed X-ray film on a light box. Dark: a stained gel glowing under ultraviolet.
const LOOKS = {
  light: { ground: ['#9fb8c6', '#bfd2db', '#cbdbe1'], fog: ['40,70,95,.09', '240,250,250,.16'], grain: 13, ink: '#0d1826', band: [13, 24, 38], letter: '#0d1826', pencil: '#d2350d', halo: 0, past: 0.62, smear: 0.62 },
  dark: { ground: ['#1a1440', '#151034', '#100c26'], fog: ['0,0,10,.22', '92,66,190,.13'], grain: 9, ink: '#cfc4ff', band: [255, 146, 74], letter: '#d8d0ea', pencil: '#7fe0f0', halo: 0.3, past: 0.42, smear: 0.4 },
};
const mod = (a, n) => ((a % n) + n) % n;

export class Film {
  constructor(canvas) {
    this.c = canvas; this.g = canvas.getContext('2d');
    this.still = matchMedia('(prefers-reduced-motion: reduce)');
    new ResizeObserver(() => this.size()).observe(canvas);
    this.look = LOOKS.light;
    this.size();
  }
  setLook(name) { this.look = LOOKS[name]; this.size(); }
  size() {
    const r = this.c.getBoundingClientRect(), d = Math.min(2, devicePixelRatio || 1);
    this.w = Math.max(1, r.width); this.h = Math.max(1, r.height); this.d = d;
    this.c.width = Math.round(this.w * d); this.c.height = Math.round(this.h * d);
    this.base = this.sheet(); this.stamps = new Map(); this.old = null;
  }
  // The bare film: blue base, uneven fog, dust.
  sheet() {
    const s = document.createElement('canvas'); s.width = this.c.width; s.height = this.c.height;
    const g = s.getContext('2d'), W = s.width, H = s.height, { ground, fog, grain, ink } = this.look;
    const l = g.createLinearGradient(0, 0, 0, H);
    l.addColorStop(0, ground[0]); l.addColorStop(0.3, ground[1]); l.addColorStop(1, ground[2]);
    g.fillStyle = l; g.fillRect(0, 0, W, H);
    for (let i = 0; i < 14; i++) {
      const x = dice(i, 1, 1) * W, y = dice(i, 2, 1) * H, r = (0.15 + dice(i, 3, 1) * 0.35) * W;
      const f = g.createRadialGradient(x, y, 0, x, y, r), dark = i % 2;
      const tint = fog[dark ? 0 : 1];
      f.addColorStop(0, `rgba(${tint})`); f.addColorStop(1, `rgba(${tint.replace(/[^,]+$/, '0')})`);
      g.fillStyle = f; g.fillRect(0, 0, W, H);
    }
    const im = g.getImageData(0, 0, W, H), p = im.data;
    for (let i = 0; i < p.length; i += 4) { const n = (Math.random() - 0.5) * grain; p[i] += n; p[i + 1] += n; p[i + 2] += n; }
    g.putImageData(im, 0, 0);
    g.fillStyle = ink;
    for (let i = 0; i < 26; i++) { g.globalAlpha = 0.15 + dice(i, 9, 1) * 0.35; g.beginPath(); g.arc(dice(i, 7, 1) * W, dice(i, 8, 1) * H, (0.4 + dice(i, 6, 1)) * this.d, 0, 7); g.fill(); }
    return s;
  }
  // One exposed band: soft all round, heavier at the lower edge, sagging in the middle.
  stamp(w) {
    const key = Math.round(w);
    if (this.stamps.has(key)) return this.stamps.get(key);
    const s = document.createElement('canvas'), W = s.width = Math.max(4, Math.round(w * this.d)), H = s.height = Math.round(16 * this.d);
    const g = s.getContext('2d'), im = g.createImageData(W, H), { band, halo } = this.look;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const u = (x + 0.5) / W * 2 - 1, v = (y + 0.5) / H * 2 - 1 - 0.16 * (1 - u * u) + 0.08;
      const side = 1 / (1 + Math.exp((Math.abs(u) - 0.8) * 22));
      const a = side * (Math.exp(-((v / (v > 0 ? 0.26 : 0.4)) ** 2)) + halo * Math.max(0, 1 - v * v) ** 2), i = (y * W + x) * 4;
      im.data[i] = band[0]; im.data[i + 1] = band[1]; im.data[i + 2] = band[2]; im.data[i + 3] = 255 * Math.min(1, a * 1.15);
    }
    g.putImageData(im, 0, 0);
    this.stamps.set(key, s);
    return s;
  }
  columnAt(x, n) { return Math.max(0, Math.min(n - 1, Math.floor(x / this.w * n))); }

  draw(song, beat, selected, sounding, playing) {
    const { g, w, h, d } = this, { ink: INK, letter, pencil: PENCIL, band, past, smear: fogged } = this.look;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.drawImage(this.base, 0, 0);
    g.setTransform(d, 0, 0, d, 0, 0);
    const line = Math.round(h * 0.74), reach = line - 14, gap = Math.max(9, Math.min(13, h / 58));
    const n = song.tracks.length, col = w / Math.max(1, n);
    // Distance along the gel. Far letters crowd together, as they do near the wells.
    const yOf = (k) => (k >= 0 ? line - reach * (1 - Math.exp(-k * gap / reach)) : line - k * gap);

    song.tracks.forEach((t, i) => {
      const x0 = i * col, pad = Math.min(14, col * 0.07), margin = col > 130 ? 40 : col > 80 ? 16 : 4;
      const lane = (col - pad * 2 - margin) / 4, len = t.gene.events.length * 9, code = t.gene.coding;
      let place = beat / t.step;
      if (this.still.matches) place = Math.floor(place + 1e-6);
      const pos = place * 9, now = Math.floor(place + 1e-6), first = Math.floor(pos) - Math.ceil((h - line) / gap) - 1;
      const stamp = this.stamp(lane * 0.94);
      const dim = t.mute ? 0.25 : 1;

      g.fillStyle = INK; // wells
      for (let b = 0; b < 4; b++) { g.globalAlpha = 0.5 * dim; g.fillRect(x0 + pad + lane * (b + 0.08), 5, lane * 0.84, 3); }

      for (let L = Math.max(0, first); ; L++) {
        const k = L - pos, y = yOf(k), space = k > 0 ? gap * Math.exp(-k * gap / reach) : gap;
        if (space < 1.1) break;
        const at = mod(L, len), ev = Math.floor(L / 9), idx = at / 9 | 0;
        const skipped = t.chance < 100 && dice(t.seed, idx, Math.floor(ev / t.gene.events.length)) * 100 >= t.chance;
        const on = ev === now && playing;
        const b = 'ACGT'.indexOf(code[at]);
        const heavy = 0.55 + 0.45 * dice(at, b, 3);
        g.globalAlpha = dim * (skipped ? 0.17 : on ? 1 : k < 0 ? past * heavy : 0.88 * heavy) * Math.min(1, 0.45 + space / gap * 0.6);
        const hh = Math.min(16, space * (1.15 + 0.4 * dice(at, 5, b)) + 1.5);
        const smile = Math.abs(i * 4 + b + 0.5 - n * 2) / (n * 2);
        g.drawImage(stamp, x0 + pad + lane * (b + 0.03), y - hh / 2 - gap / 2 + smile * smile * 3, lane * 0.94, hh);
        if (margin >= 16 && k > -10 && space > gap * 0.72) {
          g.globalAlpha = dim * (on ? 1 : skipped ? 0.3 : 0.6);
          g.fillStyle = on ? PENCIL : letter;
          g.font = `${on ? 700 : 400} ${Math.min(12, space + 1)}px Seq, monospace`;
          g.textAlign = 'left'; g.textBaseline = 'middle';
          g.fillText(code[at], x0 + pad + lane * 4 + 4, y - gap / 2);
        }
        if (at === 0 && L > 0) { g.globalAlpha = 0.8; g.fillStyle = PENCIL; g.fillRect(x0 + pad, y - 0.5, lane * 4, 1.5); }
      }
      // Unresolved top: the bands there are too close to tell apart.
      const smear = g.createLinearGradient(0, 8, 0, 70);
      smear.addColorStop(0, `rgba(${band},${fogged})`); smear.addColorStop(1, `rgba(${band},0)`);
      g.globalAlpha = dim * 0.8; g.fillStyle = smear;
      for (let b = 0; b < 4; b++) g.fillRect(x0 + pad + lane * (b + 0.08), 8, lane * 0.84, 62);

      // What is sounding, in grease pencil.
      const names = [...new Set((sounding.get(t.id) || []).map((s) => s.midi))].sort((a, b) => b - a);
      g.globalAlpha = 1; g.fillStyle = PENCIL; g.textAlign = 'right'; g.textBaseline = 'alphabetic';
      if (margin === 40) {
        g.font = '700 16px Label, sans-serif';
        names.slice(0, 6).forEach((m, j) => g.fillText(noteName(m), x0 + col - 4, line + 20 + j * 17));
      }
      if (i) { g.globalAlpha = 0.22; g.fillStyle = INK; g.fillRect(x0, 0, 1, h); }
    });

    // The reading line, ruled by hand.
    g.globalAlpha = 0.92; g.strokeStyle = PENCIL; g.lineCap = 'round';
    for (const [o, lw] of [[0, 2.4], [1.1, 1]]) {
      g.lineWidth = lw; g.beginPath();
      for (let x = 0; x <= w + 12; x += 12) { const y = line + o + (dice(x, 4, 4) - 0.5) * 1.5 + Math.sin(x / 190) * 1.2; x ? g.lineTo(x, y) : g.moveTo(x, y); }
      g.stroke();
    }
    if (n > 1) { g.lineWidth = 3; g.beginPath(); g.moveTo(selected * col + 8, h - 5); g.lineTo((selected + 1) * col - 8, h - 6); g.stroke(); }
    g.globalAlpha = 1;
  }
}
