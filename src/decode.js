// From letters to numbers. Everything here is pure, so the tests can run it in Node.

export const BASES = 'ACGT';
const DIGIT = { A: 0, C: 1, G: 2, T: 3 };
const PAIR = { A: 'T', C: 'G', G: 'C', T: 'A' };
const STOPS = new Set(['TAA', 'TAG', 'TGA']);

// Three letters are three digits in base 4: A=0 C=1 G=2 T=3, so a codon is 0 to 63.
export const value = (codon) => 16 * DIGIT[codon[0]] + 4 * DIGIT[codon[1]] + DIGIT[codon[2]];
export const base4 = (codon) => [...codon].map((b) => DIGIT[b]).join('');

const AMINO = 'KNKNTTTTRSRSIIMIQHQHPPPPRRRRLLLLEDEDAAAAGGGGVVVV*Y*YSSSS*CWCLFLF';
export const AMINO_NAMES = {
  A: 'alanine', C: 'cysteine', D: 'aspartate', E: 'glutamate', F: 'phenylalanine', G: 'glycine', H: 'histidine',
  I: 'isoleucine', K: 'lysine', L: 'leucine', M: 'methionine', N: 'asparagine', P: 'proline', Q: 'glutamine',
  R: 'arginine', S: 'serine', T: 'threonine', V: 'valine', W: 'tryptophan', Y: 'tyrosine',
};
export const amino = (codon) => AMINO[value(codon)];

export const reverseComplement = (s) => [...s].reverse().map((b) => PAIR[b] || 'N').join('');

export function gcShare(sequences) {
  let gc = 0, all = 0;
  for (const s of sequences) for (const b of s) {
    if (b === 'G' || b === 'C') { gc++; all++; } else if (b === 'A' || b === 'T') all++;
  }
  return all ? gc / all : 0.5;
}
export const genomeTempo = (sequences) => 40 + Math.round(60 * gcShare(sequences));

export function parseFasta(text) {
  const out = [];
  let cur = null;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    if (line[0] === '>') { cur = { header: line.slice(1), seq: '' , parts: [] }; out.push(cur); continue; }
    if (line[0] === ';') continue;
    if (!cur) { cur = { header: '', parts: [] }; out.push(cur); }
    cur.parts.push(line.toUpperCase().replace(/[\s\d*-]/g, '').replace(/U/g, 'T'));
  }
  return out.map((r) => ({ header: r.header, seq: r.parts.join('') })).filter((r) => r.seq);
}

export function describe(header) {
  const tag = (k) => (header.match(new RegExp(`\\[${k}=([^\\]]*)\\]`)) || [])[1];
  const first = header.split(/\s+/)[0] || '';
  const accession = (first.match(/([A-Z]{1,4}_?\d+\.\d+)/) || [])[1] || '';
  return {
    name: tag('gene') || tag('locus_tag') || accession || first.slice(0, 18) || 'untitled',
    protein: tag('protein') || header.slice(first.length).trim().slice(0, 80),
    accession,
  };
}

// A reading frame opens at ATG and closes at the first stop in step with it.
function longestFrame(seq) {
  let best = null;
  for (let f = 0; f < 3; f++) {
    let open = -1;
    for (let i = f; i + 3 <= seq.length; i += 3) {
      const c = seq.slice(i, i + 3);
      if (open < 0 && c === 'ATG') open = i;
      else if (open >= 0 && STOPS.has(c)) {
        if (!best || i - open > best.end - best.start) best = { start: open, end: i };
        open = -1;
      }
    }
    if (open >= 0) {
      const end = open + 3 * Math.floor((seq.length - open) / 3);
      if (!best || end - open > best.end - best.start) best = { start: open, end };
    }
  }
  return best;
}

export const MIN_CODONS = 9;

// Returns { coding, how } or throws an Error whose message can be shown as it is.
export function findCoding(seq) {
  const odd = (seq.match(/[^ACGTRYSWKMBDHVN]/) || [])[0];
  if (odd) throw new Error(`This is not DNA: it has the letter ${odd}. Paste the nucleotide sequence, not the protein.`);
  const fwd = longestFrame(seq);
  const rc = reverseComplement(seq);
  const back = longestFrame(rc);
  const len = (o) => (o ? o.end - o.start : 0);
  const flip = len(back) > len(fwd) && !(fwd && fwd.start === 0 && fwd.end >= seq.length - 3);
  const hit = flip ? back : fwd;
  if (len(hit) < MIN_CODONS * 3) throw new Error(`No reading frame here. It needs an ATG and at least ${MIN_CODONS} codons before a stop.`);
  const raw = (flip ? rc : seq).slice(hit.start, hit.end);
  let coding = '', dropped = 0;
  for (let i = 0; i < raw.length; i += 3) {
    const c = raw.slice(i, i + 3);
    if (/^[ACGT]{3}$/.test(c)) coding += c; else dropped++;
  }
  if (coding.length < MIN_CODONS * 3) throw new Error('Too many unknown letters in this sequence to read it.');
  return { coding, flip, start: hit.start, dropped, whole: !flip && hit.start === 0 && hit.end >= seq.length - 3 };
}

export const STEPS = [0.5, 1, 2, 3, 4];
export const OCTAVES = [-2, -1, 0, 1, 2];
const band = (v) => Math.min(4, Math.floor((v * 5) / 64));

export function makeGene(record) {
  const info = describe(record.header);
  const found = findCoding(record.seq);
  const { coding } = found;
  const events = [];
  // Nine letters an event; one or two codons left over stay out of the loop.
  for (let i = 0; i + 9 <= coding.length; i += 9) {
    const c = [coding.slice(i, i + 3), coding.slice(i + 3, i + 6), coding.slice(i + 6, i + 9)];
    events.push({ codons: c, v: c.map(value) });
  }
  const at = (n) => value(coding.slice(3 * n, 3 * n + 3));
  return {
    ...info, coding, found, events,
    suggested: { step: STEPS[band(at(1))], chance: Math.round((at(2) / 63) * 100), octave: OCTAVES[band(at(3))] },
  };
}

export const velocityOf = (v) => Math.round(42 + (60 * v) / 63);
export const lengthOf = (v, step) => step * (0.35 + (0.6 * v) / 63);
