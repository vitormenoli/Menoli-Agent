import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import WebSocket from 'ws';
import type { DaEscuta, DoCliente, DoServidor } from '../nucleo/protocolo';
import { Aplicativo } from '../servidor/aplicativo';
import { DepositoEmArquivo } from '../servidor/armazenamento';
import { Cofre } from '../servidor/cofre';
import { MODELOS } from '../servidor/voz/modelos';
import { interpretar } from '../nucleo/intencoes';
import { falouDeDitar, interpretarDitado, limparDitado, ordemDoDitado } from '../nucleo/ditado';
import { ferramentasDeAjuste, type Painel } from '../nucleo/ferramentas/ajustes';
import type { Contexto } from '../nucleo/ferramentas/registro';
import { Ditado, ErroDitado, type Bloqueio, type Escritor } from '../servidor/ditado';
import { CODIGO_DITADO, DITADO_CSHARP } from '../servidor/escritorWindows';

/** Um campo de mentira: guarda o que foi escrito e recusa como o Windows recusaria. */
class Papel implements Escritor {
  texto = ''; campo = 'a'; programa = 'Bloco de notas'; bloqueio: Bloqueio | '' = ''; erro = ''; tocado = false; fechou = 0; trecho = '';
  private pode(campo: string) { if (this.erro) throw new ErroDitado(this.erro); if (this.bloqueio) throw new ErroDitado(this.bloqueio); if (campo !== this.campo) throw new ErroDitado('mudou'); }
  async janela() { return { programa: this.programa, bloqueio: this.bloqueio }; }
  async foco() { return { programa: this.programa, campo: this.campo, bloqueio: this.bloqueio }; }
  async escrever(campo: string, texto: string, junta: boolean) { this.pode(campo); this.texto += texto; this.trecho = (junta ? this.trecho : '') + texto; }
  async linha(campo: string, quantas: number) { this.pode(campo); this.trecho = '\n'.repeat(quantas); this.texto += this.trecho; }
  async apagar(campo: string, letras = this.trecho.length) { this.pode(campo); if (this.tocado) throw new ErroDitado('mexeu'); this.texto = this.texto.slice(0, -letras); this.trecho = this.trecho.slice(0, -letras); }
  encerrar() { this.fechou++; }
}
const novo = (o: { sistema?: NodeJS.Platform; falta?: string; silencioMs?: number } = {}) => {
  const papel = new Papel();
  const desligou = vi.fn();
  const d = new Ditado({ escritor: papel, sistema: o.sistema ?? 'win32', semOuvir: () => o.falta ?? '', nome: () => ({ nome: 'Menoli', grafias: [] }), aoMudar: () => undefined, aoDesligar: desligou, olharMs: 5, ...(o.silencioMs ? { silencioMs: o.silencioMs } : {}) });
  return { d, papel, desligou, dizer: async (...falas: string[]) => { for (const f of falas) await d.ouvir(f); } };
};

describe('o que liga, desliga e manda', () => {
  it.each(['começa o ditado', 'Modo ditado.', 'liga o ditado', 'escreve o que eu falar', 'Escreve o que eu falar pra mim', 'vou ditar', 'entra no modo ditado'])('"%s" liga', (t) => expect(interpretar(t, new Date())).toEqual({ acao: 'ajustar', args: { opcao: 'ditado', valor: 'ligar' } }));
  it.each(['para o ditado', 'Pare o ditado.', 'terminei de ditar', 'desliga o modo ditado', 'sai do modo ditado', 'fim do ditado'])('"%s" desliga', (t) => expect(interpretar(t, new Date())).toEqual({ acao: 'ajustar', args: { opcao: 'ditado', valor: 'desligar' } }));
  it.each(['me explica o ditado popular', 'qual é o ditado', 'escreve um texto sobre o que eu falei', 'cria um arquivo ditado.txt', 'para'])('"%s" não é com o ditado', (t) => expect(interpretarDitado(t)).toBeNull());
  it('ordem curta só vale sozinha', () => {
    expect(ordemDoDitado('Nova linha.')).toEqual({ tipo: 'linha', quantas: 1 });
    expect(ordemDoDitado('Novo parágrafo.')).toEqual({ tipo: 'linha', quantas: 2 });
    expect(ordemDoDitado('Apaga isso.')).toEqual({ tipo: 'apagar' });
    expect(ordemDoDitado('Vírgula.')).toEqual({ tipo: 'sinal', sinal: ',' });
    for (const t of ['Coloca uma nova linha de produtos.', 'Apaga isso do quadro depois.', 'O ponto fica na esquina.', 'Ele disse para o ditado continuar.']) expect(ordemDoDitado(t)).toEqual({ tipo: 'texto', texto: t });
    expect(ordemDoDitado(' ... ')).toBeNull();
  });
  it('nenhuma quebra de linha nem caractere escondido passa', () => {
    expect(limparDitado('oi\r\ntudo\u2028bem\u200b\u202e\t\u0007 aí\n')).toBe('oi tudo bem aí');
    expect(limparDitado('a'.repeat(5000))).toHaveLength(2000);
  });
});

