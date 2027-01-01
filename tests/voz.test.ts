import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { configPadrao, juntarConfig } from '../nucleo/config';
import { pacoteDaVoz, PACOTES, VOZ_LEVE_PADRAO, VOZES } from '../nucleo/vozes';
import { Som } from '../src/voz/fala';
import { InstaladorDeVozes, MODELOS, MODELOS_ESTUDIO } from '../servidor/voz/modelos';
import { InicioLinux } from '../app/inicio';
import { Registro } from '../app/registro';
import { semConversa } from '../nucleo/erro';
import { abrirWav, RECEITAS, VozEstudio } from '../servidor/voz/estudio';
import { VozPronta, type MotorDeEstudio } from '../servidor/voz/pronta';
import { emWav, MotorDeVoz } from '../servidor/voz/motor';

let pasta: string;
let http: Server;
let url: string;
const conteudo = Buffer.from('modelo de mentira');
const sha256 = createHash('sha256').update(conteudo).digest('hex');
beforeEach(async () => {
  pasta = mkdtempSync(join(tmpdir(), 'menoli-voz-'));
  http = createServer((_q, r) => r.end(conteudo));
  await new Promise<void>((ok) => http.listen(0, '127.0.0.1', ok));
  url = `http://127.0.0.1:${(http.address() as AddressInfo).port}/a.onnx`;
});
afterEach(() => { http.close(); rmSync(pasta, { recursive: true, force: true }); });

