import { describe, expect, it } from 'vitest';
import { Assistente } from '../nucleo/assistente';
import { dadosVazios } from '../nucleo/config';
import { Deposito } from '../nucleo/deposito';
import { esquema } from '../nucleo/esquema';
import { ferramentaDoSozinho } from '../nucleo/ferramentas/sozinho';
import { Registro, type Ferramenta } from '../nucleo/ferramentas/registro';
import type { Limite } from '../nucleo/limites';
import type { DoServidor } from '../nucleo/protocolo';
import type { Passo, Provedor } from '../nucleo/provedores/tipos';
import { avisoDaFolga, comEspera, emFolga, esperaDe, interpretarSozinho, lerPausa, oQueVem, proximaHora, sozinhoDoDisco, type FontesDoSozinho, type Sozinho } from '../nucleo/sozinho';
import type { Rotina } from '../nucleo/tipos';

/** Segunda, 4 de janeiro de 2027, 14h10. */
const SEG = new Date(2027, 0, 4, 14, 10);
const IA = { id: 'claude-code', nome: 'Claude Code' };
const limite = (usado: number, mais: Partial<Limite> = {}): Limite => ({ provedor: 'claude-code', janela: 'sessao', usado, renovaEm: +SEG + 2 * 3_600_000, vistoEm: +SEG - 60_000, ...mais });
const rotina = (id: string, mais: Partial<Rotina> = {}): Rotina => ({ id, nome: id, passos: ['que horas são'], ligada: true, hora: '20:00', dias: [1, 2, 3, 4, 5], ...mais }) as Rotina;
const fontes = (mais: Partial<FontesDoSozinho> = {}): FontesDoSozinho => ({ rotinas: [], tarefas: [], objetivos: { lista: [], andando: [], avanca: true }, ...mais });

describe('por que ele espera', () => {
  it('a pausa vale até a hora dita, ou até mandar voltar', () => {
    expect(esperaDe({ teto: 0.8 }, [], IA, SEG)).toBeNull();
    expect(esperaDe({ teto: 0.8, folga: {} }, [], IA, SEG)).toEqual({ por: 'folga', texto: 'Parado até você mandar voltar.' });
    const ate = new Date(2027, 0, 4, 18).toISOString();
    expect(esperaDe({ teto: 1, folga: { ate } }, [], IA, SEG)).toEqual({ por: 'folga', texto: 'Parado até as 18h.', volta: ate });
    expect(esperaDe({ teto: 1, folga: { ate } }, [], IA, new Date(2027, 0, 4, 18, 0, 1))).toBeNull();
  });
  it('o limite da IA em uso segura, e só o dela', () => {
    expect(esperaDe({ teto: 0.8 }, [limite(0.79)], IA, SEG)).toBeNull();
    const e = esperaDe({ teto: 0.8 }, [limite(0.86)], IA, SEG)!;
    expect(e.por).toBe('limite');
    expect(e.texto).toContain('86%');
    expect(e.texto).toContain('Claude Code');
    expect(e.texto).toContain('16h10');
    expect(esperaDe({ teto: 0.8 }, [limite(0.99, { provedor: 'codex' })], IA, SEG)).toBeNull();
    expect(esperaDe({ teto: 1 }, [limite(1)], IA, SEG)).toBeNull();
  });
  it('um número velho não segura para sempre', () => {
    expect(esperaDe({ teto: 0.8 }, [limite(0.95, { renovaEm: +SEG - 1 })], IA, SEG)).toBeNull();
    expect(esperaDe({ teto: 0.8 }, [limite(0.95, { renovaEm: undefined as never, vistoEm: +SEG - 6 * 3_600_000 })], IA, SEG)).toBeNull();
    // O limite por minuto passa sozinho, e não conta.
    expect(esperaDe({ teto: 0.8 }, [limite(1, { janela: 'minuto' })], IA, SEG)).toBeNull();
  });
  it('com dois cheios, vale o que demora mais', () => {
    const semana = +SEG + 3 * 86_400_000;
    expect(esperaDe({ teto: 0.8 }, [limite(0.9), limite(0.9, { janela: 'semana', renovaEm: semana })], IA, SEG)!.volta).toBe(new Date(semana).toISOString());
  });
  it('do disco: uma data estragada não solta o que a pessoa parou', () => {
    expect(sozinhoDoDisco(undefined)).toEqual({ teto: 0.8 });
    expect(sozinhoDoDisco({ teto: 0.33 })).toEqual({ teto: 0.8 });
    expect(sozinhoDoDisco({ teto: 0.6, folga: { ate: 'ontem' } })).toEqual({ teto: 0.6, folga: {} });
    expect(sozinhoDoDisco({ teto: 1, folga: null })).toEqual({ teto: 1 });
  });
  it('a tela recebe o motivo, e o bom dia lembra da pausa esquecida', () => {
    const s: Sozinho = { teto: 0.8, folga: {} };
    expect(comEspera(s, esperaDe(s, [], IA, SEG))).toEqual({ teto: 0.8, folga: {}, espera: { por: 'folga', texto: 'Parado até você mandar voltar.' } });
    expect(avisoDaFolga(s, SEG)).toContain('até mandar voltar');
    expect(avisoDaFolga({ teto: 0.8 }, SEG)).toBe('');
  });
});

