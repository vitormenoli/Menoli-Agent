import { appendFileSync, existsSync, linkSync, mkdirSync, mkdtempSync, realpathSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { Assistente } from '../nucleo/assistente';
import { juntarConfig } from '../nucleo/config';
import { Deposito } from '../nucleo/deposito';
import { lerEscolha } from '../nucleo/faxina';
import { ErroFerramenta, Registro } from '../nucleo/ferramentas/registro';
import { interpretar } from '../nucleo/intencoes';
import type { DoServidor } from '../nucleo/protocolo';
import { analisar, ferramentasDeFaxina, type Relatorio } from '../servidor/ferramentas/faxina';
import { Lugares } from '../servidor/lugares';

const base = realpathSync.native(mkdtempSync(join(tmpdir(), 'menoli-faxina-')));
afterAll(() => rmSync(base, { recursive: true, force: true }));
const DIA = 86_400_000;
const DEPOIS = Date.now() + 40 * DIA;
const KB = 1024;
let n = 0;
let casa: string;
let lugares: Lugares;
let deposito: Deposito;
beforeEach(() => {
  casa = join(base, String(++n));
  for (const p of ['Documents', 'Downloads', 'Pictures', 'fechada', 'lixeira']) mkdirSync(join(casa, p), { recursive: true });
  lugares = new Lugares(casa, [join(casa, 'fechada'), join(casa, 'lixeira')], false);
  deposito = new Deposito();
  liberar('Documents', 'Downloads', 'Pictures');
});
const liberar = (...p: string[]) => deposito.mudar((d) => { d.config = juntarConfig(d.config, { acessoArquivos: 'pastas', pastasBusca: p.map((x) => join(casa, x)) }); });
const por = (nome: string, dados: string | number = 200 * KB, letra = 'a') => { const c = join(casa, nome); mkdirSync(join(c, '..'), { recursive: true }); writeFileSync(c, typeof dados === 'string' ? dados : Buffer.alloc(dados, letra)); return c; };
const olhar = (agora = DEPOIS, prazo?: number): Promise<Relatorio> => analisar(lugares, deposito.ler().config, new AbortController().signal, agora, prazo);
const nomes = (r: Relatorio, grupo: string) => r.itens.filter((i) => i.grupo === grupo).map((i) => i.caminho.slice(casa.length + 1).replaceAll('\\', '/'));

describe('frases', () => {
  it.each(['faz uma faxina', 'faz uma limpeza no meu pc', 'o que está ocupando espaço?', 'o que tá enchendo o disco?'])('%s só olha', (t) => expect(interpretar(t, new Date())?.acao).toBe('analisar_espaco'));
  it.each([['limpa os repetidos e os instaladores', 'os repetidos e os instaladores'], ['limpa o 2 e o 5', 'o 2 e o 5'], ['manda os repetidos pra lixeira', 'os repetidos pra lixeira'], ['apaga as pastas vazias', 'as pastas vazias']])('%s', (t, escolha) => expect(interpretar(t, new Date())).toEqual({ acao: 'limpar_faxina', args: { escolha } }));
  it.each(['abre a lixeira', 'esvazia a lixeira'])('%s só abre', (t) => expect(interpretar(t, new Date())?.acao).toBe('abrir_lixeira'));
  it.each(['apaga o 3', 'apaga o arquivo repetidos.txt', 'limpa tudo', 'limpa o meu quarto', 'faz uma faxina e apaga tudo'])('"%s" não vira limpeza', (t) => expect(interpretar(t, new Date())?.acao ?? '').not.toMatch(/faxina|espaco/));
  it.each([['2, 5 e 7', [2, 5, 7], []], ['do 2 ao 4', [2, 3, 4], []], ['repetidos menos o 3', [], [3]]])('%s', (t, numeros, menos) => expect(lerEscolha(t)).toMatchObject({ numeros, menos }));
  it.each(['', 'tudo', 'repetidos e fotos da maria', 'repetidos menos', '5 ao 2', 'os arquivos'])('não adivinha "%s"', (t) => expect(lerEscolha(t)).toBeNull());
});

describe('análise', () => {
  it('repetido precisa ser idêntico, e fica o que está fora de Downloads', async () => {
    por('Downloads/foto (1).jpg'); por('Downloads/foto.jpg'); por('Pictures/viagem/foto.jpg');
    por('Pictures/outra.jpg', 200 * KB, 'b');
    const quase = Buffer.alloc(200 * KB, 'a'); quase[150 * KB] = 1; writeFileSync(join(casa, 'Pictures/quase.jpg'), quase);
    const r = await olhar();
    expect(nomes(r, 'repetidos').sort()).toEqual(['Downloads/foto (1).jpg', 'Downloads/foto.jpg']);
    expect(new Set(r.itens.map((i) => basename(i.fica!.caminho) + (i.fica!.caminho.includes('viagem') ? '!' : '')))).toEqual(new Set(['foto.jpg!']));
    expect(r.completo).toBe(true);
  });
  it('instalador velho só em Downloads, e nada dos últimos 7 dias', async () => {
    por('Downloads/setup.exe'); por('Downloads/pacote.zip', 300 * KB); por('Documents/backup.zip', 400 * KB);
    expect(nomes(await olhar(), 'instaladores')).toEqual(['Downloads/pacote.zip', 'Downloads/setup.exe']);
    expect((await olhar(Date.now() + 20 * DIA)).itens).toEqual([]);
    por('Downloads/copia.zip', 300 * KB); mkdirSync(join(casa, 'Documents/vazia'));
    expect((await olhar(Date.now() + 6 * DIA)).itens).toEqual([]);
  });
  it('pasta vazia: só a de cima, nunca a liberada', async () => {
    mkdirSync(join(casa, 'Documents/a/b/c'), { recursive: true }); mkdirSync(join(casa, 'Documents/d/e'), { recursive: true }); por('Documents/d/nota.txt', 'x');
    liberar('Documents', 'Downloads', 'Documents/a');
    const r = await olhar();
    expect(nomes(r, 'vazias')).toEqual(['Documents/a/b', 'Documents/d/e']);
  });
  it('projeto de editor, vídeo, git, programa, segredo, atalho e banco ficam de fora', async () => {
    const solta = por('Pictures/unica.png');
    for (const p of ['edicao/corte.prproj', 'cena/x.blend', 'capcut/draft_content.json', 'site/package.json', 'jogo/motor.dll']) { const d = p.split('/')[0]!; por(`Documents/${p}`, 'x'); por(`Documents/${d}/midia/a.png`); por(`Documents/${d}/b.png`); mkdirSync(join(casa, `Documents/${d}/vazia`)); }
    mkdirSync(join(casa, 'Documents/repo/.git'), { recursive: true }); por('Documents/repo/a.png'); mkdirSync(join(casa, 'Documents/repo/vazia'));
    por('Documents/v/um.mp4'); por('Documents/v/dois.mp4');
    por('Documents/s/senhas.pdf'); por('Documents/s/dados.sqlite'); por('Documents/node_modules/x/a.png'); por('fechada/a.png');
    symlinkSync(join(casa, 'fechada'), join(casa, 'Documents/atalho'), 'junction');
    linkSync(solta, join(casa, 'Pictures/mesma.png'));
    const r = await olhar();
    expect(r.itens).toEqual([]);
    expect(r.videos).toBe(400 * KB);
  });
  it('projeto solto em Documentos protege as mídias dali, e o resto continua valendo', async () => {
    por('Documents/solto.prproj', 'x'); por('Documents/a.png'); por('Documents/b.png'); por('Documents/x/c.png', 200 * KB, 'c'); por('Documents/x/d.png', 200 * KB, 'c');
    expect(nomes(await olhar(), 'repetidos')).toHaveLength(1);
  });
  it('pasta liberada dentro de um repositório não entra', async () => {
    mkdirSync(join(casa, 'Documents/repo/.git'), { recursive: true }); por('Documents/repo/img/a.png'); por('Documents/repo/img/b.png');
    liberar('Documents/repo/img');
    expect((await olhar()).itens).toEqual([]);
  });
  it('para no prazo e avisa', async () => { por('Pictures/a.png'); por('Pictures/b.png'); expect((await olhar(DEPOIS, -1)).completo).toBe(false); });
});

describe('limpeza', () => {
  let foi: string[][];
  let abriu: number;
  let agora: number;
  let mandar: (l: string[]) => Promise<void>;
  let registro: Registro;
  beforeEach(() => {
    foi = []; abriu = 0; agora = DEPOIS;
    mandar = async (l) => { foi.push(l); l.forEach((c, i) => renameSync(c, join(casa, 'lixeira', `${foi.length}-${i}`))); };
    registro = new Registro(ferramentasDeFaxina(lugares, { mandar: (l) => mandar(l), medir: async () => ({ bytes: 3 * KB * KB, itens: 2 }), abrir: async () => { abriu++; } }, () => agora));
  });
  const ctx = () => ({ deposito, sinal: new AbortController().signal }) as never;
  const analise = async () => (await registro.obter('analisar_espaco')!.executar({}, ctx())).texto;
  const detalhe = async (escolha: string) => registro.obter('limpar_faxina')!.detalhe!({ escolha }, deposito.ler().config);
  const limpar = async (escolha: string) => registro.obter('limpar_faxina')!.executar({ escolha }, ctx());

  it('mostra, confirma com a lista inteira e sobra um', async () => {
    for (let i = 0; i < 20; i++) por(`Downloads/f${i}.png`);
    por('Downloads/setup.exe', 500 * KB); mkdirSync(join(casa, 'Documents/vazia'));
    const t = await analise();
    expect(t).toMatch(/Repetidos idênticos \(19 itens[^]*e mais 4, até o número 19[^]*20\. 500 KB[^]*21\. .*vazia[^]*A Lixeira tem 2 itens, 3 MB/);
    const d = await detalhe('os repetidos e as pastas vazias menos o 2');
    expect(d.match(/^.*\.png \(200 KB\)$/gm)).toHaveLength(18);
    expect(d.match(/fica: /g)).toHaveLength(18);
    expect((await limpar('os repetidos e as pastas vazias menos o 2')).texto).toMatch(/Mandei 19 itens.*esvaziar/);
    expect(foi[0]).toHaveLength(19);
    expect(existsSync(join(casa, 'Downloads/setup.exe'))).toBe(true);
    await expect(detalhe('repetidos')).rejects.toThrow();
  });
  it('sem confirmação, sem faxina recente, com número errado ou pedindo os maiores, nada sai', async () => {
    await expect(detalhe('repetidos')).rejects.toThrow(/faxina recente/);
    por('Downloads/a.png'); por('Downloads/b.png'); await analise();
    await expect(limpar('repetidos')).rejects.toThrow(/antes do seu ok/);
    await expect(detalhe('9')).rejects.toThrow(/1 a 1/);
    await expect(detalhe('os maiores')).rejects.toThrow(/números/);
    await expect(detalhe('tudo')).rejects.toThrow(/grupos ou os números/);
    agora += 16 * 60_000;
    await expect(detalhe('repetidos')).rejects.toThrow(/faxina recente/);
    expect(foi).toEqual([]);
  });
  it('se algo mudou entre a lista e o ok, para tudo', async () => {
    const [a, b] = [por('Downloads/a.png'), por('Downloads/b (1).png')]; const v = join(casa, 'Documents/v'); mkdirSync(v); await analise();
    await detalhe('repetidos'); rmSync(a);
    await expect(limpar('repetidos')).rejects.toThrow(/cópia que ia ficar/);
    writeFileSync(a, Buffer.alloc(200 * KB, 'a')); await analise(); await detalhe('repetidos'); appendFileSync(b, 'x');
    await expect(limpar('repetidos')).rejects.toThrow(/mudou depois/);
    await analise(); await detalhe('vazias'); writeFileSync(join(v, 'novo.txt'), 'x');
    await expect(limpar('vazias')).rejects.toThrow(/não está mais vazia/);
    expect(foi).toEqual([]);
  });
  it('virou projeto depois da lista: para', async () => {
    por('Pictures/p/a.png'); por('Pictures/p/b.png'); await analise(); await detalhe('repetidos');
    por('Pictures/p/novo.blend', 'x');
    await expect(limpar('repetidos')).rejects.toThrow(/projeto/);
  });
  it('se a Lixeira falhar no meio, conta quantos foram', async () => {
    for (const x of 'abc') por(`Downloads/${x}.png`);
    await analise(); await detalhe('repetidos');
    mandar = async (l) => { renameSync(l[0]!, join(casa, 'lixeira', 'um')); throw new ErroFerramenta('A Lixeira encheu.'); };
    expect((await limpar('repetidos')).texto).toMatch(/Mandei 1 de 2 itens.*encheu/);
  });
  it('no modo autônomo também pergunta, e abrir a Lixeira não esvazia', async () => {
    por('Downloads/a.png'); por('Downloads/b.png');
    const saidas: DoServidor[] = [];
    deposito.mudar((d) => { d.config = juntarConfig(d.config, { autonomo: 'sempre', niveis: { limpar_faxina: 'livre' } }); });
    const a = new Assistente({ deposito, registro, nomeProvedor: (i) => i, emitir: (m) => saidas.push(m), provedor: async () => { throw new Error('sem IA'); } });
    await a.falar('1', 'faz uma faxina');
    const vez = a.falar('2', 'limpa os repetidos');
    await expect.poll(() => saidas.find((s) => s.tipo === 'confirmacao')).toBeTruthy();
    expect(foi).toEqual([]);
    const c = saidas.find((s) => s.tipo === 'confirmacao') as Extract<DoServidor, { tipo: 'confirmacao' }>;
    expect(c.pedido.detalhe).toMatch(/fica: /);
    a.confirmar(c.pedido.id, true);
    await vez;
    expect(foi).toHaveLength(1);
    await a.falar('3', 'esvazia a lixeira');
    expect(abriu).toBe(1);
  });
});
