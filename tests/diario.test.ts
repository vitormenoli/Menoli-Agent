import { EventEmitter } from 'node:events';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PassThrough } from 'node:stream';
import { describe, expect, it } from 'vitest';
import { configPadrao, juntarConfig } from '../nucleo/config';
import { Diario, falouDoDiario, interpretarDiario, intervalo, lerDia, limparJanela, tempoCurto, tempoFalado } from '../nucleo/diario';
import { ferramentasDeDiario } from '../nucleo/ferramentas/diario';
import { discoCheio } from '../nucleo/ferramentas/pc';
import { rondaPadrao } from '../nucleo/ronda';
import type { Contexto, Resultado } from '../nucleo/ferramentas/registro';
import { interpretar } from '../nucleo/intencoes';
import { separarAtivacao } from '../nucleo/texto';
import type { Dados } from '../nucleo/tipos';
import { DiarioDoPc, lerFoco } from '../servidor/diario';

// quarta-feira, 30/12/2026
const em = (dia: number, h: number, m = 0, s = 0) => new Date(2026, 11, dia, h, m, s).getTime();
/** Uma linha a cada 10 segundos, como o vigia manda. */
function usar(d: Diario, programa: string, titulo: string, de: number, ate: number): void {
  for (let t = de; t <= ate; t += 10_000) d.olhar({ programa, titulo }, t);
}
const cheio = () => {
  const d = new Diario();
  usar(d, 'Adobe Premiere Pro', 'aula 3.prproj - Adobe Premiere Pro', em(29, 20), em(29, 21));
  usar(d, 'Google Chrome', '(3) Como cortar vídeo - YouTube - Google Chrome', em(29, 21, 0, 10), em(29, 21, 30));
  d.parar();
  usar(d, 'Visual Studio Code', 'diario.ts - menoli - Visual Studio Code', em(30, 9), em(30, 10));
  usar(d, 'Google Chrome', 'Documentação - Google Chrome', em(30, 10, 0, 10), em(30, 10, 20));
  d.olhar(null, em(30, 10, 20, 10));
  return d;
};

describe('o que é anotado', () => {
  it('soma o tempo por programa e por janela, e separa os dias', () => {
    const d = cheio();
    const hoje = d.programas(em(30, 0), em(30, 12));
    expect(hoje.map((p) => [p.programa, tempoCurto(p.ms)])).toEqual([['Visual Studio Code', '1 h'], ['Google Chrome', '20 min']]);
    expect(hoje[0]!.janelas[0]!.janela).toBe('diario.ts - menoli');
    expect(d.programas(em(29, 0), em(30, 0))[1]!.janelas[0]!.janela).toBe('Como cortar vídeo - YouTube');
  });
  it('não conta o tempo em que o PC dormiu nem quando ninguém estava lá', () => {
    const d = new Diario();
    usar(d, 'A', 'x', em(30, 9), em(30, 9, 10));
    usar(d, 'A', 'x', em(30, 11), em(30, 11, 5));
    d.olhar(null, em(30, 11, 5, 10));
    usar(d, 'A', 'x', em(30, 11, 30), em(30, 11, 31));
    expect(Math.round(d.programas(0, em(31, 0))[0]!.ms / 60_000)).toBe(16);
  });
  it('vira a meia-noite em dois dias', () => {
    const d = new Diario();
    usar(d, 'A', 'x', em(29, 23, 50), em(30, 0, 10));
    expect(tempoCurto(d.programas(em(29, 0), em(30, 0))[0]!.ms)).toBe('10 min');
    expect(tempoCurto(d.programas(em(30, 0), em(31, 0))[0]!.ms)).toBe('10 min');
  });
  it('relógio que volta não estraga a conta', () => {
    const d = new Diario();
    usar(d, 'A', 'x', em(30, 10), em(30, 10, 10));
    usar(d, 'A', 'x', em(30, 9), em(30, 9, 10));
    expect(d.programas(0, em(31, 0)).every((p) => p.ms > 0 && p.ms <= 21 * 60_000)).toBe(true);
  });
  it('trocar de janela sem parar não enche o disco', () => {
    const d = new Diario();
    for (let i = 0; i < 9000; i++) d.olhar({ programa: 'A', titulo: `aba número ${i}` }, em(30, 1) + i * 5000);
    expect(d.entre(0, em(31, 0)).length).toBeLessThan(1503);
    expect(d.programas(0, em(31, 0))[0]!.ms).toBeGreaterThan(12 * 3_600_000);
  });
  it('esquece o que passou de 14 dias', () => {
    const d = new Diario();
    usar(d, 'Velho', 'x', em(1, 10), em(1, 10, 5));
    usar(d, 'Novo', 'x', em(30, 10), em(30, 10, 5));
    expect(d.programas(0, em(31, 0)).map((p) => p.programa)).toEqual(['Novo']);
  });
  it.each([
    ['(12) Caixa de entrada - fulano@exemplo.com - Gmail - Google Chrome', 'Google Chrome', 'Caixa de entrada - … - Gmail'],
    ['● app.ts - site - Visual Studio Code', 'Visual Studio Code', 'app.ts - site'],
    ['Conversa com +55 11 91234-5678 - WhatsApp', 'WhatsApp', 'Conversa com +…'],
    ['senha: gatinho - Bloco de notas', 'Bloco de notas', ''],
    ['Bloco de notas', 'Bloco de notas', ''],
    ['', 'Jogo', ''],
  ])('o título "%s" fica limpo', (t, p, certo) => expect(limparJanela(t, p)).toBe(certo));
  it('título gigante não trava', () => {
    const antes = performance.now();
    for (const p of ['a@', '1 ', '- ', 'a.', '(1) ', 'senha ']) limparJanela(p.repeat(5000), 'x');
    expect(performance.now() - antes).toBeLessThan(200);
  });
});