describe('baixar os modelos de voz', () => {
  const um = (extra = {}) => [{ pasta: '', url, bytes: conteudo.length, sha256, precisa: ['a.onnx'], ...extra }];
  it('guarda o arquivo só quando ele é o esperado', async () => {
    const i = new InstaladorDeVozes(() => pasta, () => undefined, um());
    expect(i.estado().instaladas).toBe(false);
    expect(await i.instalar()).toBe(true);
    expect(i.estado()).toMatchObject({ instaladas: true, etapa: 'parado' });
    expect(readFileSync(join(pasta, 'a.onnx'))).toEqual(conteudo);
  });
  it.each([{ sha256: '0'.repeat(64) }, { bytes: 5 }])('recusa arquivo trocado e não deixa sobra: %o', async (extra) => {
    const i = new InstaladorDeVozes(() => pasta, () => undefined, um(extra));
    expect(await i.instalar()).toBe(false);
    expect(i.estado()).toMatchObject({ instaladas: false, erro: expect.stringMatching(/não usei/) });
    expect(readdirSync(pasta)).toEqual([]);
  });
  it('o total do download não encolhe quando um arquivo fica pronto', async () => {
    const vistos: Array<[number, number]> = [];
    const i: InstaladorDeVozes = new InstaladorDeVozes(() => pasta, () => { const e = i.estado(); if (e.etapa !== 'parado') vistos.push([e.feito, e.total]); }, ['a.onnx', 'b.onnx', 'c.onnx'].flatMap((f) => um({ precisa: [f] })));
    expect(await i.instalar()).toBe(true);
    expect(vistos.length).toBeGreaterThan(3);
    for (const [feito, total] of vistos) { expect(total).toBe(conteudo.length * 3); expect(feito).toBeLessThanOrEqual(total); }
  });
  it('continua de onde parou quando a internet cai no meio', async () => {
    const pedidos: string[] = [];
    http.removeAllListeners('request');
    http.on('request', (q, res) => {
      pedidos.push(q.headers.range ?? 'inteiro');
      const de = Number(/bytes=(\d+)-/.exec(q.headers.range ?? '')?.[1] ?? 0);
      if (de) { res.writeHead(206, { 'content-range': `bytes ${de}-${conteudo.length - 1}/${conteudo.length}` }); return res.end(conteudo.subarray(de)); }
      res.writeHead(200, { 'content-length': conteudo.length });
      res.write(conteudo.subarray(0, 6), () => setTimeout(() => res.destroy(), 30));
    });
    const i = new InstaladorDeVozes(() => pasta, () => undefined, um(), undefined, 1);
    expect(await i.instalar()).toBe(true);
    expect(pedidos).toEqual(['inteiro', 'bytes=6-']);
    expect(readFileSync(join(pasta, 'a.onnx'))).toEqual(conteudo);
  });
  it('fechar o app no meio guarda o que já veio, e servidor que não continua manda tudo', async () => {
    writeFileSync(join(pasta, 'a.onnx.parte'), 'xx');
    const i = new InstaladorDeVozes(() => pasta, () => undefined, um());
    expect(i.estado()).toMatchObject({ instaladas: false, parcial: 2, total: conteudo.length });
    expect(await i.instalar()).toBe(true);
    expect(readFileSync(join(pasta, 'a.onnx'))).toEqual(conteudo);
  });
  it('internet fora do ar deixa a parte guardada e explica', async () => {
    writeFileSync(join(pasta, 'a.onnx.parte'), 'model');
    const i = new InstaladorDeVozes(() => pasta, () => undefined, um({ url: 'http://127.0.0.1:1/' }), undefined, 1);
    expect(await i.instalar()).toBe(false);
    expect(i.estado()).toMatchObject({ parcial: 5, erro: expect.stringMatching(/está guardado/) });
    i.remover();
    expect(readdirSync(pasta)).toEqual([]);
  });
  it('não apaga pasta com o mesmo nome que não é dele', () => {
    mkdirSync(join(pasta, 'motor'));
    writeFileSync(join(pasta, 'motor', 'meu.txt'), 'meu');
    mkdirSync(join(pasta, 'motor.incompleta-minha'));
    new InstaladorDeVozes(() => pasta, () => undefined, [{ pasta: 'motor', url, bytes: 1, sha256, precisa: ['x.exe'] }]).remover();
    expect(readFileSync(join(pasta, 'motor', 'meu.txt'), 'utf8')).toBe('meu');
    expect(readdirSync(pasta)).toEqual(['motor', 'motor.incompleta-minha']);
  });
  it('o motor dividido só sai com o último modelo', async () => {
    const comum = { modelos: um({ precisa: ['motor.exe'] }), emUso: () => existsSync(join(pasta, 'a.onnx')) || existsSync(join(pasta, 'b.onnx')) };
    const [a, b] = ['a.onnx', 'b.onnx'].map((f) => new InstaladorDeVozes(() => pasta, () => undefined, um({ precisa: [f] }), comum)) as [InstaladorDeVozes, InstaladorDeVozes];
    await a.instalar(); await b.instalar();
    a.remover();
    expect(readdirSync(pasta).sort()).toEqual(['b.onnx', 'motor.exe']);
    b.remover();
    expect(readdirSync(pasta)).toEqual([]);
  });
  it('não apaga nada enquanto outro modelo baixa', async () => {
    const comum = { modelos: um({ precisa: ['motor.exe'] }), emUso: () => false };
    const [a, b] = ['a.onnx', 'b.onnx'].map((f) => new InstaladorDeVozes(() => pasta, () => undefined, um({ precisa: [f] }), comum)) as [InstaladorDeVozes, InstaladorDeVozes];
    await a.instalar();
    const baixando = b.instalar();
    a.remover();
    expect(a.estado()).toMatchObject({ instaladas: true, erro: expect.stringMatching(/Espere/) });
    expect(await baixando).toBe(true);
    expect(readdirSync(pasta).sort()).toEqual(['a.onnx', 'b.onnx', 'motor.exe']);
  });
  it('remover apaga só o que ele baixa', async () => {
    writeFileSync(join(pasta, 'outro.txt'), 'meu');
    const i = new InstaladorDeVozes(() => pasta, () => undefined, um());
    await i.instalar();
    i.remover();
    expect(i.estado().instaladas).toBe(false);
    expect(readdirSync(pasta)).toEqual(['outro.txt']);
  });
  it('sem pacote para o sistema, nunca diz que está instalado', () => {
    expect(new InstaladorDeVozes(() => pasta, () => undefined, []).estado()).toMatchObject({ instaladas: false, total: 0 });
  });
  it('não baixa de novo o que já está lá', async () => {
    writeFileSync(join(pasta, 'a.onnx'), 'meu');
    expect(await new InstaladorDeVozes(() => pasta, () => undefined, um({ url: 'http://127.0.0.1:1/' })).instalar()).toBe(true);
    expect(readFileSync(join(pasta, 'a.onnx'), 'utf8')).toBe('meu');
  });
});

