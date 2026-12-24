import { notesBetween } from './score.js';
import { drawNote } from './voices.js';

const LOUD = 2.4;
const cache = new Map();
function noteBuffer(ctx, kind, midi) {
  const key = `${kind}:${midi}:${ctx.sampleRate}`;
  let b = cache.get(key);
  if (b) cache.delete(key);
  else {
    const x = drawNote(kind, midi, ctx.sampleRate);
    b = ctx.createBuffer(1, x.length, ctx.sampleRate);
    b.copyToChannel(x, 0);
  }
  cache.set(key, b);
  if (cache.size > 120) cache.delete(cache.keys().next().value);
  return b;
}

function roomBuffer(ctx) {
  const n = Math.floor(ctx.sampleRate * 3.2), b = ctx.createBuffer(2, n, ctx.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const d = b.getChannelData(ch);
    let lp = 0;
    for (let i = 0; i < n; i++) { const t = i / n; lp += (0.65 - 0.55 * t) * (Math.random() * 2 - 1 - lp); d[i] = lp * (1 - t) ** 3.2; }
  }
  return b;
}

// The mixing desk. The speakers and the WAV export use the same one.
export function makeDesk(ctx) {
  const master = ctx.createGain(), limit = ctx.createDynamicsCompressor(), room = ctx.createConvolver(), wet = ctx.createGain();
  master.gain.value = LOUD; wet.gain.value = 0.55;
  limit.threshold.value = -7; limit.ratio.value = 12; limit.attack.value = 0.004; limit.release.value = 0.2;
  room.buffer = roomBuffer(ctx);
  room.connect(wet).connect(master); master.connect(limit).connect(ctx.destination);
  const strips = new Map();
  const live = new Set();
  const strip = (track) => {
    let s = strips.get(track.id);
    if (!s) {
      s = { gain: ctx.createGain(), pan: ctx.createStereoPanner() };
      s.gain.gain.value = track.mute ? 0 : track.level;
      s.pan.pan.value = track.pan;
      s.gain.connect(s.pan); s.pan.connect(master); s.pan.connect(room);
      strips.set(track.id, s);
    }
    return s;
  };
  return {
    master,
    sync(tracks) {
      for (const t of tracks) strip(t).gain.gain.setTargetAtTime(t.mute ? 0 : t.level, ctx.currentTime, 0.03);
      for (const [id, s] of strips) if (!tracks.some((t) => t.id === id)) { s.pan.disconnect(); strips.delete(id); }
    },
    play(note, when, seconds) {
      const src = ctx.createBufferSource(), g = ctx.createGain();
      src.buffer = noteBuffer(ctx, note.track.voice, note.midi);
      g.gain.setValueAtTime((note.vel / 127) ** 1.4, when);
      g.gain.setTargetAtTime(0, when + seconds, 0.12);
      src.connect(g).connect(strip(note.track).gain);
      src.start(when); src.stop(when + seconds + 0.9);
      live.add(src);
      src.onended = () => { live.delete(src); g.disconnect(); };
    },
    hush() { for (const s of live) { try { s.stop(); } catch { /* already over */ } } live.clear(); },
  };
}

export class Player {
  constructor(song) { this.song = song; this.playing = false; this.at = 0; this.midi = null; }

  get beat() {
    if (!this.playing) return this.at;
    return Math.max(this.at, this.at + (this.ctx.currentTime - this.t0) * this.song.bpm / 60);
  }
  async start() {
    if (this.playing) return;
    if (!this.ctx) { this.ctx = new AudioContext({ latencyHint: 'playback' }); this.desk = makeDesk(this.ctx); }
    await this.ctx.resume();
    this.desk.sync(this.song.tracks);
    // Draw the first notes before the clock starts, so the opening is on time.
    for (const n of notesBetween(this.song, this.at, this.at + 1)) noteBuffer(this.ctx, n.track.voice, n.midi);
    this.t0 = this.ctx.currentTime + 0.1;
    this.sent = this.at;
    this.playing = true;
    this.timer = setInterval(() => this.pump(), 50);
    this.pump();
  }
  pump() {
    // A hidden tab gets one timer a second, so it has to look further ahead.
    const ahead = document.hidden ? 1.6 : 0.25;
    const to = this.at + (this.ctx.currentTime + ahead - this.t0) * this.song.bpm / 60;
    if (to <= this.sent) return;
    for (const n of notesBetween(this.song, this.sent, to)) {
      const when = Math.max(this.ctx.currentTime, this.t0 + (n.beat - this.at) * 60 / this.song.bpm);
      const secs = n.len * 60 / this.song.bpm;
      if (this.midi) {
        const ms = performance.now() + (when - this.ctx.currentTime) * 1000, ch = this.song.tracks.indexOf(n.track) & 15;
        this.midi.send([0x90 | ch, n.midi, n.vel], ms); this.midi.send([0x80 | ch, n.midi, 0], ms + secs * 990);
      } else this.desk.play(n, when, secs);
    }
    this.sent = to;
  }
  // Tempo changes move the clock's zero, never the music's place.
  setTempo(bpm) {
    if (this.playing) { const b = this.beat; this.t0 = Math.max(this.t0, this.ctx.currentTime); this.at = b; }
    this.song.bpm = bpm;
    if (this.playing) this.sent = Math.max(this.sent, this.at);
  }
  silence() {
    this.desk?.hush();
    if (this.midi) { this.midi.clear?.(); for (let c = 0; c < 16; c++) this.midi.send([0xb0 | c, 123, 0]); }
  }
  pause() {
    if (!this.playing) return;
    this.at = this.beat; this.playing = false;
    clearInterval(this.timer); this.silence();
  }
  rewind() { const was = this.playing; this.pause(); this.at = 0; if (was) return this.start(); }
}

export async function renderWav(song, seconds) {
  const sr = 44100, ctx = new OfflineAudioContext(2, sr * seconds, sr), desk = makeDesk(ctx);
  const beats = (seconds - 4) * song.bpm / 60;
  for (const n of notesBetween(song, 0, beats)) desk.play(n, n.beat * 60 / song.bpm + 0.02, n.len * 60 / song.bpm);
  desk.master.gain.setValueAtTime(LOUD, seconds - 5);
  desk.master.gain.linearRampToValueAtTime(0, seconds);
  const out = await ctx.startRendering();
  const L = out.getChannelData(0), R = out.getChannelData(1), v = new DataView(new ArrayBuffer(44 + L.length * 4));
  const str = (o, s) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  str(0, 'RIFF'); v.setUint32(4, 36 + L.length * 4, true); str(8, 'WAVEfmt '); v.setUint32(16, 16, true);
  v.setUint16(20, 1, true); v.setUint16(22, 2, true); v.setUint32(24, sr, true); v.setUint32(28, sr * 4, true);
  v.setUint16(32, 4, true); v.setUint16(34, 16, true); str(36, 'data'); v.setUint32(40, L.length * 4, true);
  const q = (x) => Math.max(-32768, Math.min(32767, Math.round(x * 32767)));
  for (let i = 0; i < L.length; i++) { v.setInt16(44 + i * 4, q(L[i]), true); v.setInt16(46 + i * 4, q(R[i]), true); }
  return new Blob([v], { type: 'audio/wav' });
}
