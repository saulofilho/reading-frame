import { parseFasta, makeGene, genomeTempo, base4, amino, AMINO_NAMES, velocityOf, STEPS, OCTAVES } from './decode.js';
import { NOTE_NAMES, SCALES, MOVES, VOICINGS, noteName, notesOf, notesBetween, midiFile } from './score.js';
import { VOICES } from './voices.js';
import { Player, renderWav } from './audio.js';
import { lookUp } from './ncbi.js';
import { Film } from './film.js';

const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
const MOST = 6;

const SHELF = [
  ['CLOCK', 'NM_004898.4', 'Keeps human cells on a 24-hour day'],
  ['FOXP2', 'NM_014491.4', 'Tied to human speech'],
  ['RHO', 'NM_000539.3', 'Catches light in the human eye'],
  ['HBB', 'NM_000518.5', 'Half of the haemoglobin in human blood'],
  ['INS', 'NM_000207.3', 'Human insulin'],
  ['per', 'NM_080317.2', 'The clock of the fruit fly'],
  ['TOC1', 'NM_125531.4', 'The clock of a small weed, thale cress'],
  ['RyR', 'NM_001259281.2', 'Lets a fly’s muscles pull. Very long'],
];
// Hand settings for the opening piece. The genes' own are one button away.
const OPENING = {
  'NM_004898.4': { step: 4, octave: -1, chance: 100, voicing: 'Memory', voices: 4, voice: 'Tanpura', level: 0.6, pan: -0.15 },
  'NM_014491.4': { step: 0.5, octave: 0, chance: 60, voicing: 'Line', voices: 3, voice: 'String', level: 0.8, pan: 0.3, hold: 2 },
  'NM_000539.3': { step: 1, octave: 1, chance: 45, voicing: 'Line', voices: 3, voice: 'Glass', level: 0.45, pan: -0.45, hold: 2 },
  'NM_000518.5': { step: 4, octave: 0, chance: 70, voicing: 'Matrix', voices: 3, voice: 'Grains', level: 0.5, pan: 0.5, hold: 1.5 },
};

const song = { bpm: 70, key: 2, scale: 'Dorian', move: 'Breath', tension: 0.35, tracks: [] };
const player = new Player(song);
const film = new Film($('gel'));
let selected = 0, ids = 0;

let toast;
function say(text, ms = 5000) { $('live').textContent = text; clearTimeout(toast); if (ms) toast = setTimeout(() => { $('live').textContent = ''; }, ms); }

function addTrack(gene, set = {}) {
  const id = ids++;
  song.tracks.push({
    id, seed: id, gene, mute: false, hold: 1, voicing: 'Line', voices: 3, level: 0.6,
    voice: VOICES[id % VOICES.length], pan: [-0.3, 0.3, -0.5, 0.5, 0, 0.15][id % 6],
    step: gene.suggested.step, octave: gene.suggested.octave, chance: 100, ...set,
  });
  selected = song.tracks.length - 1;
}
const shelfText = new Map();
async function shelfGene(acc) {
  if (!shelfText.has(acc)) {
    const r = await fetch(`genes/${acc}.fa`);
    if (!r.ok) throw new Error('This gene did not load. Reload the page and try again.');
    shelfText.set(acc, await r.text());
  }
  return makeGene(parseFasta(shelfText.get(acc))[0]);
}

// --- the panel for the chosen gene

const fields = {};
function control(key, label, input, show) {
  const out = show && el('output');
  $('controls').append(el('label', {}, el('span', {}, label, out || ''), input));
  input.addEventListener('input', () => {
    const t = song.tracks[selected];
    t[key] = input.type === 'range' || input.dataset.num ? Number(input.value) / (input.dataset.div || 1) : input.value;
    player.desk?.sync(song.tracks); panel();
  });
  fields[key] = { input, out, show };
}
const pick = (list, num) => { const s = el('select'); for (const [v, t] of list) s.append(new Option(t, v)); if (num) s.dataset.num = 1; return s; };
const slide = (min, max, div = 1) => { const s = el('input', { type: 'range', min, max }); s.dataset.div = div; return s; };
control('voice', 'Sound', pick(VOICES.map((v) => [v, v])));
control('voicing', 'Voicing', pick(Object.keys(VOICINGS).map((v) => [v, v])));
control('step', 'Step', pick(STEPS.map((s) => [s, s === 0.5 ? 'Half a beat' : s === 1 ? '1 beat' : `${s} beats`]), true));
control('octave', 'Octave', pick(OCTAVES.map((o) => [o, o > 0 ? `+${o}` : String(o).replace('-', '−')]), true));
control('chance', 'Chance', slide(0, 100), (v) => `${v}%`);
control('voices', 'Voices', slide(1, 6), (v) => v);
control('hold', 'Length', slide(25, 400, 100), (v) => `×${v.toFixed(2)}`);
control('level', 'Level', slide(0, 100, 100), (v) => `${Math.round(v * 100)}%`);