describe('até quando', () => {
  const em = (t: string): string => { const d = lerPausa(t, SEG); return d instanceof Date ? `${d.getMonth() + 1}/${d.getDate()} ${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}` : String(d); };
  it.each([
    ['até as 18h', '1/4 18:00'], ['até 18h', '1/4 18:00'], ['por 2 horas', '1/4 16:10'], ['por 1 hora', '1/4 15:10'], ['por 30 minutos', '1/4 14:40'], ['pelas próximas 3 horas', '1/4 17:10'],
    ['até amanhã', '1/5 6:00'], ['até amanhã às 9h', '1/5 9:00'], ['até sexta', '1/8 6:00'], ['hoje', '1/5 0:00'], ['por hoje', '1/5 0:00'], ['até o fim do dia', '1/5 0:00'],
    ['', 'undefined'], ['até eu mandar', 'undefined'], ['até segunda ordem', 'undefined'],
    ['até o João chegar', 'null'], ['por causa do calor', 'null'],
  ])('%s', (dito, quando) => { expect(em(dito)).toBe(quando); });
});

describe('o que vem', () => {
  it('a próxima vez pula o que já passou hoje e os dias de folga', () => {
    expect(proximaHora({ horas: ['09:00', '18:00'], dias: [1] }, SEG)).toBe(new Date(2027, 0, 4, 18).toISOString());
    expect(proximaHora({ horas: ['09:00'], dias: [1] }, SEG)).toBe(new Date(2027, 0, 11, 9).toISOString());
    expect(proximaHora({ horas: ['09:00'], dias: [] }, SEG)).toBe('');
  });
  it('junta tudo, do que vem antes para o que vem depois', () => {
    const l = oQueVem(fontes({
      rotinas: [rotina('Fechar o dia'), rotina('Parada', { ligada: false }), rotina('Só quando eu peço', { hora: undefined as never, dias: undefined as never })],
      ronda: { ligada: true, horas: ['09:00', '17:00'], dias: [1, 2, 3, 4, 5], olhar: [], voltas: [], andando: false } as never,
      vigiadas: [{ id: 'p1', nome: 'Teclado', url: 'https://loja.example/t', proxima: new Date(2027, 0, 4, 14, 40).toISOString(), cada: 'de hora em hora' }, { id: 'p2', nome: 'Parou', url: 'https://loja.example/x' }] as never,
      paineis: { lista: [], cadernos: [], buscas: [{ id: 'b1', painel: 'p9', titulo: 'Canal: Notícias', horas: ['07:00'], dias: [2] }] },
      tarefas: [{ id: 't', texto: 'x', feita: false, criadaEm: '' }], adiantar: { ligado: true, fazendo: '', fila: [] },
    }), SEG);
    expect(l.map((x) => x.titulo)).toEqual(['Teclado', 'Ronda', 'Fechar o dia', 'Canal: Notícias', 'Adiantar a sua lista']);
    expect(l.find((x) => x.de === 'painel')!.alvo).toBe('p9');
    expect(l.filter((x) => x.gasta).map((x) => x.de)).toEqual(['ronda', 'painel', 'lista']);
  });
  it('na pausa, conta de quando ela acaba, e sem data não promete hora', () => {
    const r = { rotinas: [rotina('Fechar o dia')], vigiadas: [{ id: 'p1', nome: 'Teclado', url: 'https://loja.example/t', proxima: new Date(2027, 0, 4, 14, 40).toISOString(), cada: 'de hora em hora' }] as never };
    const ate = new Date(2027, 0, 5, 6).toISOString();
    expect(oQueVem(fontes({ ...r, sozinho: { teto: 0.8, folga: { ate } } }), SEG).map((x) => x.quando)).toEqual([ate, new Date(2027, 0, 5, 20).toISOString()]);
    expect(oQueVem(fontes({ ...r, sozinho: { teto: 0.8, folga: {} } }), SEG).map((x) => x.quando)).toEqual(['', '']);
  });
  it('sem nada ligado, a lista é vazia', () => { expect(oQueVem(fontes({ tarefas: [{ id: 't', texto: 'x', feita: false, criadaEm: '' }], adiantar: { ligado: false, fazendo: '', fila: [] } }), SEG)).toEqual([]); });
});

