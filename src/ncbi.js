// Looks genes up at NCBI, the public archive. Only the words typed in the form are sent.
const API = 'https://eutils.ncbi.nlm.nih.gov/entrez/eutils/';
const LIMIT = 3e6;

async function ask(path, params) {
  let r;
  try { r = await fetch(API + path + '?' + new URLSearchParams(params)); } catch { throw new Error('Could not reach NCBI. Check the connection, or paste the sequence instead.'); }
  if (r.status === 429) throw new Error('NCBI is asking for a pause. Try again in a few seconds.');
  if (!r.ok) throw new Error(`NCBI answered with an error (${r.status}). Check the name or the accession.`);
  return r;
}

export async function lookUp(gene, organism) {
  gene = gene.trim();
  let id = /^[A-Z]{1,2}_?\d{5,}(\.\d+)?$/i.test(gene) ? gene : null;
  // RefSeq Select names one transcript per gene, but only for some animals.
  for (const filter of id ? [] : ['refseq_select[filter]', 'refseq[filter]']) {
    const clean = (s) => s.replace(/[[\]"()]/g, ' ');
    const r = await ask('esearch.fcgi', { db: 'nuccore', retmode: 'json', idtype: 'acc', retmax: 40, term: `${clean(gene)}[gene] AND "${clean(organism)}"[orgn] AND ${filter}` });
    const list = (await r.json()).esearchresult?.idlist || [];
    id = list.find((x) => x.startsWith('NM_')) || list.find((x) => x.startsWith('XM_'));
    if (id) break;
  }
  if (!id) throw new Error(`NCBI has no reference transcript for ${gene} in ${organism}. Try the gene's short symbol and the Latin name.`);
  const r = await ask('efetch.fcgi', { db: 'nuccore', id, rettype: 'fasta_cds_na', retmode: 'text' });
  const reader = r.body.getReader(), dec = new TextDecoder();
  let text = '';
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    text += dec.decode(value, { stream: true });
    if (text.length > LIMIT) { reader.cancel(); throw new Error('That is a whole chromosome. Ask for one gene, or one transcript (NM_…).'); }
  }
  if (!text.includes('>')) throw new Error(`${id} has no coding sequence.`);
  return text;
}
