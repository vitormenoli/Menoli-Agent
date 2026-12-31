import { beforeEach, describe, expect, it } from 'vitest';
import { Assistente } from '../nucleo/assistente';
import { juntarConfig } from '../nucleo/config';
import { Deposito } from '../nucleo/deposito';
import { depoisDeConferir, disseQueFez, NADA_FEITO, NAO_FIZ } from '../nucleo/disseQueFez';
import { esquema } from '../nucleo/esquema';
import { ErroFerramenta, Registro } from '../nucleo/ferramentas/registro';
import { interpretar } from '../nucleo/intencoes';
import type { DoServidor } from '../nucleo/protocolo';
import type { Passo, PedidoPasso } from '../nucleo/provedores/tipos';

const PEDIDO = 'cansei dessa cor, queria você num tom de verde';

describe('a resposta diz que fez?', () => {
  // As três primeiras são de um qwen3.5:4b de verdade, que não tinha mudado nada.
  it.each(['Pronto, estou em tom de verde agora.', 'Pronto, agora estou verde.', 'Fiquei verde, como você pediu.', 'Mudei minha cor para verde!', 'Feito.', 'Anotei! Boa academia.', 'Já abri o Chrome para você.', 'Prontinho, tudo certo.'])('sim: %s', (t) => { expect(disseQueFez(t, PEDIDO)).toBe(true); });
  it.each([
    'Não mudei nada ainda. Qual verde você prefere?', 'Ainda não abri o Chrome.', 'Pronto para ajudar!', 'Pronto! Aqui está a receita de bolo.', 'Pronto: "A vida é curta"', 'Eu posso mudar para verde. Quer?', 'Verde combina com você.', 'Estou bem, e você?', 'O remédio diminui a febre e isso inclui o descanso.',
    `Ele parou na chuva. "Abri a porta", disse a velha. ${'E a noite seguiu, longa e fria. '.repeat(12)}`,
  ])('não: %s', (t) => { expect(disseQueFez(t, 'me conta algo')).toBe(false); });
  it.each(['você mudou a cor?', 'o que você fez?', 'já salvou o arquivo?', 'que cor você está?', 'quando você abriu o Chrome?'])('contar o que já aconteceu não é dizer que fez agora: %s', (p) => { expect(disseQueFez('Sim, mudei a cor para verde.', p)).toBe(false); });
  it('o que falta dizer depois', () => {
    expect(depoisDeConferir('Mudei para verde.', PEDIDO, true, false)).toBe('');
    expect(depoisDeConferir('São 3 tarefas para hoje.', PEDIDO, true, false)).toBe('São 3 tarefas para hoje.');
    expect(depoisDeConferir('', PEDIDO, true, true)).toBe(NAO_FIZ);
    expect(depoisDeConferir('OK.', PEDIDO, false, false)).toBe('');
    expect(depoisDeConferir('Pronto, agora estou verde.', PEDIDO, false, false)).toBe(NAO_FIZ);
    expect(depoisDeConferir('Não tenho como fazer isso.', PEDIDO, false, false)).toBe('Não tenho como fazer isso.');
  });
});