describe('falando', () => {
  it.each([
    ['o que você faz sozinho?', 'ver'], ['o que você vai fazer sozinho hoje?', 'ver'], ['me mostra o que você faz por conta própria', 'ver'], ['o que tá programado pra rodar sozinho?', 'ver'],
    ['para de fazer coisas sozinho', 'pausar'], ['não faz nada sozinho', 'pausar'], ['não faça mais nada sem eu pedir', 'pausar'], ['pausa tudo que você faz sozinho', 'pausar'],
    ['pode voltar a trabalhar sozinho', 'voltar'], ['volta a fazer as coisas sozinho', 'voltar'], ['já pode trabalhar sozinho de novo', 'voltar'],
    ['só trabalhe sozinho até 70% do limite', 'limite'],
  ])('%s', (frase, fazer) => { expect(interpretarSozinho(frase)?.args.fazer).toBe(fazer); });
  it('leva até quando', () => {
    expect(interpretarSozinho('não faz nada sozinho até as 18h')?.args).toEqual({ fazer: 'pausar', ate: 'ate as 18h' });
    expect(interpretarSozinho('para de trabalhar sozinho por 2 horas')?.args).toEqual({ fazer: 'pausar', ate: 'por 2 horas' });
  });
  it.each(['para de gravar', 'não faz nada', 'o que você fez sozinho ontem?', 'faz um site sozinho', 'eu trabalho sozinho', 'pausa a música', 'pode voltar'])('não é com isto: %s', (frase) => { expect(interpretarSozinho(frase)).toBeNull(); });
});

function montar(mais: { limites?: Limite[]; roteiro?: (vez: number) => Passo } = {}) {
  const deposito = new Deposito(), saiu: DoServidor[] = [];
  let agora = SEG, vez = 0;
  deposito.mudar((d) => { d.config.cerebro = 'claude-code'; d.rotinas = [rotina('Noite')]; });
  const f = (nome: string, extra: Partial<Ferramenta> = {}): Ferramenta => ({ nome, titulo: nome, descricao: nome, grupo: 'pc', nivel: 'livre', parametros: esquema({}), executar: () => ({ texto: 'ok' }), ...extra });
  const registro = new Registro([
    f('que_horas', { frases: ['que horas são'] }), f('ler_pagina', { soLeitura: true, parametros: esquema({ url: { type: 'string', description: 'url' } }), executar: () => ({ texto: 'site', externo: true }) }),
    ferramentaDoSozinho({ deposito, fontes: () => ({ ...deposito.ler(), objetivos: { lista: [], andando: [], avanca: true } }) as never, espera: () => esperaDe(deposito.ler().sozinho, mais.limites ?? [], IA, agora), mostrar: () => saiu.push({ tipo: 'acompanhar', ver: 'sozinho' }) }),
  ]);
  const provedor = { id: 'x', passo: async () => mais.roteiro?.(vez++) ?? { texto: 'oi', chamadas: [] } } as unknown as Provedor;
  const assistente = new Assistente({ deposito, registro, emitir: (m) => saiu.push(m), provedor: async () => provedor, nomeProvedor: (id) => id, agora: () => agora });
  return {
    deposito, assistente, saiu, rodou: () => saiu.flatMap((m) => (m.tipo === 'rotina' ? [m.nome] : [])), hora: (d: Date) => { agora = d; }, folga: () => deposito.ler().sozinho.folga,
    respostas: () => saiu.flatMap((m) => (m.tipo === 'resposta' ? [m.texto] : [])), avisos: () => saiu.flatMap((m) => (m.tipo === 'aviso' ? [m] : [])), cartoes: () => saiu.flatMap((m) => (m.tipo === 'confirmacao' ? [m.pedido] : [])),
  };
}

