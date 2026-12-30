import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { Assistente } from '../nucleo/assistente';
import { juntarConfig } from '../nucleo/config';
import { Deposito } from '../nucleo/deposito';
import { validar } from '../nucleo/esquema';
import { Registro, type Resultado } from '../nucleo/ferramentas/registro';
import { interpretar } from '../nucleo/intencoes';
import type { DoServidor } from '../nucleo/protocolo';
import { ferramentasDeMexer } from '../servidor/ferramentas/mexer';
import { Lugares } from '../servidor/lugares';

// O caminho temporário pode vir com nome curto (RUNNER~1), e a resposta sai sempre com o real.
const base = realpathSync.native(mkdtempSync(join(tmpdir(), 'menoli-mexer-')));
afterAll(() => rmSync(base, { recursive: true, force: true }));
let n = 0;
let casa: string;
let docs: string;
let lixo: string[];
let deposito: Deposito;
let registro: Registro;
let lugares: Lugares;

beforeEach(() => {
  casa = join(base, String(++n));
  docs = join(casa, 'Documents');
  for (const p of ['Documents', 'Downloads', 'Desktop', '.ssh', 'fechada', 'lixeira']) mkdirSync(join(casa, p), { recursive: true });
  lixo = [];
  lugares = new Lugares(casa, [join(casa, 'fechada')], false);
  registro = new Registro(ferramentasDeMexer(lugares, async (l) => { for (const c of l) { lixo.push(c); renameSync(c, join(casa, 'lixeira', String(lixo.length))); } }, join(casa, 'versoes')));
  deposito = new Deposito();
  deposito.mudar((d) => { d.config = juntarConfig(d.config, { acessoArquivos: 'pc' }); });
});

const fazer = async (nome: string, args: Record<string, unknown>): Promise<Resultado> => {
  const f = registro.obter(nome)!;
  const v = validar(f.parametros, args);
  if (!v.ok) throw new Error(v.erro);
  return f.executar(v.args, { deposito, agora: () => new Date(), sinal: new AbortController().signal, origem: 'ia', pedido: '', conversa: [] } as never);
};
const por = (c: string, t = 'x') => { writeFileSync(join(casa, c), t); return join(casa, c); };
const ler = (c: string) => readFileSync(join(casa, c), 'utf8');

describe('criar e editar', () => {
  it('sem pasta vai para Documentos e nunca substitui', async () => {
    await fazer('criar_arquivo', { caminho: 'nota.txt', conteudo: 'um' });
    const r = await fazer('criar_arquivo', { caminho: 'nota.txt', conteudo: 'dois' });
    expect([ler('Documents/nota.txt'), ler('Documents/nota (2).txt')]).toEqual(['um', 'dois']);
    await r.desfazer!();
    expect(lixo).toEqual([join(docs, 'nota (2).txt')]);
  });
  it('não desfaz a criação de um arquivo que a pessoa já mudou', async () => {
    const r = await fazer('criar_arquivo', { caminho: 'nota.txt', conteudo: 'um' });
    por('Documents/nota.txt', 'meu texto');
    expect(await r.desfazer!()).toMatch(/mudou/);
    expect(lixo).toEqual([]);
  });
  it('não finge criar Word e avisa sobre arquivo que roda', async () => {
    await expect(fazer('criar_arquivo', { caminho: 'a.docx', conteudo: 'x' })).rejects.toThrow('arquivos de texto');
    const f = registro.obter('criar_arquivo')!;
    const c = deposito.ler().config;
    expect(f.exige!({ caminho: 'a.ps1' }, c)).toMatch(/roda/);
    expect(f.exige!({ caminho: 'a.PS1 ' }, c)).toMatch(/roda/);
    expect(f.exige!({ caminho: 'a.txt' }, c)).toBeNull();
    expect(registro.obter('mover_arquivo')!.exige!({ origem: 'a.txt', destino: 'a.bat' }, c)).toMatch(/roda/);
    expect(await f.detalhe!({ caminho: 'a.bat', conteudo: `${'rem '.repeat(400)}FIM` }, c)).toMatch(/FIM$/);
    await expect(fazer('criar_arquivo', { caminho: '.env', conteudo: 'x' })).rejects.toThrow('senha');
  });
  it('troca só um trecho único, guarda a versão anterior e volta', async () => {
    por('Documents/a.txt', 'casa azul\r\ncasa verde\r\n');
    await expect(fazer('editar_arquivo', { caminho: 'a.txt', modo: 'trocar', trecho: 'casa', novo: 'x' })).rejects.toThrow('2 vezes');
    const r = await fazer('editar_arquivo', { caminho: 'a.txt', modo: 'trocar', trecho: 'azul\ncasa', novo: '$& preta\ncasa' });
    expect(ler('Documents/a.txt')).toBe('casa $& preta\r\ncasa verde\r\n');
    expect(readFileSync(join(casa, 'versoes', readdirSync(join(casa, 'versoes'))[0]!), 'utf8')).toBe('casa azul\r\ncasa verde\r\n');
    await r.desfazer!();
    expect(ler('Documents/a.txt')).toBe('casa azul\r\ncasa verde\r\n');
  });
  it('não edita arquivo que não é texto nem o que parece guardar senha', async () => {
    writeFileSync(join(docs, 'foto.txt'), Buffer.from([0xff, 0xd8, 0, 1]));
    await expect(fazer('editar_arquivo', { caminho: 'foto.txt', modo: 'acrescentar', novo: 'x' })).rejects.toThrow('UTF-8');
    por('Documents/senhas.txt');
    await expect(fazer('editar_arquivo', { caminho: 'senhas.txt', modo: 'tudo', novo: '' })).rejects.toThrow('senha');
  });
});