const clock = (s) => (s >= 3600 ? `${Math.floor(s / 3600)} h ${Math.round((s % 3600) / 60)} min` : s >= 60 ? `${Math.floor(s / 60)} min ${Math.round(s % 60)} s` : `${Math.round(s)} s`);

function tabs() {
  const focus = document.activeElement?.closest?.('#tabs [role=tab]');
  $('tabs').replaceChildren(...song.tracks.map((t, i) => {
    const b = el('button', { textContent: t.gene.name, className: t.mute ? 'muted' : '', onclick: () => choose(i) });
    b.setAttribute('role', 'tab'); b.setAttribute('aria-selected', i === selected); b.tabIndex = i === selected ? 0 : -1;
    return b;
  }));
  $('plus').disabled = song.tracks.length >= MOST;
  $('plus').title = $('plus').disabled ? `The film holds ${MOST} genes` : '';
  if (focus) $('tabs').children[selected]?.focus();
}
function choose(i) { selected = i; panel(); }
$('tabs').addEventListener('keydown', (e) => {
  const d = { ArrowRight: 1, ArrowLeft: -1 }[e.key], n = song.tracks.length;
  if (d && n && e.target.getAttribute('role') === 'tab') { e.preventDefault(); choose((selected + d + n) % n); }
});

let shown = '';
function panel() {
  tabs();
  const t = song.tracks[selected];
  $('empty').hidden = !!t; $('track').hidden = !t;
  shown = '';
  if (!t) return;
  const g = t.gene, f = g.found, loop = g.events.length * t.step * 60 / song.bpm;
  $('gname').textContent = g.name;
  $('gprot').textContent = g.protein ? g.protein[0].toUpperCase() + g.protein.slice(1) : '';
  $('gprot').title = g.accession;
  $('gfacts').textContent = `${g.coding.length.toLocaleString('en')} letters, ${g.events.length.toLocaleString('en')} events. One read takes ${clock(loop)}.`
    + (f.whole ? '' : ` Reading starts at letter ${f.start + 1}${f.flip ? ' of the opposite strand' : ''}.`)
    + (f.dropped ? ` ${f.dropped} unclear codons skipped.` : '');
  for (const [k, { input, out, show }] of Object.entries(fields)) {
    input.value = input.dataset.div ? t[k] * input.dataset.div : t[k];
    if (out) out.textContent = show(t[k]);
  }
  fields.voices.input.disabled = t.voicing === 'Line';
  fields.hold.input.disabled = t.voicing === 'Sustain' || t.voicing === 'Memory';
  $('vtext').textContent = VOICINGS[t.voicing];
  $('mute').textContent = t.mute ? 'Unmute' : 'Mute';
  const s = g.suggested;
  $('own').title = `Step ${s.step}, chance ${s.chance}%, octave ${s.octave}: read from codons 2, 3 and 4`;
}
$('own').onclick = () => { const t = song.tracks[selected]; Object.assign(t, t.gene.suggested, { hold: 1 }); panel(); say(`Codons 2, 3 and 4 of ${t.gene.name} set the step, the chance and the octave.`); };
$('mute').onclick = () => { const t = song.tracks[selected]; t.mute = !t.mute; player.desk?.sync(song.tracks); panel(); };
$('remove').onclick = () => {
  const [t] = song.tracks.splice(selected, 1);
  selected = Math.max(0, Math.min(selected, song.tracks.length - 1));
  player.desk?.sync(song.tracks); panel(); say(`${t.gene.name} is off the film.`);
};

