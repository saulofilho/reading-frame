import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import * as D from '../src/decode.js';
import * as S from '../src/score.js';
import { VOICES, drawNote, hz } from '../src/voices.js';

const tests = [];
const test = (n, f) => tests.push([n, f]);
const load = (id) => D.makeGene(D.parseFasta(readFileSync(new URL(`../genes/${id}.fa`, import.meta.url), 'utf8'))[0]);
const hbb = load('NM_000518.5');
const track = (o) => ({ gene: hbb, seed: 1, step: 1, chance: 100, octave: 0, hold: 1, voicing: 'Line', voices: 3, voice: 'String', ...o });
const song = (o) => ({ bpm: 60, key: 0, scale: 'Major', move: 'Breath', tension: 0.3, tracks: [track()], ...o });

test('codons are numbers in base 4', () => {
  assert.equal(D.value('GAC'), 33); assert.equal(D.value('CTA'), 28); assert.equal(D.value('TTT'), 63);
  assert.equal(D.base4('GAC'), '201');
  assert.equal(D.velocityOf(D.value('AAA')), 42); assert.equal(D.velocityOf(D.value('TTC')), 100);
});
test('the genetic code gives the real proteins', () => {
  const p = hbb.coding.match(/.../g).map(D.amino).join('');
  assert.ok(p.startsWith('MVHLTPEEKSAVTALWGKVNVDEVGGEALGRLLVVYPWTQRFF')); assert.equal(p.length, 147);
});
test('every bundled gene is read whole', () => {
  for (const f of readdirSync(new URL('../genes', import.meta.url))) {
    const g = load(f.replace('.fa', ''));
    assert.ok(g.found.whole, f); assert.equal(g.events.length, Math.floor(g.coding.length / 9));
    assert.ok(!g.coding.match(/.../g).some((c) => D.amino(c) === '*'), f);
  }
});
test('finds the frame inside other DNA, on either strand', () => {
  const messy = 'CCTAACC' + hbb.coding + 'TAA' + 'GGCC';
  assert.equal(D.findCoding(messy).coding, hbb.coding);
  const back = D.findCoding(D.reverseComplement(messy));
  assert.equal(back.coding, hbb.coding); assert.ok(back.flip);
});
test('bad input is refused in words', () => {
  assert.throws(() => D.findCoding('MVHLTPEEKSAVTALWGKV'), /not DNA/);
  assert.throws(() => D.findCoding('CCCCCCCCCCCCCCCC'), /No reading frame/);
  assert.equal(D.parseFasta('auggcu\n').at(0).seq, 'ATGGCT');
  assert.equal(D.parseFasta('').length, 0);
});
test('tempo comes from G and C', () => { assert.equal(D.genomeTempo(['GGCC']), 100); assert.equal(D.genomeTempo(['AATT']), 40); });
test('all notes stay in the scale, and in the chord at zero tension', () => {
  for (const voicing of Object.keys(S.VOICINGS)) for (const tension of [0, 1]) {
    const s = song({ key: 5, tension, tracks: [track({ voicing, voices: 5 })] });
    for (const n of S.notesBetween(s, 0, 200)) {
      const pc = (n.midi - 5 + 120) % 12;
      assert.ok((tension ? S.SCALES.Major : S.chordAt(s, n.beat)).includes(pc), `${voicing} ${pc}`);
    }
  }
});
test('higher codons never give lower notes', () => {
  let last = 0;
  for (let v = 0; v < 64; v++) { const m = S.pitch(song(), 0, v, 63, 48); assert.ok(m >= last); last = m; }
});
test('cutting time in pieces gives the same notes', () => {
  const s = song({ tracks: [track({ step: 0.5, chance: 60 }), track({ seed: 2, step: 3, voicing: 'Memory' })] });
  const key = (l) => l.map((n) => `${n.beat}:${n.midi}:${n.track.seed}`).sort().join();
  const pieces = [];
  for (let b = 0; b < 300; b += 0.37) pieces.push(...S.notesBetween(s, b, Math.min(300, b + 0.37)));
  assert.equal(key(pieces), key(S.notesBetween(s, 0, 300)));
});
test('voices never pile up past the limit', () => {
  for (const voicing of ['Sustain', 'Memory']) {
    const all = S.notesBetween(song({ tracks: [track({ voicing, voices: 4 })] }), 0, 100);
    for (let b = 0.5; b < 90; b++) assert.equal(all.filter((n) => n.beat <= b && n.beat + n.len > b).length, voicing === 'Memory' ? 4 : Math.min(4, Math.floor(b) + 1));
  }
});
test('chance is close to what the slider says', () => {
  const n = S.notesBetween(song({ tracks: [track({ chance: 40 })] }), 0, 5000).length;
  assert.ok(Math.abs(n / 5000 - 0.4) < 0.03, String(n));
});
test('the MIDI file is well formed', () => {
  const f = S.midiFile(song({ tracks: [track(), track({ seed: 2, voicing: 'Matrix', voices: 6 })] }), 64);
  let p = 14, chunks = 0;
  while (p < f.length) { assert.equal(String.fromCharCode(...f.slice(p, p + 4)), 'MTrk'); p += 8 + ((f[p + 4] << 24) | (f[p + 5] << 16) | (f[p + 6] << 8) | f[p + 7]); chunks++; }
  assert.equal(p, f.length); assert.equal(chunks, 3); assert.equal(f[11], 3);
});
test('instruments are in tune, clean and equally loud', () => {
  const sr = 44100;
  for (const kind of VOICES) for (const m of [36, 60, 84]) {
    const t0 = performance.now(), x = drawNote(kind, m, sr), ms = performance.now() - t0;
    let peak = 0; for (const s of x) { assert.ok(Number.isFinite(s)); peak = Math.max(peak, Math.abs(s)); }
    assert.ok(peak > 0.1 && peak < 1, `${kind} ${m} peak ${peak}`); assert.ok(ms < 400, `${kind} ${ms}ms`);
    if (kind === 'Grains') continue;
    // Strength at the pitch and either side of it, over one second.
    const power = (f) => { let a = 0, b = 0; for (let i = 0; i < sr; i++) { const w = 0.5 - 0.5 * Math.cos(2 * Math.PI * i / sr), y = x[i + 4000] * w; a += y * Math.cos(2 * Math.PI * f * i / sr); b += y * Math.sin(2 * Math.PI * f * i / sr); } return a * a + b * b; };
    let best = 0, cents = 0;
    for (let c = -60; c <= 60; c += 4) { const p = power(hz(m) * 2 ** (c / 1200)); if (p > best) { best = p; cents = c; } }
    assert.ok(Math.abs(cents) <= (m === 36 ? 20 : 8), `${kind} ${m} is ${cents} cents off`);
  }
});

let bad = 0;
for (const [n, f] of tests) { try { f(); console.log('ok  ', n); } catch (e) { bad++; console.log('FAIL', n, '\n    ', e.message); } }
console.log(`${tests.length - bad}/${tests.length}`);
process.exit(bad ? 1 : 0);