describe('mover, copiar, renomear e apagar', () => {
  it('move vários de uma vez, sem substituir, e desfaz', async () => {
    por('Downloads/a.txt', 'novo'); por('Downloads/b.txt'); mkdirSync(join(docs, 'Notas')); por('Documents/Notas/a.txt', 'antigo');
    const r = await fazer('mover_arquivo', { origem: 'Downloads/a.txt\nDownloads/b.txt', destino: 'Documentos/Notas' });
    expect(readdirSync(join(docs, 'Notas')).sort()).toEqual(['a (2).txt', 'a.txt', 'b.txt']);
    expect(ler('Documents/Notas/a.txt')).toBe('antigo');
    await r.desfazer!();
    expect(readdirSync(join(casa, 'Downloads')).sort()).toEqual(['a.txt', 'b.txt']);
    expect(ler('Downloads/a.txt')).toBe('novo');
  });
  it('organiza com um plano só e um desfazer volta tudo, até as pastas novas', async () => {
    por('Downloads/a.jpg'); por('Downloads/b.txt'); mkdirSync(join(casa, 'Downloads', 'Textos'));
    const args = { pasta: 'Downloads', plano: 'a.jpg => Fotos/2027\nb.txt -> Textos' };
    expect(await registro.obter('organizar_arquivos')!.detalhe!(args, deposito.ler().config)).toMatch(/2 itens[^]*2027\n  a\.jpg[^]*Textos\n  b\.txt/);
    const r = await fazer('organizar_arquivos', args);
    expect(existsSync(join(casa, 'Downloads', 'Fotos', '2027', 'a.jpg'))).toBe(true);
    await r.desfazer!();
    expect(readdirSync(join(casa, 'Downloads')).sort()).toEqual(['Textos', 'a.jpg', 'b.txt']);
  });
  it('plano com linha errada, repetida ou para lugar fechado não move nada', async () => {
    por('Downloads/a.jpg');
    for (const plano of ['a.jpg', 'a.jpg => X\na.jpg => Y', `a.jpg => ${join(casa, 'fechada')}`]) {
      await expect(fazer('organizar_arquivos', { pasta: 'Downloads', plano }), plano).rejects.toThrow();
    }
    expect(readdirSync(join(casa, 'Downloads'))).toEqual(['a.jpg']);
  });
  it('copia pasta inteira e não deixa colocar dentro dela mesma', async () => {
    mkdirSync(join(docs, 'P', 'Q'), { recursive: true }); por('Documents/P/Q/x.txt', 'oi');
    await fazer('copiar_arquivo', { origem: 'P', destino: 'Desktop' });
    expect(ler('Desktop/P/Q/x.txt')).toBe('oi');
    await expect(fazer('mover_arquivo', { origem: 'P', destino: 'P/Q' })).rejects.toThrow('dentro dela mesma');
  });
  it('renomeia mantendo a extensão e recusa nome ocupado ou com barra', async () => {
    por('Documents/a.txt'); por('Documents/c.txt');
    await fazer('renomear_arquivo', { caminho: 'a.txt', nome: 'b' });
    expect(existsSync(join(docs, 'b.txt'))).toBe(true);
    await expect(fazer('renomear_arquivo', { caminho: 'b.txt', nome: 'c.txt' })).rejects.toThrow('Já existe');
    await expect(fazer('renomear_arquivo', { caminho: 'b.txt', nome: '../fora' })).rejects.toThrow('barras');
  });
  it('apagar manda para a Lixeira, e não toca nas pastas principais', async () => {
    const a = por('Documents/a.txt');
    await fazer('apagar_arquivo', { origem: 'a.txt' });
    expect(lixo).toEqual([a]);
    for (const origem of ['Documentos', '~', join(casa, 'fechada'), join(casa, '..')]) await expect(fazer('apagar_arquivo', { origem })).rejects.toThrow();
    expect(lixo).toHaveLength(1);
  });
  it('lote com um item proibido não faz nada', async () => {
    por('Downloads/a.txt');
    await expect(fazer('mover_arquivo', { origem: 'Downloads/a.txt\n~/.ssh', destino: 'Documentos' })).rejects.toThrow();
    expect(existsSync(join(casa, 'Downloads', 'a.txt'))).toBe(true);
  });
});