describe('escrever', () => {
  it('junta as falas com um espaço, e "vírgula" troca o ponto que o reconhecedor pôs', async () => {
    const { d, papel, dizer } = novo();
    d.ligar();
    await dizer('Oi, Maria.', 'Tudo bem?', 'Nova linha.', 'Segue o contrato.', 'Vírgula.', 'com os anexos.', 'Ponto.');
    expect(papel.texto).toBe('Oi, Maria. Tudo bem?\nSegue o contrato, com os anexos.');
  });
  it('"apaga isso" tira só o último trecho, uma vez, e não depois que a pessoa mexeu', async () => {
    const { d, papel, dizer } = novo();
    d.ligar();
    await dizer('Um.', 'Dois.', 'apaga isso');
    expect(papel.texto).toBe('Um.');
    await dizer('apaga isso');
    expect(papel.texto).toBe('Um.');
    expect(d.estado().aviso).toMatch(/nada meu/);
    await dizer('Três.');
    expect(papel.texto).toBe('Um. Três.');
    papel.tocado = true;
    await dizer('apaga isso');
    expect(papel.texto).toBe('Um. Três.');
    expect(d.estado().aviso).toMatch(/mudou/);
  });
  it('em outro campo não junta nem apaga o de antes', async () => {
    const { d, papel, dizer } = novo();
    d.ligar();
    await dizer('Um.');
    papel.campo = 'b';
    await dizer('apaga isso', 'Dois.');
    expect(papel.texto).toBe('Um.Dois.');
  });
  it.each([['senha', /senha/], ['admin', /administrador/], ['terminal', /terminal/], ['sistema', /Executar/], ['eu', /Clique/], ['sem_campo', /campo/]] as const)('com bloqueio de %s, avisa e não escreve', async (bloqueio, aviso) => {
    const { d, papel, dizer } = novo();
    papel.bloqueio = bloqueio;
    d.ligar();
    await dizer('minha frase secreta', 'nova linha', 'apaga isso');
    expect(papel.texto).toBe('');
    expect(d.estado().aviso).toMatch(aviso);
    expect(JSON.stringify(d.estado())).not.toContain('secreta');
    papel.bloqueio = '';
    await dizer('Agora sim.');
    expect(papel.texto).toBe('Agora sim.');
  });
  it('um erro desconhecido vai para o registro sem o texto', async () => {
    const erro = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { d, papel, dizer } = novo();
    d.ligar();
    papel.erro = 'caiu';
    await dizer('minha frase secreta');
    expect(erro).toHaveBeenCalled();
    expect(JSON.stringify(erro.mock.calls)).not.toContain('secreta');
    erro.mockRestore();
  });
});