describe('na conversa', () => {
  it('pausa, conta até quando, volta e desfaz', async () => {
    const c = montar();
    await c.assistente.falar('1', 'não faz nada sozinho até as 18h');
    expect(c.folga()).toEqual({ ate: new Date(2027, 0, 4, 18).toISOString() });
    expect(c.respostas().at(-1)).toContain('até as 18h');
    await c.assistente.falar('2', 'pode voltar a trabalhar sozinho');
    expect(c.folga()).toBeUndefined();
    await c.assistente.falar('3', 'para de fazer coisas sozinho');
    expect(c.folga()).toEqual({});
    await c.assistente.falar('4', 'desfaz');
    expect(c.folga()).toBeUndefined();
  });
  it('não entendeu até quando: diz, e não pausa pela metade', async () => {
    const c = montar();
    await c.assistente.falar('1', 'não faz nada sozinho até o João chegar');
    expect(c.folga()).toBeUndefined();
    expect(c.respostas().at(-1)).toContain('Não entendi até quando');
  });
  it('mostra a lista e abre a tela', async () => {
    const c = montar();
    await c.assistente.falar('1', 'o que você faz sozinho?');
    expect(c.respostas().at(-1)).toContain('Rotina: Noite');
    expect(c.saiu).toContainEqual({ tipo: 'acompanhar', ver: 'sozinho' });
  });
  it('voltar com o limite da IA no fim diz que ainda espera', async () => {
    const c = montar({ limites: [limite(0.9)] });
    c.deposito.mudar((d) => { d.sozinho = { teto: 0.8, folga: {} }; });
    await c.assistente.falar('1', 'pode voltar a trabalhar sozinho');
    expect(c.respostas().at(-1)).toContain('Esperando o limite');
  });
  it('a IA que leu algo de fora pausa, mas não solta sem o clique', async () => {
    const chama = (nome: string, args: Record<string, unknown> = {}): Passo => ({ texto: '', chamadas: [{ id: nome, nome, args }] }) as Passo;
    const c = montar({ roteiro: (v) => [chama('ler_pagina', { url: 'https://exemplo.com' }), chama('trabalho_sozinho', { fazer: 'voltar' }), { texto: 'Fiz.', chamadas: [] } as Passo][v] ?? ({ texto: 'Fim.', chamadas: [] } as Passo) });
    c.deposito.mudar((d) => { d.config.autonomo = 'tudo'; d.sozinho = { teto: 0.8, folga: {} }; });
    const fala = c.assistente.falar('1', 'me conta o que tem de interessante naquela matéria da revista');
    for (let i = 0; i < 300 && !c.cartoes().length; i++) await new Promise((ok) => setTimeout(ok, 5));
    expect(c.cartoes()).toHaveLength(1);
    c.assistente.confirmar(c.cartoes()[0]!.id, false);
    await fala;
    expect(c.folga()).toEqual({});
  });
});

describe('a pausa vale de verdade', () => {
  const NOITE = new Date(2027, 0, 4, 20, 0, 5);
  it('sem pausa, a rotina roda na hora', async () => {
    const c = montar();
    c.hora(NOITE); c.assistente.tique();
    for (let i = 0; i < 200 && !c.rodou().length; i++) await new Promise((ok) => setTimeout(ok, 5));
    expect(c.rodou()).toEqual(['Noite']);
  });
  it('na pausa, a rotina de hoje passa em silêncio, e a de amanhã roda', async () => {
    const c = montar();
    c.deposito.mudar((d) => { d.sozinho = { teto: 0.8, folga: { ate: new Date(2027, 0, 5, 6).toISOString() } }; });
    c.hora(NOITE); c.assistente.tique();
    await new Promise((ok) => setTimeout(ok, 40));
    expect(c.rodou()).toEqual([]);
    expect(c.avisos()).toEqual([]);
    c.hora(new Date(2027, 0, 5, 6, 0, 5)); c.assistente.tique();
    await new Promise((ok) => setTimeout(ok, 40));
    expect(c.rodou()).toEqual([]);
    expect(c.avisos()).toEqual([]);
    c.hora(new Date(2027, 0, 5, 20, 0, 5)); c.assistente.tique();
    for (let i = 0; i < 200 && !c.rodou().length; i++) await new Promise((ok) => setTimeout(ok, 5));
    expect(c.rodou()).toEqual(['Noite']);
  });
  it('o lembrete continua avisando', () => {
    const c = montar();
    c.deposito.mudar((d) => { d.sozinho = { teto: 0.8, folga: {} }; d.lembretes = [{ id: 'l', texto: 'Dentista', quando: new Date(2027, 0, 4, 20).toISOString(), avisado: false }] as never; });
    c.hora(NOITE); c.assistente.tique();
    expect(c.avisos().map((a) => a.texto).join()).toContain('Dentista');
  });
  it('nos dados novos, ele começa sem pausa e guardando 20% do limite', () => { expect(dadosVazios().sozinho).toEqual({ teto: 0.8 }); expect(emFolga(dadosVazios().sozinho, SEG)).toBe(false); });
});