describe('lugares', () => {
  const ver = (c: string) => lugares.conferir(c, { acessoArquivos: 'pc', pastasBusca: [] });
  it('no PC inteiro, senhas, sistema e rede continuam fechados, mesmo por atalho', async () => {
    symlinkSync(join(casa, '.ssh'), join(docs, 'atalho'), 'junction');
    for (const c of ['~/.ssh/id_rsa', 'atalho/x', '~/fechada/x', '\\\\servidor\\pasta', '//servidor/pasta']) await expect(ver(c), c).rejects.toThrow();
    expect((await ver('Área de Trabalho/x.txt')).caminho).toBe(join(casa, 'Desktop', 'x.txt'));
  });
  it('as cercas valem mesmo quando a casa e a lista chegam por um atalho', async () => {
    const outra = `${casa}-atalho`;
    symlinkSync(casa, outra, 'junction');
    const l = new Lugares(outra, [join(outra, 'fechada'), join(outra, 'AindaNaoExiste')], false);
    const pc = { acessoArquivos: 'pc' as const, pastasBusca: [] };
    for (const c of ['~/fechada/x', join(casa, 'fechada', 'x'), join(casa, 'AindaNaoExiste', 'x'), join(casa, '.ssh', 'id_rsa')]) await expect(l.conferir(c, pc), c).rejects.toThrow();
    for (const c of [casa, join(casa, 'Documents')]) expect(() => l.conferirOrigem(c), c).toThrow();
    expect(() => l.conferirOrigem(join(casa, 'Documents', 'a.txt'))).not.toThrow();
  });
  it('lista a pasta e acha os maiores', async () => {
    por('Downloads/grande.bin', 'x'.repeat(5000)); por('Downloads/p.txt');
    expect((await fazer('listar_pasta', { caminho: 'Downloads', ordem: 'tamanho' })).texto).toMatch(/0 pastas e 2 arquivos.\ngrande\.bin/);
    expect((await fazer('arquivos_grandes', { caminho: '~' })).texto).toMatch(/^Os maiores:\n.+grande\.bin/);
  });
});

describe('confirmação', () => {
  const montar = () => {
    const saidas: DoServidor[] = [];
    const passos = [{ texto: '', chamadas: [{ id: 'c', nome: 'apagar_arquivo', args: { origem: 'a.txt' } }] }, { texto: 'pronto', chamadas: [] }];
    const a = new Assistente({ deposito, registro, agora: () => new Date(), nomeProvedor: (i) => i, prazoConfirmacaoMs: 40, emitir: (m) => saidas.push(m), provedor: async (id) => ({ id, listarModelos: async () => [], passo: async () => passos.shift()! }) });
    deposito.mudar((d) => { d.config = juntarConfig(d.config, { cerebro: 'openai', reserva: [] }); });
    return { a, pedidos: () => saidas.filter((s) => s.tipo === 'confirmacao') as Array<Extract<DoServidor, { tipo: 'confirmacao' }>> };
  };
  it('apagar pergunta mesmo se a pessoa liberou, e mostra o caminho de verdade', async () => {
    const alvo = por('Documents/a.txt');
    deposito.mudar((d) => { d.config.niveis.apagar_arquivo = 'livre'; });
    const { a, pedidos } = montar();
    await a.falar('1', 'joga fora aquele arquivo');
    expect(pedidos()[0]!.pedido.detalhe).toContain(alvo);
    expect(lixo).toEqual([]);
  });
  it('se já dá para ver que não existe, nem pergunta', async () => {
    const { a, pedidos } = montar();
    await a.falar('1', 'joga fora aquele arquivo');
    expect(pedidos()).toEqual([]);
  });
});

it.each([
  ['cria uma pasta chamada Clientes 2027 na área de trabalho', 'criar_pasta', { caminho: 'area de trabalho/Clientes 2027' }],
  ['o que tem na pasta downloads', 'listar_pasta', { caminho: 'downloads' }],
  ['abre a pasta de documentos', 'abrir_arquivo', { caminho: 'documentos' }],
])('%s', (frase, acao, args) => {
  const r = interpretar(frase, new Date());
  expect([r?.acao, r?.args]).toEqual([acao, args]);
});