describe('ligar e desligar', () => {
  it('nasce desligado, e desligado não escreve', async () => {
    const { d, papel, dizer } = novo();
    expect(d.estado()).toMatchObject({ pode: true, ligado: false });
    await dizer('Oi.');
    expect(papel.texto).toBe('');
  });
  it('"para o ditado" desliga, com ou sem o nome, e o que estava na fila não sai', async () => {
    for (const fim of ['Para o ditado.', 'Menoli, para o ditado.', 'Menoli, para.']) {
      const { d, papel, desligou } = novo();
      d.ligar();
      const fila = d.ouvir('Não era para escrever.');
      await d.ouvir(fim);
      await fila;
      expect(d.ligado).toBe(false);
      expect(papel).toMatchObject({ texto: '', fechou: 1 });
      expect(desligou).not.toHaveBeenCalled();
    }
  });
  it('desliga sozinho depois do silêncio', async () => {
    const { d, desligou } = novo({ silencioMs: 20 });
    d.ligar();
    await vi.waitFor(() => expect(d.ligado).toBe(false));
    expect(desligou).toHaveBeenCalledOnce();
  });
  it('fora do Windows e sem a escuta do aplicativo, diz o motivo', () => {
    expect(() => novo({ sistema: 'darwin' }).d.ligar()).toThrow(/só funciona no Windows/);
    expect(novo({ sistema: 'linux' }).d.estado().pode).toBe(false);
    expect(() => novo({ falta: 'O microfone está mutado.' }).d.ligar()).toThrow(/mutado/);
  });
  it('a faixa acompanha o programa em foco', async () => {
    const { d, papel } = novo();
    d.ligar();
    await vi.waitFor(() => expect(d.estado().programa).toBe('Bloco de notas'));
    papel.programa = 'Terminal'; papel.bloqueio = 'terminal';
    await vi.waitFor(() => expect(d.estado()).toMatchObject({ programa: 'Terminal', aviso: expect.stringMatching(/terminal/) }));
    d.desligar();
  });
});

describe('só a pessoa liga', () => {
  const ditado = vi.fn(() => 'ok');
  const ajustar = ferramentasDeAjuste({ ler: () => ({ voz: {} }), ditado } as unknown as Painel).find((f) => f.nome === 'ajustar')!;
  const usar = async (origem: Contexto['origem'], pedido: string, valor = 'ligar') => ajustar.executar({ opcao: 'ditado', valor }, { origem, pedido, agora: () => new Date() } as Contexto);
  it('a IA, uma rotina e um passo de rotina não ligam, mas podem desligar', async () => {
    for (const [origem, pedido] of [['ia', 'começa o ditado'], ['comando', 'modo trabalho'], ['comando', 'Rotina: modo ditado'], ['comando', '']] as const) await expect(usar(origem, pedido)).rejects.toThrow(/Só você liga/);
    expect(ditado).not.toHaveBeenCalled();
    await usar('ia', 'chega', 'desligar');
    expect(ditado).toHaveBeenCalledWith(false);
  });
  it('a voz e o clique ligam', async () => {
    await usar('comando', 'Menoli, começa o ditado'); await usar('painel', '');
    expect(ditado).toHaveBeenLastCalledWith(true);
    expect(falouDeDitar('abre o Word e escreve o que eu falar')).toBe(true);
  });
});