describe('onde eu parei', () => {
  it('é antes da última pausa grande', () => {
    const d = cheio();
    usar(d, 'Bloco de notas', 'lista', em(30, 14), em(30, 14, 5));
    expect(d.onde(em(30, 14, 5)).map((t) => t.programa)).toEqual(['Google Chrome', 'Visual Studio Code']);
  });
  it('sem pausa, é o dia anterior', () => {
    const d = cheio();
    expect(d.onde(em(30, 10, 21)).map((t) => t.programa)).toEqual(['Google Chrome', 'Adobe Premiere Pro']);
    expect(d.onde(em(30, 10, 21), true)[0]!.janela).toBe('Como cortar vídeo - YouTube');
  });
  it('sem nada antes, não inventa', () => {
    const d = new Diario();
    usar(d, 'A', 'x', em(30, 9), em(30, 9, 5));
    expect(d.onde(em(30, 9, 5))).toEqual([]);
  });
});

describe('guardar e apagar', () => {
  it('volta igual e junta com o que já anotou', () => {
    const d = new Diario();
    usar(d, 'Agora', 'x', em(30, 11), em(30, 11, 5));
    d.abrir(cheio().escrever(), em(30, 12));
    expect(d.programas(em(30, 0), em(30, 12)).map((p) => p.programa)).toEqual(['Visual Studio Code', 'Google Chrome', 'Agora']);
  });
  it('arquivo estranho não entra', () => {
    const d = new Diario();
    d.abrir(JSON.stringify([['2026-12-30', [['A', 'x', 5, 1], ['B', 3, 1, 2], null, ['C', 'x', em(30, 1), em(30, 2)]]], ['../x', []], 7, { a: 1 }]), em(30, 12));
    expect(d.programas(0, em(31, 0)).map((p) => p.programa)).toEqual(['C']);
    expect(() => new Diario().abrir('não é json', 0)).toThrow();
  });
  it('apaga só o pedaço pedido', () => {
    const d = cheio();
    expect(d.apagar(em(30, 9, 30), em(30, 12))).toBe(true);
    expect(d.programas(em(30, 0), em(30, 12)).map((p) => [p.programa, tempoCurto(p.ms)])).toEqual([['Visual Studio Code', '30 min']]);
    expect(d.apagar(em(30, 9, 30), em(30, 12))).toBe(false);
    d.apagar(0, em(31, 0));
    expect(d.escrever()).toBe('');
  });
});