const cells = ['Note', 'Force', 'Length'].map((name) => {
  const c = { b: el('b'), n: el('span'), e: el('em') };
  $('codons').append(el('div', {}, el('span', { textContent: name }), c.b, c.n, c.e));
  return c;
});
function decode(beat) {
  const t = song.tracks[selected];
  if (!t) return;
  const n = Math.floor(beat / t.step + 1e-6), key = `${t.id}:${n}`;
  if (key === shown) return;
  shown = key;
  const ev = t.gene.events[n % t.gene.events.length], notes = notesOf(song, t, n);
  const results = notes.length
    ? [[...new Set(notes.map((x) => noteName(x.midi)))].slice(0, 2).join(' ') + (notes.length > 2 ? ' …' : ''), `${velocityOf(ev.v[1])}/127`, t.voicing === 'Sustain' || t.voicing === 'Memory' ? 'Held' : `${notes[0].len.toFixed(2)} beats`]
    : ['Rest', '', ''];
  $('codons').classList.toggle('skip', !notes.length);
  cells.forEach((c, i) => { c.b.textContent = ev.codons[i]; c.n.textContent = `${base4(ev.codons[i])} = ${ev.v[i]}`; c.e.textContent = results[i] || '\u00a0'; });
  const [a, b, c] = [...base4(ev.codons[0])];
  $('working').textContent = `${ev.codons[0]} is 16×${a} + 4×${b} + ${c} = ${ev.v[0]}, on a scale of 0 to 63. In the protein it stands for ${AMINO_NAMES[amino(ev.codons[0])]}.`;
}

// --- the song

const fill = (id, list) => { for (const [v, t] of list) $(id).append(new Option(t, v)); };
fill('key', NOTE_NAMES.map((n, i) => [i, n])); fill('scale', Object.keys(SCALES).map((s) => [s, s])); fill('move', Object.keys(MOVES).map((s) => [s, s]));
function songPanel() { $('key').value = song.key; $('scale').value = song.scale; $('move').value = song.move; $('tension').value = song.tension * 100; $('bpm').value = song.bpm; }
$('key').oninput = (e) => { song.key = Number(e.target.value); shown = ''; };
$('scale').oninput = (e) => { song.scale = e.target.value; shown = ''; };
$('move').oninput = (e) => { song.move = e.target.value; shown = ''; };
$('tension').oninput = (e) => { song.tension = e.target.value / 100; shown = ''; };
const tempo = (v) => { player.setTempo(Math.max(30, Math.min(180, Math.round(v) || 70))); $('bpm').value = song.bpm; panel(); };
$('bpm').onchange = (e) => tempo(Number(e.target.value));
const dnaTempo = () => genomeTempo(song.tracks.map((t) => t.gene.coding));
$('dnabpm').onclick = () => { tempo(dnaTempo()); say(`${song.bpm - 40} beats of ${song.bpm} come from the share of G and C.`); };

async function toggle() {
  try { if (player.playing) player.pause(); else await player.start(); } catch { say('This browser did not let the sound start. Press Play again.'); }
  $('play').textContent = player.playing ? 'Pause' : 'Play';
}
$('play').onclick = toggle;
$('rewind').onclick = () => player.rewind();
addEventListener('keydown', (e) => {
  if (e.code !== 'Space' || $('add').open || /^(BUTTON|INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName)) return;
  e.preventDefault(); toggle();
});

const save = (blob, name) => { const a = el('a', { href: URL.createObjectURL(blob), download: name }); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 30000); };
const fileName = () => `reading-frame-${song.tracks.map((t) => t.gene.name.replace(/[^\w-]/g, '')).join('-')}`.slice(0, 80);
const audible = () => song.tracks.some((t) => !t.mute) || (say('There is nothing to save. Add or unmute a gene first.'), false);
$('mid').onclick = () => { if (audible()) { save(new Blob([midiFile(song, 3 * song.bpm)], { type: 'audio/midi' }), `${fileName()}.mid`); say('Saved the first three minutes as MIDI, one track for each gene.'); } };
$('wav').onclick = async () => {
  if (!audible()) return;
  $('wav').disabled = true; say('Recording two minutes…', 0);
  await new Promise((r) => setTimeout(r, 50));
  try { save(await renderWav(song, 120), `${fileName()}.wav`); say('Saved the first two minutes as WAV.'); } catch { say('The recording failed. Close other tabs to free memory and try again.'); }
  $('wav').disabled = false;
};
$('midiout').onclick = async () => {
  if (player.midi) { player.silence(); player.midi = null; $('midiout').textContent = 'MIDI out'; return say('Back to the built-in sounds.'); }
  if (!navigator.requestMIDIAccess) return say('This browser has no MIDI. Chrome, Edge and Firefox do.');
  try {
    const port = [...(await navigator.requestMIDIAccess()).outputs.values()][0];
    if (!port) return say('No MIDI instrument found. Plug one in and press again.');
    player.silence(); player.midi = port; $('midiout').textContent = 'Stop MIDI out';
    say(`Playing ${port.name}. Each gene has its own channel, from 1.`);
  } catch { say('MIDI was not allowed. You can change that in the site settings.'); }
};

