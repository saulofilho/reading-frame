// From numbers to notes. Pure and stateless: the same beat always gives the same notes,
// so the screen, the speakers, the WAV and the MIDI file can never disagree.
import { velocityOf, lengthOf } from './decode.js';

export const NOTE_NAMES = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'];
export const noteName = (m) => NOTE_NAMES[((m % 12) + 12) % 12] + (Math.floor(m / 12) - 1);

export const SCALES = {
  Major: [0, 2, 4, 5, 7, 9, 11],
  Minor: [0, 2, 3, 5, 7, 8, 10],
  Dorian: [0, 2, 3, 5, 7, 9, 10],
  Lydian: [0, 2, 4, 6, 7, 9, 11],
  Phrygian: [0, 1, 3, 5, 7, 8, 10],
};

// Scale degrees, one chord every eight beats.
export const MOVES = {
  Still: [0],
  Breath: [0, 3, 0, 4],
  Walk: [0, 5, 3, 4],
  Fall: [0, 6, 5, 4],
};
export const CHORD_BEATS = 8;

export const VOICINGS = {
  Line: 'One note at a time.',
  Sustain: 'Notes run over each other, up to the number of voices.',
  Memory: 'A chord where one voice changes at a time and the rest hold.',
  Matrix: 'Nine letters in a square, read by rows and then by columns.',
};

export function chordAt(song, beat) {
  const moves = MOVES[song.move], scale = SCALES[song.scale];
  const root = moves[Math.floor(beat / CHORD_BEATS + 1e-9) % moves.length];
  return [0, 2, 4].map((d) => scale[(root + d) % 7]);
}

// A codon picks from two octaves of allowed notes, low values low, high values high.
// Low tension allows only the chord. Above that, the velocity codon opens the whole scale.
export function pitch(song, beat, v, opener, base) {
  const free = opener / 64 < song.tension;
  const allowed = free ? SCALES[song.scale] : chordAt(song, beat);
  const pool = [];
  for (let n = 0; n < 24; n++) if (allowed.includes(n % 12)) pool.push(base + song.key + n);
  return pool[Math.floor((v * pool.length) / 64)];
}

// The dice are seeded, so chance is repeatable too.
export function dice(a, b, c) {
  let h = Math.imul(a + 1, 374761393) ^ Math.imul(b + 1, 668265263) ^ Math.imul(c + 1, 2147483647);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h = Math.imul(h ^ (h >>> 16), 2246822519);
  return ((h ^ (h >>> 15)) >>> 0) / 4294967296;
}

const inRange = (m) => { while (m < 24) m += 12; while (m > 100) m -= 12; return m; };

export function matrixCodons(ev) {
  const [a, b, c] = ev.codons;
  return [a, b, c, a[0] + b[0] + c[0], a[1] + b[1] + c[1], a[2] + b[2] + c[2]];
}
const V = (c) => { let v = 0; for (const b of c) v = v * 4 + 'ACGT'.indexOf(b); return v; };

// All notes of event n (counted from the first beat, never wrapped).
export function notesOf(song, track, n) {
  const { gene, step, chance, voicing, voices } = track;
  const total = gene.events.length, i = n % total, cycle = Math.floor(n / total);
  if (chance < 100 && dice(track.seed, i, cycle) * 100 >= chance) return [];
  const ev = gene.events[i], beat = n * step;
  const base = 48 + 12 * track.octave;
  const vel = velocityOf(ev.v[1]);
  const own = lengthOf(ev.v[2], step) * track.hold;
  const note = (v, voice, at, len, lift = 0) => ({
    beat: at, len, vel, voice, v, midi: inRange(pitch(song, at, v, ev.v[1], base + lift)),
  });
  if (voicing === 'Sustain') return [note(ev.v[0], n % voices, beat, step * voices * 0.98)];
  if (voicing === 'Memory') {
    const reg = (k) => 12 * Math.floor(k / 2);
    // Event 0 lays the whole chord; after that voice n mod voices moves alone.
    if (n === 0) return Array.from({ length: voices }, (_, k) => note(gene.events[k % total].v[0], k, 0, step * (k || voices), reg(k)));
    const k = n % voices;
    return [note(ev.v[0], k, beat, step * voices, reg(k))];
  }
  if (voicing === 'Matrix') {
    const seen = new Set();
    return matrixCodons(ev).slice(0, voices).map((c, k) => note(V(c), k, beat, own))
      .filter((x) => !seen.has(x.midi) && seen.add(x.midi));
  }
  return [note(ev.v[0], 0, beat, own)];
}

export function notesBetween(song, from, to) {
  const out = [];
  for (const track of song.tracks) {
    if (track.mute) continue;
    for (let n = Math.max(0, Math.ceil(from / track.step - 1e-9)); n * track.step < to - 1e-9; n++) {
      for (const x of notesOf(song, track, n)) out.push({ ...x, track, event: n });
    }
  }
  return out.sort((a, b) => a.beat - b.beat);
}

export function midiFile(song, beats) {
  const PPQ = 480;
  const vlq = (n) => { const b = [n & 127]; while ((n >>= 7)) b.unshift((n & 127) | 128); return b; };
  const u32 = (n) => [n >>> 24, (n >> 16) & 255, (n >> 8) & 255, n & 255];
  const chunk = (id, d) => [...[...id].map((c) => c.charCodeAt(0)), ...u32(d.length), ...d];
  const us = Math.round(6e7 / song.bpm);
  const chunks = [chunk('MTrk', [0, 0xff, 0x51, 3, us >> 16, (us >> 8) & 255, us & 255, 0, 0xff, 0x2f, 0])];
  song.tracks.filter((t) => !t.mute).forEach((t, ch) => {
    const evs = [];
    const lastOff = new Map();
    const notes = notesBetween({ ...song, tracks: [t] }, 0, beats);
    // One key can only be down once on a channel, so a repeat cuts the note before it.
    for (let i = notes.length - 1; i >= 0; i--) {
      const x = notes[i], on = Math.round(x.beat * PPQ);
      const off = Math.min(Math.round((x.beat + x.len) * PPQ), Math.round(beats * PPQ), lastOff.get(x.midi) ?? Infinity);
      if (off <= on) continue;
      lastOff.set(x.midi, on);
      evs.push([on, 1, 0x90 | ch, x.midi, x.vel], [off, 0, 0x80 | ch, x.midi, 0]);
    }
    evs.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    const name = [...t.gene.name].map((c) => c.charCodeAt(0) & 127);
    const d = [0, 0xff, 3, name.length, ...name];
    let now = 0;
    for (const e of evs) { for (const b of vlq(e[0] - now)) d.push(b); d.push(e[2], e[3], e[4]); now = e[0]; }
    d.push(0, 0xff, 0x2f, 0);
    chunks.push(chunk('MTrk', d));
  });
  return new Uint8Array([...chunk('MThd', [0, 1, 0, chunks.length, PPQ >> 8, PPQ & 255]), ...chunks.flat()]);
}