describe('catálogo de vozes', () => {
  it('toda voz tem prévia, e toda voz de estúdio tem receita', () => {
    for (const v of VOZES) expect(existsSync(`public/previas/${v.id}.mp3`), `prévia ${v.id}`).toBe(true);
    const deEstudio = VOZES.filter((v) => v.pacote !== 'leve');
    expect(deEstudio.map((v) => v.id)).toEqual(Object.keys(RECEITAS).map(Number));
    for (const r of Object.values(RECEITAS)) if ('referencia' in r) expect(existsSync(`vozes/${r.referencia}.wav`), r.referencia).toBe(true);
    for (const v of deEstudio) if ('pronta' in RECEITAS[v.id]!) expect(v.nome.toLowerCase()).toBe((RECEITAS[v.id] as { pronta: string }).pronta);
    expect(pacoteDaVoz(VOZ_LEVE_PADRAO)).toBe(null);
  });
  it('todo download tem endereço fixo, tamanho e código', () => {
    for (const p of PACOTES) for (const m of MODELOS_ESTUDIO[p.id]) {
      expect(m.url).toMatch(/\/resolve\/[0-9a-f]{40}\//);
      expect(m.sha256).toMatch(/^[0-9a-f]{64}$/);
      expect(m.bytes).toBeGreaterThan(1e6);
    }
  });
  it('som que chega em pedaços fica inteiro e na ordem', () => {
    const s = new Som(1);
    let avisos = 0;
    s.aoChegar = () => { avisos++; };
    for (let i = 0; i < 5; i++) s.juntar(new Int16Array(7).fill(i * 1000));
    s.acabar();
    expect([s.n, s.completo, avisos]).toEqual([35, true, 6]);
    expect(Math.round(s.dados[34]! * 32768)).toBe(4000);
    expect(Math.round(s.dados[7]! * 32768)).toBe(1000);
  });
});

describe('voz de estúdio e a placa de vídeo', () => {
  const pc = (programas: string, mb = '9000') => ({ programas: async () => programas, memoriaLivre: async () => mb });
  const voz = (p: ReturnType<typeof pc>) => new VozEstudio(() => pasta, pasta, pasta, p);
  it.each(['obs64.exe', 'blender.exe', 'ffmpeg.exe', 'Adobe Premiere Pro.exe'])('cede a placa para %s', async (nome) => {
    const v = voz(pc(`"explorer.exe","1"\r\n"${nome}","2"`));
    expect(await v.podeUsar(11)).toBe(false);
    expect(await v.podeUsar(26)).toBe(true);
  });
  it('só usa a placa com memória livre', async () => {
    expect(await voz(pc('"explorer.exe","1"', '900')).podeUsar(11)).toBe(false);
    expect(await voz(pc('"explorer.exe","1"')).podeUsar(11)).toBe(true);
    expect(await voz(pc('')).podeUsar(7)).toBe(false);
  });
  it('lê o WAV de quem não manda aos poucos', () => {
    const { taxa, pcm } = abrirWav(emWav(new Int16Array([5, -5]).buffer, 24_000));
    expect([taxa, pcm.readInt16LE(0), pcm.readInt16LE(2)]).toEqual([24_000, 5, -5]);
    expect(() => abrirWav(Buffer.from('erro'))).toThrow();
  });
});

describe('voz sempre pronta', () => {
  let programas: string; let mb: number; let jogo: boolean; let feitos: string[]; let segurar: Promise<void> | null;
  const pc = { programas: async () => `"${programas}","1"`, memoriaLivre: async () => String(mb), jogando: () => jogo };
  class Falso implements MotorDeEstudio {
    static n = 0;
    readonly id = ++Falso.n;
    vozAtual: number | null = null;
    get aberto() { return this.vozAtual !== null; }
    get pacoteAberto() { return this.vozAtual === null ? null : pacoteDaVoz(this.vozAtual); }
    estaPronta(v: number) { return this.vozAtual === v; }
    async podeUsar() { return programas !== 'obs64.exe' && mb > 4000; }
    reservar() { /* nada */ }
    acordar() { /* nada */ }
    async aquecer(v: number) { feitos.push(`${this.id}:${v}`); await segurar; if (await this.podeUsar()) this.vozAtual = v; }
    async falar(): Promise<never> { throw new Error('não usado'); }
    soltar() { if (this.aberto) feitos.push(`${this.id}:solta`); this.vozAtual = null; }
    fechar() { this.vozAtual = null; }
  }
  const nova = () => new VozPronta(() => new Falso(), pc, undefined, 1e9);
  const logo = () => new Promise((ok) => setTimeout(ok, 5));
  beforeEach(() => { programas = 'explorer.exe'; mb = 9000; jogo = false; feitos = []; segurar = null; Falso.n = 0; });

  it('carrega ao abrir, solta para o OBS e volta sozinha', async () => {
    const v = nova(); v.querer(20, true); await logo();
    expect(v.estaPronta(20)).toBe(true);
    programas = 'obs64.exe'; await v.olhar();
    expect(v.estaPronta(20)).toBe(false);
    await v.olhar();
    expect(v.aberto).toBe(false);
    programas = 'explorer.exe'; await v.olhar();
    expect(v.estaPronta(20)).toBe(true);
    v.encerrar();
  });
  it('jogo e memória apertada também soltam, e ela só volta com folga', async () => {
    const v = nova(); v.querer(20, true); await logo(); await v.olhar();
    jogo = true; await v.olhar(); expect(v.aberto).toBe(false);
    jogo = false; await v.olhar(); expect(v.estaPronta(20)).toBe(true);
    await v.olhar(); mb = 1200; await v.olhar(); expect(v.aberto).toBe(false);
    mb = 4200; await v.olhar(); expect(v.aberto).toBe(false);
    mb = 9000; await v.olhar(); expect(v.estaPronta(20)).toBe(true);
    v.encerrar();
  });
  it('numa troca de modelo, a voz antiga fala até a nova ficar pronta', async () => {
    const v = nova(); v.querer(20, true); await logo();
    let solta: () => void = () => undefined; segurar = new Promise((ok) => { solta = ok; });
    v.querer(15, true); await logo();
    expect([v.quemFala(15), v.estaPronta(20)]).toEqual([20, true]);
    solta(); await logo();
    expect([v.quemFala(15), v.estaPronta(15)]).toEqual([15, true]);
    expect(feitos).toEqual(['1:20', '2:15', '1:solta']);
    v.encerrar();
  });
  it('sem a opção, só carrega quando chamam', async () => {
    const v = nova(); v.querer(20, false); await logo();
    expect(feitos).toEqual([]);
    v.adiantar(); await logo();
    expect(v.estaPronta(20)).toBe(true);
    v.encerrar();
  });
});

describe('abrir junto com o Linux', () => {
  it('liga, escapa o caminho e desliga', () => {
    const i = new InicioLinux('/home/eu/Meus "apps"/100%/Menoli.AppImage', join(pasta, 'autostart'));
    expect(i.ligado).toBe(false);
    i.definir(true);
    expect(i.ligado).toBe(true);
    expect(readFileSync(join(pasta, 'autostart', 'menoli.desktop'), 'utf8')).toContain('Exec="/home/eu/Meus \\\\"apps\\\\"/100%%/Menoli.AppImage" --escondido\n');
    i.definir(false);
    expect(i.ligado).toBe(false);
  });
});

describe('registro de erros', () => {
  it('guarda o tipo e o lugar do erro, sem o texto dele', () => {
    const t = semConversa(Object.assign(new TypeError('pedido: minha senha é 1234\n    at segredo falado'), { status: 429 }));
    expect(t).toMatch(/^TypeError 429 \| at /);
    expect(t).not.toMatch(/senha|segredo/);
  });
  it('aceita só linhas etiquetadas, esconde chaves e gira o arquivo', () => {
    const r = new Registro(pasta, 200);
    r.receber('[http] Error\ntexto solto de uma biblioteca\n[provedor] sk-ant-abcdefghijklmnop');
    r.receber('qrst\n');
    const t = readFileSync(r.arquivo, 'utf8');
    expect(t.split('\n')).toHaveLength(3);
    expect(t).toMatch(/\[http\] Error/);
    expect(t).toMatch(/\[oculto\]/);
    expect(t).not.toMatch(/solto|abcdef/);
    for (let i = 0; i < 20; i++) r.anotar('[teste] linha');
    expect(readdirSync(pasta).sort()).toEqual(['menoli.log', 'menoli.log.1']);
  });
});

describe('motor de voz', () => {
  it('sem os modelos, explica o que fazer', () => {
    const m = new MotorDeVoz(() => pasta, () => 'Menoli', new URL('file:///nada.js'));
    expect(() => m.ouvir(() => undefined, () => undefined)).toThrow(/ainda não foram baixadas/);
    expect(() => m.prepararFala()).toThrow(/ainda não foram baixadas/);
  });
  it('a escuta seguinte aproveita quem já carregou, sem misturar as conversas', async () => {
    const base = join(pasta, 'motor');
    for (const m of MODELOS) for (const f of m.precisa) { mkdirSync(join(base, m.pasta), { recursive: true }); writeFileSync(join(base, m.pasta, f), 'x'); }
    const linhas = join(base, 'linhas.txt');
    const falso = join(base, 'falso.mjs');
    // Ocupado ao nascer, como quem carrega um modelo. Repete o que ouviu e só anota a saída se terminou por conta própria.
    writeFileSync(falso, `import { parentPort as p } from 'node:worker_threads'; import { appendFileSync } from 'node:fs'; const f = ${JSON.stringify(linhas)};
appendFileSync(f, 'entrou '); const t = Date.now(); while (Date.now() - t < 150); p.on('message', (m) => { if (m.tipo === 'sair') { appendFileSync(f, 'saiu '); process.exit(0); }
if (m.tipo === 'zerar') p.postMessage({ tipo: 'zerado', vez: m.vez }); if (m.tipo === 'som') p.postMessage({ tipo: 'fala', texto: Buffer.from(m.pcm).toString(), volume: 1, ms: 1 }); }); p.postMessage({ tipo: 'pronto' });`);
    let nome = 'Menoli';
    const m = new MotorDeVoz(() => base, () => nome, pathToFileURL(falso), () => 60);
    const som = (t: string) => new Uint8Array(Buffer.from(t)).buffer;
    const abrir = () => { const ouviu: string[] = []; const e = m.ouvir((x) => ouviu.push(x.tipo === 'fala' ? x.texto : x.tipo), () => ouviu.push('fim')); return { ...e, ouviu }; };
    // Fala antes de carregar: nada se perde.
    const um = abrir();
    um.som(som('oi'));
    await vi.waitFor(() => expect(um.ouviu).toEqual(['pronto', 'oi']));
    um.som(som('sobra'));
    // A nova janela toma o microfone. O que sobrou da antiga não chega nela.
    const dois = abrir();
    dois.som(som('nova'));
    await vi.waitFor(() => expect(dois.ouviu).toEqual(['pronto', 'nova']));
    expect(um.ouviu).toEqual(['pronto', 'oi', 'fim']);
    expect(readFileSync(linhas, 'utf8')).toBe('entrou ');
    // Com outro nome, ele carrega de novo para aprender a ouvir.
    nome = 'Bia';
    dois.fechar();
    const tres = abrir();
    await vi.waitFor(() => expect(tres.ouviu).toEqual(['pronto']));
    expect(readFileSync(linhas, 'utf8')).toBe('entrou saiu entrou ');
    // Sem uso por um tempo, devolve a memória. Depois disso, ainda abre.
    tres.fechar();
    await vi.waitFor(() => expect(readFileSync(linhas, 'utf8')).toBe('entrou saiu entrou saiu '));
    const quatro = abrir();
    await vi.waitFor(() => expect(quatro.ouviu).toEqual(['pronto']));
    m.fechar();
    await vi.waitFor(() => expect(readFileSync(linhas, 'utf8')).toBe('entrou saiu entrou saiu entrou saiu '));
    expect(quatro.ouviu).toEqual(['pronto', 'fim']);
  });
  it('três trocas seguidas não carregam três modelos', async () => {
    const base = join(pasta, 'trocas');
    for (const m of MODELOS) for (const f of m.precisa) { mkdirSync(join(base, m.pasta), { recursive: true }); writeFileSync(join(base, m.pasta, f), 'x'); }
    const linhas = join(base, 'linhas.txt');
    const falso = join(base, 'falso.mjs');
    writeFileSync(falso, `import { parentPort as p } from 'node:worker_threads'; import { appendFileSync } from 'node:fs'; appendFileSync(${JSON.stringify(linhas)}, 'entrou '); p.on('message', (m) => { if (m.tipo === 'sair') process.exit(0); if (m.tipo === 'zerar') p.postMessage({ tipo: 'zerado', vez: m.vez }); }); p.postMessage({ tipo: 'pronto' });`);
    const m = new MotorDeVoz(() => base, () => 'Menoli', pathToFileURL(falso));
    const vistos: string[] = [];
    for (const n of [1, 2, 3]) m.ouvir((x) => vistos.push(`${n} ${x.tipo}`), () => vistos.push(`${n} fim`));
    await vi.waitFor(() => expect(vistos).toEqual(['1 fim', '2 fim', '3 pronto']));
    expect(readFileSync(linhas, 'utf8')).toBe('entrou ');
    m.fechar();
  });
  it('se a escuta cair sozinha, a próxima ainda abre', async () => {
    const base = join(pasta, 'caiu');
    for (const m of MODELOS) for (const f of m.precisa) { mkdirSync(join(base, m.pasta), { recursive: true }); writeFileSync(join(base, m.pasta, f), 'x'); }
    const falso = join(base, 'falso.mjs');
    writeFileSync(falso, `import { parentPort as p } from 'node:worker_threads'; p.on('message', (m) => process.exit(0)); p.postMessage({ tipo: 'pronto' });`);
    const m = new MotorDeVoz(() => base, () => 'Menoli', pathToFileURL(falso));
    const abrir = (aoFim: () => void) => new Promise<ReturnType<typeof m.ouvir>>((ok) => { const e = m.ouvir((x) => { if (x.tipo === 'pronto') ok(e); }, aoFim); });
    let caiu = false;
    (await abrir(() => { caiu = true; })).som(new ArrayBuffer(2));
    await vi.waitFor(() => expect(caiu).toBe(true));
    (await abrir(() => undefined)).fechar();
  });
  it('espia o começo da fala só quando pedem, e não repassa a espiada para a tela', async () => {
    const base = join(pasta, 'espia');
    for (const m of MODELOS) for (const f of m.precisa) { mkdirSync(join(base, m.pasta), { recursive: true }); writeFileSync(join(base, m.pasta, f), 'x'); }
    const falso = join(base, 'falso.mjs');
    writeFileSync(falso, `import { parentPort as p } from 'node:worker_threads'; p.on('message', (m) => { if (m.tipo === 'sair') process.exit(0); if (m.tipo === 'espiar') p.postMessage({ tipo: 'espiada', texto: 'Menoli como' }); if (m.tipo === 'som') { p.postMessage({ tipo: 'comecou' }); setTimeout(() => p.postMessage({ tipo: 'descartada' }), 30); } }); p.postMessage({ tipo: 'pronto' });`);
    const m = new MotorDeVoz(() => base, () => 'Menoli', pathToFileURL(falso));
    const vistas: string[] = [];
    const espiadas: string[] = [];
    let quer = false;
    const e = m.ouvir((x) => vistas.push(x.tipo), () => undefined, { quer: () => quer, ouviu: (t) => espiadas.push(t) });
    await vi.waitFor(() => expect(vistas).toEqual(['pronto']));
    e.som(new ArrayBuffer(2));
    await vi.waitFor(() => expect(vistas).toHaveLength(3));
    expect(espiadas).toEqual([]);
    quer = true;
    e.som(new ArrayBuffer(2));
    await vi.waitFor(() => expect(vistas).toHaveLength(5));
    expect(espiadas).toEqual(['Menoli como']);
    expect(vistas).not.toContain('espiada');
    e.fechar();
  });
  it('monta um WAV válido', () => {
    const w = emWav(new Int16Array([1, -1, 2]).buffer, 44_100);
    expect([w.toString('latin1', 0, 4), w.readUInt32LE(4), w.readUInt32LE(24), w.readUInt32LE(40), w.length]).toEqual(['RIFF', 42, 44_100, 6, 50]);
  });
});

describe('configuração da voz embutida', () => {
  const c = configPadrao();
  it('aceita só valores conhecidos', () => {
    const v = juntarConfig(c, { voz: { ouvir: 'embutido', falar: 'embutido', vozEmbutida: 99, grafias: ['Minoli', 3], pastaModelos: '\\\\servidor\\x' } }).voz;
    expect(v).toMatchObject({ ouvir: 'embutido', falar: 'embutido', vozEmbutida: 29, grafias: ['Minoli'], pastaModelos: '' });
  });
  it('trocar o nome esquece o que foi aprendido', () => {
    const antes = juntarConfig(c, { voz: { grafias: ['Minoli'] } });
    expect(juntarConfig(antes, { tema: 'claro' }).voz.grafias).toEqual(['Minoli']);
    expect(juntarConfig(antes, { nome: 'Aurora' }).voz.grafias).toEqual([]);
  });
});