describe('entende o pedido', () => {
  const agora = new Date(2026, 11, 30, 12);
  it.each([
    ['o que eu fiz hoje?', { dia: 'hoje' }], ['O que foi que eu fiz ontem à tarde', { dia: 'ontem', parte: 'tarde' }], ['me fala o que eu fiz na segunda-feira', { dia: 'segunda' }],
    ['como foi meu dia', {}], ['o que eu fiz', {}], ['quanto tempo eu fiquei no Premiere hoje?', { dia: 'hoje', programa: 'Premiere' }], ['quanto tempo passei no PC ontem', { dia: 'ontem' }],
    ['Quanto tempo usei o Visual Studio', { programa: 'Visual Studio' }],
  ])('%s', (t, args) => { expect(interpretarDiario(t)).toEqual({ acao: 'o_que_eu_fiz', args }); expect(interpretar(t, agora)).toEqual({ acao: 'o_que_eu_fiz', args }); });
  it.each([
    ['onde eu parei?', 'onde_parei', {}], ['me lembra onde eu parei ontem', 'onde_parei', {}], ['Bom dia!', 'bom_dia', {}],
    ['liga a memória do dia', 'ajustar', { opcao: 'memoria_do_dia', valor: 'sim' }], ['desliga a memória do dia, por favor', 'ajustar', { opcao: 'memoria_do_dia', valor: 'não' }],
    ['apaga a memória do dia', 'apagar_memoria_do_dia', { quanto: 'tudo' }], ['esquece a memória do dia de hoje', 'apagar_memoria_do_dia', { quanto: 'hoje' }], ['apaga a memória do dia da última hora', 'apagar_memoria_do_dia', { quanto: 'ultima_hora' }],
  ])('%s', (t, acao, args) => expect(interpretar(t, agora)).toEqual({ acao, args }));
  it.each(['como está meu dia', 'resumo do meu dia', 'o que eu fiz de errado', 'quanto tempo falta', 'quanto tempo eu joguei hoje', 'bom dia para gravar', 'onde eu parei o carro', 'o que você fez hoje', 'memória do dia'])('"%s" não é daqui', (t) => expect(interpretarDiario(t)).toBeNull());
  it('"Bom dia, Menoli" já é um pedido, e o resto da frase continua valendo', () => {
    expect(separarAtivacao('Bom dia, Menoli!', 'Menoli')).toEqual({ chamou: true, resto: 'Bom dia' });
    expect(separarAtivacao('Bom dia Menoli, abre o Chrome', 'Menoli').resto).toBe('abre o Chrome');
    expect(separarAtivacao('Oi Menoli', 'Menoli').resto).toBe('');
  });
  it('dias e partes do dia', () => {
    expect(lerDia('quarta', agora)!.getDate()).toBe(23);
    expect(lerDia('segunda-feira passada', agora)!.getDate()).toBe(28);
    expect(lerDia('28/12', agora)!.getDate()).toBe(28);
    expect(lerDia('2026-12-27', agora)!.getDate()).toBe(27);
    expect(lerDia('semana que vem', agora)).toBeNull();
    expect(intervalo(lerDia('hoje', agora)!, 'noite', agora)).toEqual({ de: em(30, 18), ate: agora.getTime() });
    expect([tempoFalado(60_000), tempoFalado(61 * 60_000), tempoFalado(7_200_000), tempoCurto(5000)]).toEqual(['1 minuto', '1 hora e 1 minuto', '2 horas', '1 min']);
  });
  it('a IA não liga por conta própria', () => {
    expect(falouDoDiario('liga a memória do dia')).toBe(true);
    expect(falouDoDiario('resume esta página')).toBe(false);
    expect(configPadrao().diario).toBe(false);
    expect(juntarConfig(configPadrao(), { diario: 'sim' }).diario).toBe(false);
  });
});

