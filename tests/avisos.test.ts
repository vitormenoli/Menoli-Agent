import { beforeEach, describe, expect, it, vi } from 'vitest';
import { interpretarAjuste } from '../nucleo/ajustes';
import { Avisos, lerAviso, semTexto, type AvisoDoSistema } from '../nucleo/avisos';
import type { DoServidor } from '../nucleo/protocolo';

const falso = vi.hoisted(() => {
  const notas: Nota[] = [];
  class Nota {
    static isSupported() { return true; }
    ouvintes = new Map<string, () => void>(); aberta = false;
    constructor(readonly o: Record<string, unknown>) { notas.push(this); }
    on(n: string, f: () => void) { this.ouvintes.set(n, f); return this; }
    show() { this.aberta = true; } close() { this.aberta = false; this.ouvintes.get('close')?.(); }
  }
  return { Nota, notas };
});
vi.mock('electron', () => ({ Notification: falso.Nota }));
const { AvisosDoSistema } = await import('../app/avisos');

describe('o que merece uma notificação', () => {
  const eu = { nome: 'Menoli', voz: { falar: 'desligado' } };
  let a: Avisos;
  const ver = (m: unknown, agora = 0, quem = eu) => a.ver(m as DoServidor, quem, agora);
  const resposta = (texto: string, mais = {}) => ({ tipo: 'resposta', id: 'r', texto, ...mais });
  beforeEach(() => { a = new Avisos(); });

  it('a resposta que demorou, com o começo dela e sem as marcas do texto', () => {
    ver({ tipo: 'estado', estado: 'pensando' }, 1000); ver({ tipo: 'estado', estado: 'trabalhando' }, 9000);
    expect(ver(resposta('**Pronto.** O site está em `D:\\site`.'), 12_000)).toEqual({ avisar: { tipo: 'resposta', id: 'r', titulo: 'Menoli terminou', texto: 'Pronto. O site está em D:\\site.', calado: false } });
  });
  it('a rápida não, nem a que veio sem pedido', () => {
    ver({ tipo: 'estado', estado: 'pensando' }, 1000); expect(ver(resposta('oi'), 5000)).toBeNull();
    ver({ tipo: 'estado', estado: 'dormindo' }, 5000); expect(ver(resposta('Gravação salva.'), 99_000)).toBeNull();
    ver({ tipo: 'estado', estado: 'pensando' }, 100_000); expect(ver(resposta('oi'), 101_000)).toBeNull();
  });
  it('a de uma rotina na hora marcada sempre, e o erro diz que não deu', () => {
    ver({ tipo: 'rotina', id: 'r', nome: 'Bom dia' }); ver({ tipo: 'estado', estado: 'pensando' }, 10);
    expect(ver(resposta('Sem internet.', { erro: true }), 20)).toMatchObject({ avisar: { titulo: 'Menoli não conseguiu terminar' } });
    expect(ver(resposta('outra'), 30)).toBeNull();
  });
  it('o cartão, e o fim dele', () => {
    expect(ver({ tipo: 'confirmacao', pedido: { id: 'c', titulo: 'Apagar 3 arquivos', detalhe: 'segredo' } })).toEqual({ avisar: { tipo: 'cartao', id: 'c', titulo: 'Menoli precisa do seu sim', texto: 'Apagar 3 arquivos', calado: false } });
    expect(ver({ tipo: 'confirmacao', pedido: { id: 'd', titulo: 'Rodar', detalhe: '', agente: 'Revisor' } })).toMatchObject({ avisar: { titulo: 'Revisor precisa do seu sim' } });
    expect(ver({ tipo: 'confirmacao_fim', id: 'c' })).toEqual({ fechar: 'c' });
  });
  it('o lembrete, sem som por cima da voz; e o aviso pequeno fica só na janela', () => {
    const aviso = (mais: object) => ({ tipo: 'aviso', titulo: 'Lembrete', texto: 'Beber água', tom: 'info', falar: true, ...mais });
    expect(ver(aviso({}))).toMatchObject({ avisar: { tipo: 'lembrete', texto: 'Beber água', calado: false } });
    expect(ver(aviso({}), 0, { nome: 'Menoli', voz: { falar: 'pc' } })).toMatchObject({ avisar: { calado: true } });
    // Na reunião o lembrete chega calado: aí o som do sistema é o único.
    expect(ver(aviso({ falar: false, urgente: true }), 0, { nome: 'Menoli', voz: { falar: 'pc' } })).toMatchObject({ avisar: { calado: false } });
    expect(ver(aviso({ falar: false }))).toBeNull();
  });
  it('com alguém gravando, não mostra o que diz', () => {
    const l: AvisoDoSistema = { tipo: 'lembrete', id: 'a', titulo: 'Compromisso', texto: 'Dentista às 15h', calado: false };
    expect(JSON.stringify(semTexto(l))).not.toMatch(/Dentista|Compromisso/);
  });
  it('por voz', () => {
    const le = (t: string) => interpretarAjuste(t)?.args;
    for (const t of ['não me manda notificação', 'para de mandar notificações', 'desliga as notificações', 'não quero mais notificação', 'para de me notificar']) expect(le(t), t).toEqual({ opcao: 'notificacoes', valor: 'não' });
    for (const t of ['liga as notificações', 'pode me mandar notificação', 'volta a me mandar notificações', 'ativa as notificações do windows']) expect(le(t), t).toEqual({ opcao: 'notificacoes', valor: 'sim' });
    for (const t of ['notificação', 'o que é uma notificação', 'tira a notificação do discord', 'manda uma notificação pro João']) expect(le(t), t).toBeUndefined();
  });
});

