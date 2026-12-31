import { open, type FileHandle } from 'node:fs/promises';

/**
 * O gravador do Chromium escreve um MP4 em pedaços, cada um com o seu índice. Isso salva o vídeo se algo cair no meio,
 * mas o Windows mostra duração zero e o player não avança. Aqui o arquivo ganha no fim um índice único, como o de qualquer câmera.
 * A imagem e o som não saem do lugar: só os índices antigos passam a se chamar "free", que os programas pulam.
 */
interface Caixa { tipo: string; em: number; tamanho: number; cabeca: number }
interface Trilha { id: number; escala: number; trak: Buffer; padrao: { duracao: number; tamanho: number; marcas: number }; inicio: number; total: number; tamanhos: number[]; duracoes: number[]; desvios: number[]; chaves: number[]; pedacos: Array<{ em: number; quantos: number; bytes: number }> }

const MAIOR_INDICE = 64 * 1024 * 1024;
const CONHECIDAS = new Set(['ftyp', 'moov', 'moof', 'mdat', 'mfra', 'free']);
const NAO_E_CHAVE = 0x10000;

const caixasDe = (b: Buffer, de = 8, ate = b.length): Caixa[] => {
  const r: Caixa[] = [];
  for (let em = de; em + 8 <= ate;) {
    const tamanho = b.readUInt32BE(em);
    if (tamanho < 8 || em + tamanho > ate) throw new Error('caixa inválida');
    r.push({ tipo: b.toString('latin1', em + 4, em + 8), em, tamanho, cabeca: 8 });
    em += tamanho;
  }
  return r;
};
const pedaco = (b: Buffer, c: Caixa): Buffer => b.subarray(c.em, c.em + c.tamanho);
const filha = (b: Buffer, ...tipos: string[]): Buffer => tipos.reduce((pai, tipo) => {
  const c = caixasDe(pai).find((x) => x.tipo === tipo);
  if (!c) throw new Error(`falta ${tipo}`);
  return pedaco(pai, c);
}, b);
const caixa = (tipo: string, ...partes: Buffer[]): Buffer => {
  const cabeca = Buffer.alloc(8);
  cabeca.writeUInt32BE(8 + partes.reduce((n, p) => n + p.length, 0));
  cabeca.write(tipo, 4, 'latin1');
  return Buffer.concat([cabeca, ...partes]);
};
const numeros = (l: number[]): Buffer => { const b = Buffer.alloc(l.length * 4); l.forEach((n, i) => b.writeUInt32BE(n >>> 0, i * 4)); return b; };
/** Repetidos seguidos viram um par (quantos, valor). */
const emPares = (l: number[]): number[] => {
  const r: number[] = [];
  for (const v of l) if (r.length && r[r.length - 1] === v) r[r.length - 2]!++; else r.push(1, v);
  return r;
};
/** mvhd, tkhd e mdhd guardam a duração em lugares diferentes, com 32 ou 64 bits. */
function comDuracao(original: Buffer, duracao: number): Buffer {
  const b = Buffer.from(original);
  const longa = b[8] === 1;
  // Em tkhd vêm o número da trilha e um espaço vazio antes da duração; nas outras, só a escala.
  const em = 12 + (longa ? 16 : 8) + (b.toString('latin1', 4, 8) === 'tkhd' ? 8 : 4);
  if (longa) b.writeBigUInt64BE(BigInt(duracao), em); else b.writeUInt32BE(Math.min(duracao, 0xffffffff), em);
  return b;
}

async function caixasDoArquivo(f: FileHandle, fim: number): Promise<Caixa[]> {
  const r: Caixa[] = [];
  const h = Buffer.alloc(16);
  for (let em = 0; em < fim;) {
    const { bytesRead } = await f.read(h, 0, 16, em);
    if (bytesRead < 8) throw new Error('fim cortado');
    const curto = h.readUInt32BE(0);
    const tamanho = curto === 1 ? Number(h.readBigUInt64BE(8)) : curto;
    // Tamanho zero é "vai até o fim": o índice novo viraria parte do vídeo.
    if (tamanho < 8 || em + tamanho > fim) throw new Error('fim cortado');
    const tipo = h.toString('latin1', 4, 8);
    if (!CONHECIDAS.has(tipo)) throw new Error('caixa desconhecida');
    r.push({ tipo, em, tamanho, cabeca: curto === 1 ? 16 : 8 });
    em += tamanho;
  }
  return r;
}
async function ler(f: FileHandle, c: Caixa): Promise<Buffer> {
  if (c.cabeca !== 8 || c.tamanho > MAIOR_INDICE) throw new Error('índice grande demais');
  const b = Buffer.alloc(c.tamanho);
  if ((await f.read(b, 0, c.tamanho, c.em)).bytesRead !== c.tamanho) throw new Error('fim cortado');
  return b;
}