describe('na conversa', () => {
  let pedidos: PedidoPasso[], passos: Passo[], saiu: DoServidor[], cor: string, assistente: Assistente;
  const dizer = (texto: string): Passo => ({ texto, chamadas: [] });
  const usar = (nome: string): Passo => ({ texto: '', chamadas: [{ id: 'c', nome, args: {} }] });
  const falar = async (t = PEDIDO) => { await assistente.falar('1', t); return saiu.flatMap((m) => (m.tipo === 'resposta' ? [m.texto] : [])).at(-1); };
  const falado = () => saiu.flatMap((m) => (m.tipo === 'trecho' ? [m.texto] : [])).join('');
  beforeEach(() => {
    [pedidos, passos, saiu, cor] = [[], [], [], 'violeta'];
    const deposito = new Deposito();
    deposito.mudar((d) => { d.config = juntarConfig(d.config, { cerebro: 'ollama' }); });
    const cerebro = (id: string) => ({ id, listarModelos: async () => [], passo: async (p: PedidoPasso) => {
      pedidos.push({ ...p, mensagens: structuredClone(p.mensagens) });
      const passo = passos.shift() ?? dizer('Fim.');
      if (passo.texto) p.aoTexto?.(passo.texto);
      return passo;
    } });
    assistente = new Assistente({
      deposito, nomeProvedor: (id) => id, prazoConfirmacaoMs: 20, emitir: (m) => saiu.push(m), agora: () => new Date(2026, 11, 30, 21, 5),
      registro: new Registro([
        { nome: 'pintar', titulo: 'Pintar', grupo: 'pc', nivel: 'livre', descricao: 'Muda a cor', parametros: esquema(), executar: () => { cor = 'verde'; return { texto: 'Cor: verde.' }; } },
        { nome: 'quebrar', titulo: 'Quebrar', grupo: 'pc', nivel: 'livre', descricao: 'Falha', parametros: esquema(), executar: () => { throw new ErroFerramenta('Não deu.'); } },
      ]),
      provedor: async (id) => cerebro(id), semCensura: () => cerebro('sem-censura'),
    });
  });

  it('disse que mudou sem mudar: ele muda de verdade e não repete a fala', async () => {
    passos = [dizer('Pronto, agora estou verde.'), usar('pintar'), dizer('Mudei para verde.')];
    expect(await falar()).toBe('Pronto, agora estou verde.');
    expect(cor).toBe('verde');
    expect(falado()).toBe('Pronto, agora estou verde.');
    expect(pedidos[1]!.mensagens.at(-1)).toMatchObject({ papel: 'usuario', texto: NADA_FEITO });
  });
  it('se insiste sem fazer, ele corrige na frente da pessoa', async () => {
    passos = [dizer('Pronto, agora estou verde.'), dizer('Fiquei verde, como você pediu.')];
    expect(await falar()).toBe(`Pronto, agora estou verde.\n\n${NAO_FIZ}`);
    expect(falado()).toBe(`Pronto, agora estou verde.\n\n${NAO_FIZ}`);
    expect(pedidos).toHaveLength(2);
  });
  it('se a ferramenta falha, conta o que houve', async () => {
    passos = [dizer('Pronto, agora estou verde.'), usar('quebrar'), dizer('Não consegui mudar a cor.')];
    expect(await falar()).toBe('Pronto, agora estou verde.\n\nNão consegui mudar a cor.');
  });
  it('alarme falso não aparece, e o aviso do app não fica na conversa', async () => {
    passos = [dizer('Anotei mentalmente, que dia bonito!'), dizer('OK')];
    expect(await falar('que dia lindo hoje')).toBe('Anotei mentalmente, que dia bonito!');
    await falar('me conta uma curiosidade sobre o mar');
    expect(JSON.stringify(pedidos.at(-1)!.mensagens)).not.toContain('Aviso do app');
  });
  it('quem usou a ferramenta não passa por isso', async () => {
    passos = [usar('pintar'), dizer('Mudei para verde.')];
    expect(await falar()).toBe('Mudei para verde.');
    expect(pedidos).toHaveLength(2);
  });
});

describe('as horas', () => {
  const agora = new Date(2026, 11, 30, 21, 5);
  it.each(['que horas são?', 'e agora, que horas são aí?', 'sabe que horas são agora', 'me diz as horas', 'pode me dizer a hora certa por favor', 'que dia é hoje?', 'que dia da semana é hoje', 'me fala que horas são'])('sem IA: %s', (t) => { expect(interpretar(t, agora)?.acao).toBe('que_horas'); });
  it.each(['que horas são em Tóquio?', 'que horas é a reunião?', 'que horas são boas para postar', 'que horas começa o jogo'])('não é a hora daqui: %s', (t) => { expect(interpretar(t, agora)?.acao).not.toBe('que_horas'); });
});