describe('a notificação no aplicativo', () => {
  let j: { foco: boolean; vista: boolean; piscou: boolean[]; isFocused(): boolean; isVisible(): boolean; isMinimized(): boolean; flashFrame(s: boolean): void };
  let avisos: InstanceType<typeof AvisosDoSistema>;
  let barra: boolean;
  const mostrar = vi.fn();
  const manda = (tipo: AvisoDoSistema['tipo'], id: string) => avisos.receber({ avisar: { tipo, id, titulo: 'T', texto: 'x', calado: false } });
  beforeEach(() => {
    falso.notas.length = 0; mostrar.mockClear(); barra = false;
    j = { foco: false, vista: true, piscou: [], isFocused() { return this.foco; }, isVisible() { return this.vista; }, isMinimized: () => false, flashFrame(s) { this.piscou.push(s); } };
    avisos = new AvisosDoSistema({ grande: () => j as never, respostaAVista: () => barra, mostrar });
  });

  it('não aparece com a janela na frente, nem repete a resposta que a barra já mostra', () => {
    j.foco = true; manda('cartao', 'a'); j.foco = false; barra = true; manda('resposta', 'b');
    expect(falso.notas).toHaveLength(0);
    manda('lembrete', 'c'); expect(falso.notas).toHaveLength(1);
    j.foco = true; j.vista = false; manda('cartao', 'd'); expect(falso.notas).toHaveLength(2); expect(j.piscou).toEqual([]);
  });
  it('o cartão fica até ser respondido e pisca na barra de tarefas; o clique só abre a janela', () => {
    manda('cartao', 'a');
    expect(falso.notas[0]).toMatchObject({ aberta: true, o: { timeoutType: 'never' } }); expect(j.piscou).toEqual([true]);
    falso.notas[0]!.ouvintes.get('click')!(); expect(mostrar).toHaveBeenCalledTimes(1);
    manda('cartao', 'b'); avisos.receber({ fechar: 'b' }); expect(falso.notas[1]!.aberta).toBe(false);
  });
  it('uma resposta nova troca a anterior, e voltar para a janela limpa tudo', () => {
    manda('resposta', 'a'); manda('lembrete', 'l'); manda('resposta', 'b');
    expect(falso.notas.map((n) => n.aberta)).toEqual([false, true, true]);
    avisos.limpar(); expect(falso.notas.some((n) => n.aberta)).toBe(false);
  });
  it('o que não é um aviso não vira notificação', () => {
    for (const m of [null, 'x', {}, { avisar: { tipo: 'outro', id: 'a', titulo: 'T', texto: 'x' } }, { avisar: { tipo: 'cartao', id: 1 } }]) expect(lerAviso(m)).toBeNull();
  });
});
