# READING FRAME

![Four genes on a sequencing film, with a red line reading them](media/film.jpg)

Plays real genes as music, in the browser. Three letters make a number, three
numbers make a note.

It opens with four human genes: **CLOCK**, which keeps the day, **FOXP2**, tied to
speech, **RHO**, which catches light, and **HBB**, from blood. Press Play.

## How a gene becomes notes

1. Each gene is one track. It is read from its start codon to its stop.
2. The letters are digits in base 4: A=0, C=1, G=2, T=3. A codon `abc` is
   `16a + 4b + c`, from 0 to 63. GAC is 33.
3. Three codons make one event:
   - the first picks the **note**
   - the second sets the **force**: `42 + 60 × V / 63`
   - the third sets the **length**: `step × (0.35 + 0.60 × V / 63)`
4. Codons 2, 3 and 4 of the gene suggest its step, its chance of playing and its
   octave. "Use the gene's own settings" applies them.
5. The tempo is `40 + 60 × the share of G and C`.
6. Genes have different lengths, so the loops drift against each other.

The DNA does not choose the scale. You do. The codon picks from two octaves of
allowed notes: the notes of the current chord, or the whole scale when Tension
lets it.

The opening piece uses step, octave and chance set by hand. Its notes and force
come from the genes.

## Light and dark

![The same genes as orange bands on a violet gel](media/gel.jpg)

Light is an X-ray film on a light box. Dark is a stained gel glowing under
ultraviolet. The page follows the system until you press the round button at the
end of the top bar, and then remembers your choice.

## Voicings

- **Line**: one note at a time.
- **Sustain**: notes run over each other, up to the number of voices.
- **Memory**: a chord where one voice changes at a time.
- **Matrix**: the nine letters in a square, read by rows and then by columns.

In Sustain and Memory the voicing sets the length, not the third codon.

## Your own genes

- Eight genes come with the page.
- **Find one at NCBI** takes a gene symbol and an organism, or an accession such
  as `NM_000207` or `NC_045512`. What you type is sent to NCBI.
- **Paste or drop** FASTA or plain DNA. It stays in the browser. If the sequence is
  not a clean coding region, the longest reading frame on either strand is used.

BAM files are not supported.

## Out

Save the first two minutes as WAV, the first three as MIDI, or play an external
instrument over MIDI with one channel for each gene.

## Install it

READING FRAME is an app: install it from the browser menu ("Install", or "Add to Home Screen" on a phone) and it opens in its own window, also without internet. `sw.js` lists the files it keeps; it is generated, and needs a rebuild when a file is added, renamed or removed.

## Run

```bash
python3 -m http.server 9403
```

```bash
npm test
```

No build and no dependencies.

## Credits

The decoding rules (base 4 codons, three codons for each event, and the force,
length and tempo formulas) are the ones shown on screen in Giorgio Sancristoforo's
[preview of Genoma](https://www.youtube.com/watch?v=2rZgV-yn6A0). This is an
independent study, not affiliated with him, and shares no code with Genoma. The
note mapping, harmony, voicings, instruments and film are this project's own.

Gene sequences: NCBI RefSeq. Fonts: Barlow Semi Condensed and Atkinson
Hyperlegible Mono, under the licences in `fonts/`.