it('no servidor: a fala vai para o campo, e não para a tela, a IA nem o disco', async () => {
  const pasta = mkdtempSync(join(tmpdir(), 'menoli-ditado-'));
  for (const m of MODELOS) for (const f of m.precisa) { mkdirSync(join(pasta, 'vozes', m.pasta), { recursive: true }); writeFileSync(join(pasta, 'vozes', m.pasta, f), 'x'); }
  // No lugar do reconhecedor: o "som" já é a frase escrita.
  const falso = join(pasta, 'falso.mjs');
  writeFileSync(falso, `import { parentPort as p } from 'node:worker_threads'; p.on('message', (m) => { if (m.tipo === 'sair') process.exit(0); if (m.tipo === 'som') p.postMessage({ tipo: 'fala', texto: Buffer.from(m.pcm).toString('utf8').trim(), volume: 1, ms: 1 }); }); p.postMessage({ tipo: 'pronto' });`);
  const deposito = new DepositoEmArquivo(join(pasta, 'dados.json'));
  deposito.mudar((d) => { d.config.voz.ouvir = 'embutido'; });
  const papel = new Papel();
  const app = new Aplicativo({ deposito, cofre: new Cofre(join(pasta, 'chaves')), token: 't', versao: '0', pastaDados: pasta, pastaWeb: pasta, pastasPlugins: [], trabalhadorDeVoz: pathToFileURL(falso), escritor: papel, sistema: 'win32' });
  const porta = await app.iniciar(0);
  const abrir = async <T>(caminho: string) => {
    const ws = new WebSocket(`ws://127.0.0.1:${porta}${caminho}`, { origin: `http://127.0.0.1:${porta}` });
    const chegou: T[] = [];
    ws.on('message', (m) => chegou.push(JSON.parse(String(m)) as T));
    await new Promise((ok, falha) => { ws.on('open', ok); ws.on('error', falha); });
    ws.send(JSON.stringify({ tipo: 'entrar', token: 't' }));
    await vi.waitFor(() => expect(chegou.length).toBeGreaterThan(0));
    return { ws, chegou };
  };
  try {
    const tela = await abrir<DoServidor>('/ws');
    const mic = await abrir<DaEscuta>('/voz');
    const mandar = (m: DoCliente) => tela.ws.send(JSON.stringify(m));
    const ditado = () => tela.chegou.flatMap((m) => (m.tipo === 'retrato' ? [m.retrato.ditado] : [])).at(-1)!;
    const falas = () => mic.chegou.flatMap((m) => (m.tipo === 'fala' ? [m.texto] : []));
    const dizer = async (t: string) => { const antes = falas().length; const b = Buffer.from(t); mic.ws.send(b.length % 2 ? Buffer.concat([b, Buffer.from(' ')]) : b); await vi.waitFor(() => expect(falas()).toHaveLength(antes + 1)); };
    await dizer('Antes do ditado.');
    expect(falas()).toEqual(['Antes do ditado.']);
    mandar({ tipo: 'falar', id: 'liga', texto: 'começa o ditado' });
    await vi.waitFor(() => expect(ditado()).toMatchObject({ pode: true, ligado: true }));
    await dizer('Minha frase secreta.');
    await vi.waitFor(() => expect(papel.texto).toBe('Minha frase secreta.'));
    expect(falas().at(-1)).toBe('');
    // O que a tela escreve continua sendo um pedido, e não vai para o campo.
    mandar({ tipo: 'falar', id: 'hora', texto: 'que horas são' });
    await vi.waitFor(() => expect(tela.chegou.some((m) => m.tipo === 'resposta' && m.id === 'hora')).toBe(true));
    expect(papel.texto).toBe('Minha frase secreta.');
    await dizer('Para o ditado.');
    await vi.waitFor(() => expect(ditado().ligado).toBe(false));
    await dizer('Depois do ditado.');
    expect(falas().at(-1)).toBe('Depois do ditado.');
    expect(papel.texto).toBe('Minha frase secreta.');
    mandar({ tipo: 'acao', nome: 'ajustar', args: { opcao: 'ditado', valor: 'ligar' } });
    await vi.waitFor(() => expect(ditado().ligado).toBe(true));
    mic.ws.close();
    await vi.waitFor(() => expect(ditado().ligado).toBe(false));
    expect(tela.chegou.some((m) => m.tipo === 'aviso' && m.titulo === 'Ditado desligado')).toBe(true);
    expect(JSON.stringify(tela.chegou)).not.toContain('secreta');
    tela.ws.close();
  } finally { await app.fechar(); }
  const guardado = readdirSync(pasta, { recursive: true, encoding: 'utf8' }).map((f) => join(pasta, f)).filter((f) => statSync(f).isFile()).map((f) => readFileSync(f, 'utf8')).join('');
  expect(guardado).toContain('Ditado ligado');
  expect(guardado).not.toContain('secreta');
  rmSync(pasta, { recursive: true, force: true });
}, 20_000);

it('o código do Windows não cola, não manda Enter puro e não passa o texto por comandos do PowerShell', () => {
  expect(DITADO_CSHARP).not.toMatch(/clipboard|SetText/i);
  expect(DITADO_CSHARP.match(/0x0D/g)).toHaveLength(2);
  expect(CODIGO_DITADO).not.toMatch(/ReadLine\(\)\)\s*\)\s*\{/);
  expect(DITADO_CSHARP).toContain('IsPassword');
});