function trilhasDe(moov: Buffer): Trilha[] {
  const padroes = new Map(caixasDe(filha(moov, 'mvex')).filter((c) => c.tipo === 'trex').map((c) => { const t = pedaco(filha(moov, 'mvex'), c); return [t.readUInt32BE(12), { duracao: t.readUInt32BE(20), tamanho: t.readUInt32BE(24), marcas: t.readUInt32BE(28) }] as const; }));
  return caixasDe(moov).filter((c) => c.tipo === 'trak').map((c) => {
    const trak = pedaco(moov, c);
    const tkhd = filha(trak, 'tkhd');
    const mdhd = filha(trak, 'mdia', 'mdhd');
    const id = tkhd.readUInt32BE(tkhd[8] === 1 ? 28 : 20);
    return { id, escala: mdhd.readUInt32BE(mdhd[8] === 1 ? 28 : 20), trak, padrao: padroes.get(id) ?? { duracao: 0, tamanho: 0, marcas: 0 }, inicio: -1, total: 0, tamanhos: [], duracoes: [], desvios: [], chaves: [], pedacos: [] };
  });
}

function somarPedaco(trilhas: Trilha[], moof: Buffer, noArquivo: number): void {
  for (const c of caixasDe(moof).filter((x) => x.tipo === 'traf')) {
    const traf = pedaco(moof, c);
    const tfhd = filha(traf, 'tfhd');
    const marcas = tfhd.readUInt32BE(8) & 0xffffff;
    const t = trilhas.find((x) => x.id === tfhd.readUInt32BE(12));
    // Sem "conta a partir do moof", o lugar dos dados dependeria do pedaço anterior.
    if (!t || marcas & 1 || !(marcas & 0x20000)) throw new Error('pedaço desconhecido');
    let em = 16 + (marcas & 2 ? 4 : 0);
    const proximo = (sim: number, senao: number): number => { if (!sim) return senao; em += 4; return tfhd.readUInt32BE(em - 4); };
    const duracao = proximo(marcas & 8, t.padrao.duracao);
    const tamanho = proximo(marcas & 0x10, t.padrao.tamanho);
    const comum = proximo(marcas & 0x20, t.padrao.marcas);
    const tfdt = caixasDe(traf).find((x) => x.tipo === 'tfdt');
    if (tfdt) {
      const b = pedaco(traf, tfdt);
      const agora = b[8] === 1 ? Number(b.readBigUInt64BE(12)) : b.readUInt32BE(12);
      if (t.inicio < 0) t.inicio = agora;
      // Um buraco entre dois pedaços vira tempo a mais no último quadro, e o resto continua na hora certa.
      const falta = agora - t.inicio - t.total;
      if (falta > 0 && t.duracoes.length) { t.duracoes[t.duracoes.length - 1]! += falta; t.total += falta; }
    }
    for (const x of caixasDe(traf).filter((y) => y.tipo === 'trun')) {
      const r = pedaco(traf, x);
      const tem = r.readUInt32BE(8) & 0xffffff;
      const quantos = r.readUInt32BE(12);
      if (!(tem & 1)) throw new Error('pedaço sem lugar');
      let p = 20;
      const primeira = tem & 4 ? r.readUInt32BE((p += 4) - 4) : null;
      const novo = { em: noArquivo + r.readInt32BE(16), quantos, bytes: 0 };
      if (quantos) t.pedacos.push(novo);
      for (let i = 0; i < quantos; i++) {
        const d = tem & 0x100 ? r.readUInt32BE((p += 4) - 4) : duracao;
        const n = tem & 0x200 ? r.readUInt32BE((p += 4) - 4) : tamanho;
        const m = tem & 0x400 ? r.readUInt32BE((p += 4) - 4) : i === 0 && primeira !== null ? primeira : comum;
        t.desvios.push(tem & 0x800 ? r.readInt32BE((p += 4) - 4) : 0);
        t.duracoes.push(d); t.tamanhos.push(n); t.total += d; novo.bytes += n;
        if (!(m & NAO_E_CHAVE)) t.chaves.push(t.tamanhos.length);
      }
    }
  }
}