function setTheme(name, keep) {
  document.documentElement.dataset.theme = name;
  film.setLook(name);
  document.querySelector('meta[name=theme-color]').content = name === 'dark' ? '#0d0b18' : '#eef3f3';
  $('theme').ariaLabel = $('theme').title = name === 'dark' ? 'Switch to the light film' : 'Switch to the dark gel';
  if (keep) try { localStorage.setItem('reading-frame-theme', name); } catch { /* private window: lasts until reload */ }
}
$('theme').onclick = () => setTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark', true);
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', (e) => {
  let saved; try { saved = localStorage.getItem('reading-frame-theme'); } catch { /* same */ }
  if (!saved) setTheme(e.matches ? 'dark' : 'light');
});
setTheme(document.documentElement.dataset.theme);

// --- adding genes

const msg = (text, busy) => { $('msg').textContent = text; $('msg').className = busy ? 'busy' : ''; };
function openAdd() { msg(''); $('add').showModal(); }
$('plus').onclick = openAdd;
$('gel').onclick = (e) => { if (song.tracks.length) choose(film.columnAt(e.offsetX, song.tracks.length)); };

function addText(text) {
  const records = parseFasta(text), room = MOST - song.tracks.length;
  if (!records.length) throw new Error('There is no sequence here.');
  if (room <= 0) throw new Error(`The film holds ${MOST} genes. Remove one first.`);
  const good = []; let why;
  for (const r of records) { if (good.length === room) break; try { good.push(makeGene(r)); } catch (e) { why = why || e; } }
  if (!good.length) throw why;
  good.forEach((g) => addTrack(g));
  player.desk?.sync(song.tracks); panel(); $('add').close();
  const left = records.length - good.length;
  say(`${good.map((g) => g.name).join(', ')} added.` + (left ? ` ${left} more did not fit or could not be read.` : ''));
}
const attempt = async (work, busy) => { msg(busy || '', true); try { await work(); msg(''); } catch (e) { msg(e.message); if (!$('add').open) say(e.message); } };

$('shelf').append(...SHELF.map(([name, acc, text]) => el('button', {
  onclick: () => attempt(async () => {
    if (song.tracks.length >= MOST) throw new Error(`The film holds ${MOST} genes. Remove one first.`);
    addTrack(await shelfGene(acc)); player.desk?.sync(song.tracks); panel(); $('add').close(); say(`${name} added.`);
  }),
}, el('b', { textContent: name }), el('span', { textContent: text }))));
$('find').onsubmit = (e) => { e.preventDefault(); const b = $('find').querySelector('button'); b.disabled = true; attempt(async () => addText(await lookUp($('q').value, $('org').value)), 'Asking NCBI…').finally(() => { b.disabled = false; }); };
$('paste').onsubmit = (e) => { e.preventDefault(); attempt(async () => { addText($('seq').value); $('seq').value = ''; }); };
const readFile = (f) => attempt(async () => { if (f.size > 2e7) throw new Error('This file is over 20 MB. Use one gene, not a whole genome.'); addText(await f.text()); });
$('file').onchange = (e) => { if (e.target.files[0]) readFile(e.target.files[0]); e.target.value = ''; };
addEventListener('dragover', (e) => e.preventDefault());
addEventListener('drop', (e) => { e.preventDefault(); if (e.dataTransfer.files[0]) readFile(e.dataTransfer.files[0]); });

// --- go

function frame() {
  const beat = player.beat, sounding = new Map();
  if (player.playing) for (const t of song.tracks) if (!t.mute) {
    const n = Math.floor(beat / t.step), list = [];
    for (let k = Math.max(0, n - 24); k <= n; k++) for (const x of notesOf(song, t, k)) if (x.beat <= beat && x.beat + x.len > beat) list.push(x);
    sounding.set(t.id, list);
  }
  film.draw(song, beat, selected, sounding, player.playing);
  decode(beat);
  requestAnimationFrame(frame);
}
try {
  for (const [acc, set] of Object.entries(OPENING)) addTrack(await shelfGene(acc), set);
  song.bpm = dnaTempo();
} catch (e) { say(e.message, 0); }
selected = 0;
songPanel(); panel(); frame();
Object.assign(window, { __rf: { song, player, notesBetween, renderWav } });