describe('as respostas', () => {
  const dados = (mais: Partial<Dados> = {}): Dados => ({ config: configPadrao(), tarefas: [], lembretes: [], compromissos: [], notas: [], rotinas: [], objetivos: [], pessoas: [], baralhos: [], ronda: rondaPadrao(), sozinho: { teto: 0.8 }, cadernos: [], paineis: [], fatos: [], atividades: [], desenhos: [], ...mais }) as Dados;
  const rodar = async (nome: string, args: Record<string, string>, o: { diario?: Diario; d?: Dados; h?: Date; existe?: boolean; ligado?: boolean; alerta?: string; salvou?: boolean; vezes?: number } = {}): Promise<Resultado> => {
    const f = ferramentasDeDiario({ diario: o.diario ?? cheio(), existe: o.existe ?? true, ligado: () => o.ligado ?? true, alerta: async () => o.alerta ?? '', salvar: async () => o.salvou ?? true }).find((x) => x.nome === nome)!;
    const ctx = { deposito: { ler: () => o.d ?? dados(), lembrancas: { todas: () => [] } }, agora: () => o.h ?? new Date(em(30, 10, 25)), origem: 'comando', pedido: '', sinal: new AbortController().signal, conversa: 1 } as unknown as Contexto;
    let r = await f.executar(args, ctx);
    for (let i = 1; i < (o.vezes ?? 1); i++) r = await f.executar(args, ctx);
    return r;
  };
  it('os títulos aparecem na tela, mas não vão para a IA, para a voz nem para o registro', async () => {
    const r = await rodar('o_que_eu_fiz', {});
    expect(r.texto).toBe('Hoje você usou o PC por 1 h 20 min, das 9h às 10h20.\n- Visual Studio Code: 1 h (diario.ts - menoli)\n- Google Chrome: 20 min (Documentação)');
    for (const x of [r.paraIa, r.fala, r.resumo]) { expect(x).toBeTruthy(); expect(x).not.toMatch(/diario\.ts|Documentação/); }
    const p = await rodar('onde_parei', {}, { h: new Date(em(30, 14)) });
    expect(p.texto).toContain('Documentação, no Google Chrome');
    for (const x of [p.paraIa, p.fala, p.resumo]) { expect(x).toBeTruthy(); expect(x).not.toMatch(/diario\.ts|Documentação/); }
  });
  it('durante uma gravação, os títulos não aparecem nem na tela', async () => {
    const d = dados({ gravacao: { inicio: new Date(em(30, 10)).toISOString(), marcas: [] } } as unknown as Partial<Dados>);
    for (const nome of ['o_que_eu_fiz', 'onde_parei', 'bom_dia']) expect(JSON.stringify(await rodar(nome, {}, { d, h: new Date(em(30, 14)) }))).not.toMatch(/diario\.ts|Documentação|Como cortar/);
  });
  it('tempo em um programa ou em um site', async () => {
    expect((await rodar('o_que_eu_fiz', { dia: 'ontem', programa: 'premiere' })).texto).toBe('Ontem você ficou 1 h em Adobe Premiere Pro.');
    expect((await rodar('o_que_eu_fiz', { dia: 'ontem', programa: 'YouTube' })).texto).toBe('Ontem você ficou 30 min em YouTube.');
    await expect(rodar('o_que_eu_fiz', { programa: 'Photoshop' })).rejects.toThrow('Não achei Photoshop');
  });
  it('desligada ou em outro sistema, diz o porquê e ainda conta o que sabe', async () => {
    const diario = new Diario();
    await expect(rodar('o_que_eu_fiz', {}, { diario, ligado: false })).rejects.toThrow('liga a memória do dia');
    await expect(rodar('onde_parei', {}, { diario, existe: false })).rejects.toThrow('só no Windows');
    const d = dados({ tarefas: [{ id: '1', texto: 'editar o vídeo', feita: true, feitaEm: new Date(em(30, 9)).toISOString() }] } as unknown as Partial<Dados>);
    expect((await rodar('o_que_eu_fiz', {}, { diario, ligado: false, d })).texto).toMatch(/^Hoje:\nTarefas concluídas: editar o vídeo\.\nA memória do dia está desligada/);
  });
  it('bom dia: data, agenda, onde parou e o alerta, sem repetir na segunda vez', async () => {
    const d = dados({ compromissos: [{ id: '1', titulo: 'dentista', inicio: new Date(em(30, 15)).toISOString() }] } as unknown as Partial<Dados>);
    const h = new Date(em(30, 8));
    const r = await rodar('bom_dia', {}, { d, h, alerta: 'Atenção: disco.' });
    expect(r.texto).toBe('Bom dia! Hoje é quarta-feira, 30 de dezembro.\nNa agenda: dentista às 15h.\nDa última vez você parou ontem às 21h30, em Como cortar vídeo - YouTube, no Google Chrome.\nAtenção: disco.');
    expect(r.paraIa).toContain('usando Google Chrome e Adobe Premiere Pro.');
    expect(r.paraIa).not.toContain('YouTube');
    expect((await rodar('bom_dia', {}, { d, h, vezes: 2 })).texto).toBe('Bom dia de novo! Na agenda: dentista às 15h.');
    expect((await rodar('bom_dia', {}, { ligado: false, h })).texto).not.toContain('parou');
  });
  it('apagar avisa se o disco não mudou', async () => {
    expect((await rodar('apagar_memoria_do_dia', { quanto: 'ontem' })).texto).toBe('Pronto, apaguei.');
    expect((await rodar('apagar_memoria_do_dia', { quanto: 'ontem' }, { diario: new Diario() })).texto).toContain('Não tinha nada');
    await expect(rodar('apagar_memoria_do_dia', { quanto: 'tudo' }, { salvou: false })).rejects.toThrow('não consegui mudar o arquivo');
  });
  it('disco cheio só avisa quando falta pouco', () => {
    const gb = 1024 ** 3;
    const e = (livre: number, total: number) => discoCheio({ discos: [{ nome: 'C:', livre: livre * gb, total: total * gb }] } as never);
    expect(e(9, 500)).toContain('C: só tem');
    expect([e(100, 500), e(60, 2000), e(1, 16)]).toEqual(['', '', '']);
  });
});