function trakPronto(t: Trilha, escalaDoFilme: number): Buffer {
  const naoVazio = Math.max(0, t.inicio);
  const noFilme = (n: number) => Math.round((n / t.escala) * escalaDoFilme);
  const lugares = Buffer.alloc(t.pedacos.length * 8);
  t.pedacos.forEach((p, i) => lugares.writeBigUInt64BE(BigInt(p.em), i * 8));
  const porPedaco: number[] = [];
  t.pedacos.forEach((p, i) => { if (i === 0 || t.pedacos[i - 1]!.quantos !== p.quantos) porPedaco.push(i + 1, p.quantos, 1); });
  const pares = emPares(t.duracoes);
  const desvios = emPares(t.desvios);
  const stbl = caixa('stbl', filha(t.trak, 'mdia', 'minf', 'stbl', 'stsd'),
    caixa('stts', numeros([0, pares.length / 2, ...pares])),
    ...(t.desvios.some((d) => d !== 0) ? [caixa('ctts', numeros([0x01000000, desvios.length / 2, ...desvios]))] : []),
    caixa('stsc', numeros([0, porPedaco.length / 3, ...porPedaco])),
    caixa('stsz', numeros([0, 0, t.tamanhos.length, ...t.tamanhos])),
    caixa('co64', numeros([0, t.pedacos.length]), lugares),
    ...(t.chaves.length < t.tamanhos.length ? [caixa('stss', numeros([0, t.chaves.length, ...t.chaves]))] : []));
  const trocar = (b: Buffer, tipo: string, novo: (c: Buffer) => Buffer): Buffer => caixa(b.toString('latin1', 4, 8), ...caixasDe(b).map((c) => (c.tipo === tipo ? novo(pedaco(b, c)) : pedaco(b, c))));
  const mdia = (b: Buffer) => trocar(trocar(b, 'mdhd', (c) => comDuracao(c, t.total)), 'minf', (c) => trocar(c, 'stbl', () => stbl));
  // Uma trilha que começou depois espera a vez dela, em vez de sair adiantada.
  const espera = naoVazio ? caixa('edts', caixa('elst', numeros([0, 2, noFilme(naoVazio), 0xffffffff, 0x10000, noFilme(t.total), 0, 0x10000]))) : null;
  const semEdts = caixa('trak', ...caixasDe(t.trak).filter((c) => c.tipo !== 'edts').flatMap((c) => [pedaco(t.trak, c), ...(espera && c.tipo === 'tkhd' ? [espera] : [])]));
  return trocar(trocar(semEdts, 'tkhd', (c) => comDuracao(c, noFilme(naoVazio + t.total))), 'mdia', mdia);
}

/** Devolve falso, sem mudar o vídeo, quando o arquivo já tem índice ou não é como o esperado. */
export async function indexarMp4(caminho: string): Promise<boolean> {
  const f = await open(caminho, 'r+');
  try {
    const fim = (await f.stat()).size;
    const topo = await caixasDoArquivo(f, fim);
    const [velho, pronto] = topo.filter((c) => c.tipo === 'moov');
    const moofs = topo.filter((c) => c.tipo === 'moof');
    if (!velho || !moofs.length || topo[0]?.tipo !== 'ftyp') return false;
    const moov = await ler(f, velho);
    if (!caixasDe(moov).some((c) => c.tipo === 'mvex')) return false;
    const trilhas = trilhasDe(moov);
    for (const c of moofs) somarPedaco(trilhas, await ler(f, c), c.em);
    // Todo quadro precisa estar inteiro dentro de um pedaço de vídeo que existe no arquivo.
    const dados = topo.filter((c) => c.tipo === 'mdat');
    let m = 0;
    const dentro = (p: { em: number; bytes: number }): boolean => {
      while (m > 0 && dados[m]!.em > p.em) m--;
      while (m < dados.length - 1 && dados[m]!.em + dados[m]!.tamanho <= p.em) m++;
      const d = dados[m];
      return d !== undefined && p.em >= d.em + d.cabeca && p.em + p.bytes <= d.em + d.tamanho;
    };
    const cheias = trilhas.filter((t) => t.tamanhos.length);
    if (!cheias.length || cheias.some((t) => !t.escala || t.pedacos.some((p) => !dentro(p)))) return false;
    const mvhd = filha(moov, 'mvhd');
    const escala = mvhd.readUInt32BE(mvhd[8] === 1 ? 28 : 20);
    const total = Math.max(...cheias.map((t) => Math.round(((Math.max(0, t.inicio) + t.total) / t.escala) * escala)));
    const novo = caixa('moov', comDuracao(mvhd, total), ...cheias.map((t) => trakPronto(t, escala)));
    // Primeiro o índice novo inteiro no disco. Trocar o nome do antigo é o que faz ele valer: caindo antes ou depois, o vídeo abre.
    // Se já caiu entre uma coisa e outra, o índice novo está lá e só falta ele valer.
    if (!pronto) {
      try {
        if ((await f.write(novo, 0, novo.length, fim)).bytesWritten !== novo.length) throw new Error('disco cheio');
        await f.sync();
      } catch (e) {
        // Um índice pela metade fica pior que nenhum: o vídeo volta ao tamanho que tinha.
        await f.truncate(fim).catch(() => undefined);
        throw e;
      }
    }
    const livre = Buffer.from('free', 'latin1');
    await f.write(livre, 0, 4, velho.em + 4);
    for (const c of topo) if (c.tipo === 'moof' || c.tipo === 'mfra') await f.write(livre, 0, 4, c.em + 4);
    return true;
  } catch (e) {
    console.error('[gravador] O índice do vídeo não ficou pronto:', e instanceof Error ? e.message.slice(0, 80) : 'erro');
    return false;
  } finally { await f.close(); }
}