describe('no PC', () => {
  const falso = () => Object.assign(new EventEmitter(), { stdout: new PassThrough(), stdin: new PassThrough(), pid: 0, exitCode: null, kill() { /* de mentira */ } });
  const b64 = (t: string) => Buffer.from(t).toString('base64');
  const novo = (nuncaVer: string[] = []) => {
    const processos: ReturnType<typeof falso>[] = [];
    const arquivo = join(mkdtempSync(join(tmpdir(), 'diario-')), 'diario.bin');
    let avisos = 0;
    const pc = new DiarioDoPc({ arquivo, nuncaVer: () => nuncaVer, mudou: () => { avisos++; }, sistema: 'win32', abrir: () => { const p = falso(); processos.push(p); return p as never; } });
    return { pc, processos, arquivo, avisos: () => avisos };
  };
  it('lê a linha do vigia', () => {
    expect(lerFoco(`${b64('Edição')}\t${b64('vídeo — é')}`)).toEqual({ programa: 'Edição', titulo: 'vídeo — é' });
    expect([lerFoco('-'), lerFoco(''), lerFoco(`\t${b64('x')}`)]).toEqual([null, null, null]);
  });
  it('senha, banco, janela privada e a lista da pessoa ficam de fora', () => {
    const { pc } = novo(['Discord']);
    const t = Date.now() - 3_600_000;
    ['Bitwarden', 'Nubank - Google Chrome', 'Nova guia - InPrivate', 'geral - Discord'].forEach((titulo, i) => { pc.olhar({ programa: 'Google Chrome', titulo }, t + i * 10_000); });
    expect(pc.diario.programas(0, Date.now())).toEqual([]);
    pc.olhar({ programa: 'Editor', titulo: 'aula' }, t + 60_000);
    pc.olhar({ programa: 'Editor', titulo: 'aula' }, t + 70_000);
    expect(pc.diario.programas(0, Date.now()).map((p) => p.programa)).toEqual(['Editor']);
  });
  it('um processo só, que para quando desliga', () => {
    const { pc, processos } = novo();
    pc.ligar(true); pc.ligar(true);
    expect(processos).toHaveLength(1);
    pc.ligar(false);
    pc.ligar(true);
    expect(processos).toHaveLength(2);
    void pc.fechar();
    expect(new DiarioDoPc({ arquivo: '', nuncaVer: () => [], mudou: () => undefined, sistema: 'linux' }).existe).toBe(false);
  });
  it('guarda ao fechar, abre de novo e some do disco quando apaga tudo', async () => {
    const { pc, arquivo } = novo();
    const t = Date.now() - 60_000;
    for (let i = 0; i < 5; i++) pc.olhar({ programa: 'Editor', titulo: 'aula secreta' }, t + i * 10_000);
    await pc.fechar();
    expect(existsSync(arquivo)).toBe(true);
    if (process.platform === 'win32') expect(readFileSync(arquivo, 'utf8')).toMatch(/^dpapi:[\w+/=]+$/);
    const outro = new DiarioDoPc({ arquivo, nuncaVer: () => [], mudou: () => undefined, sistema: 'win32' });
    await outro.abrir();
    expect(outro.diario.programas(0, Date.now())[0]!.janelas[0]!.janela).toBe('aula secreta');
    outro.diario.apagar(0, Date.now() + 1);
    await outro.guardar();
    expect(existsSync(arquivo)).toBe(false);
  }, 60_000);
  it('arquivo que não abre fica de lado, sem ser apagado', async () => {
    const { arquivo } = novo();
    writeFileSync(arquivo, 'dpapi:AAAA');
    const pc = new DiarioDoPc({ arquivo, nuncaVer: () => [], mudou: () => undefined, sistema: 'win32' });
    await pc.abrir();
    expect(existsSync(arquivo)).toBe(false);
    expect(readFileSync(`${arquivo}.antigo`, 'utf8')).toBe('dpapi:AAAA');
  }, 60_000);
});
