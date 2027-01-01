import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Assistente } from '../nucleo/assistente';
import { juntarConfig } from '../nucleo/config';
import { Deposito } from '../nucleo/deposito';
import { esquema } from '../nucleo/esquema';
import { Registro, type Ferramenta } from '../nucleo/ferramentas/registro';
import type { DoServidor } from '../nucleo/protocolo';
import type { Passo, PedidoPasso } from '../nucleo/provedores/tipos';
import { contarRecados, lerRecado, MAX_RECADOS, refaz } from '../nucleo/recados';

describe('o que é sobre o trabalho de agora', () => {
  it('correções e acréscimos', () => {
    for (const t of ['aliás, faz em azul', 'Na verdade são 3 pessoas', 'ah, e também põe a data', 'também quero em inglês', 'mas sem o logo', 'não esquece de citar a fonte', 'Não se esqueça do rodapé', 'lembrando que é para criança',
      'em vez de PDF, faz em Word', 'ao invés do azul, verde', 'melhor em duas colunas', 'só não mexe no cabeçalho', 'só um detalhe: o prazo é sexta', 'faltou dizer que é para amanhã', 'e com a letra maior', 'aproveita e confere os links', 'ops, corrigindo: é dia 12', 'espera aí, na verdade é em reais'])
      expect(lerRecado(t), t).toBe(t);
  });
  it('tira o jeito de pedir', () => {
    expect(lerRecado('+ faz em azul')).toBe('faz em azul');
    expect(lerRecado('  +sem foto')).toBe('sem foto');
    expect(lerRecado('junta isso: o prazo é sexta')).toBe('o prazo é sexta');
    expect(lerRecado('acrescenta ao pedido também: em inglês')).toBe('em inglês');
  });
  it('outro pedido espera a vez', () => {
    for (const t of ['abre o YouTube', 'que horas são?', 'mas que horas são?', 'mas por que deu erro', 'e a previsão do tempo', 'e agora?', 'acrescenta leite na lista', 'junta os dois PDFs', 'adiciona um lembrete', 'troca a música', 'melhorou muito', 'só isso', 'sobe o volume', 'lembra de comprar pão amanhã', 'lembra que amanhã tem reunião', '/rapida aliás', '', '+', '+ ', 'faz em azul', 'também funciona no celular?', 'detalhes do pedido de ontem', 'soma 2 + 2'])
      expect(lerRecado(t), t).toBeNull();
  });
});

describe('acrescentar no meio do trabalho', () => {
  let deposito: Deposito, saidas: DoServidor[], pedidos: PedidoPasso[], assistente: Assistente;
  let roda: (p: PedidoPasso, n: number) => Promise<Passo> | Passo;
  let soltar: Array<(p: Passo) => void>;
  const diz = (texto: string): Passo => ({ texto, chamadas: [] });
  const le: Passo = { texto: '', chamadas: [{ id: 'c', nome: 'ler_arquivo', args: {} }] };
  const espera = (): Promise<Passo> => new Promise((ok) => { soltar.push(ok); });
  const esperar = (n: number) => vi.waitFor(() => expect(pedidos).toHaveLength(n));
  const enviado = (i = -1) => JSON.stringify(pedidos.at(i)!.mensagens);
  const respostas = () => saidas.filter((s) => s.tipo === 'resposta') as Array<Extract<DoServidor, { tipo: 'resposta' }>>;
  const criar = (mais: object = {}) => {
    const ler: Ferramenta = { nome: 'ler_arquivo', titulo: 'Ler arquivo', descricao: '', grupo: 'arquivos', nivel: 'livre', soLeitura: true, parametros: esquema(), executar: () => ({ texto: 'linha do arquivo' }) };
    const ia = { passo: async (p: PedidoPasso) => { pedidos.push({ ...p, mensagens: [...p.mensagens] }); const r = await roda(p, pedidos.length); if (r.texto) p.aoTexto(r.texto); return r; } };
    return new Assistente({ deposito, registro: new Registro([ler]), emitir: (m: DoServidor) => saidas.push(m), nomeProvedor: (id: string) => id, provedor: () => ia, semCensura: () => ia, ...mais } as never);
  };
  beforeEach(() => {
    deposito = new Deposito();
    deposito.mudar((d) => { d.config = juntarConfig(d.config, { cerebro: 'gemini' }); });
    saidas = []; pedidos = []; soltar = [];
    assistente = criar();
  });

  it('chega à IA no próximo passo, sem recomeçar, e fica na conversa', async () => {
    roda = (_, n) => (n === 1 ? espera() : diz('Fiz o resumo em azul.'));
    const vai = assistente.falar('a', 'resume o arquivo de notas para mim');
    await esperar(1);
    expect(assistente.juntar(' faz em azul ')).toBe(true);
    expect(saidas).toContainEqual({ tipo: 'juntou', id: 'a', texto: 'faz em azul' });
    expect(pedidos[0]!.sinal.aborted).toBe(false);
    soltar[0]!(le);
    await vai;
    expect(pedidos).toHaveLength(2);
    expect(pedidos[1]!.mensagens.at(-1)).toEqual({ papel: 'usuario', texto: contarRecados(['faz em azul']) });
    expect(enviado()).toContain('linha do arquivo');
    expect(respostas()).toHaveLength(1);
    expect(respostas()[0]).toMatchObject({ id: 'a', texto: 'Fiz o resumo em azul.' });
    roda = () => diz('Oi.');
    await assistente.falar('b', 'me conta uma curiosidade sobre o mar');
    expect(enviado()).toContain('resume o arquivo de notas para mim\\n\\nfaz em azul');
  });

  it('se ela já ia responder, a resposta fica e ela continua', async () => {
    roda = (_, n) => (n === 1 ? espera() : diz('E em inglês: notes.'));
    const vai = assistente.falar('a', 'como se diz notas em espanhol');
    await esperar(1);
    assistente.juntar('e em inglês');
    soltar[0]!(diz('Notas.'));
    await vai;
    expect(respostas()).toHaveLength(1);
    expect(respostas()[0]!.texto).toBe('Notas.\n\nE em inglês: notes.');
    expect(pedidos[1]!.mensagens.slice(-2)).toEqual([{ papel: 'assistente', texto: 'Notas.', chamadas: [] }, { papel: 'usuario', texto: contarRecados(['e em inglês']) }]);
  });

  it('"na verdade, em inglês" no fim da resposta: fica só a nova, e ela precisa vir inteira', async () => {
    expect([refaz('Na verdade faz em inglês'), refaz('e coloca o telefone'), refaz('também quero a data')]).toEqual([true, false, false]);
    const ingles = 'Dear Marina, thank you for the meeting. See you on Friday.';
    for (const novas of [[ingles], ['Troquei.', ingles], ['Ok.', 'Hi, Marina.']]) {
      saidas = []; pedidos = []; soltar = [];
      assistente = criar();
      roda = (_, n) => (n === 1 ? espera() : diz(novas[n - 2]!));
      const vai = assistente.falar('a', 'escreve um e-mail para a Marina');
      await esperar(1);
      assistente.juntar('na verdade faz em inglês');
      soltar[0]!(diz('Querida Marina, obrigado pela reunião. Até sexta.'));
      await vai;
      expect([respostas().at(-1)!.texto, pedidos.length]).toEqual([novas.at(-1), novas.length + 1]);
    }
  });
  it('falar "aliás" junta; outro pedido troca', async () => {
    roda = (_, n) => (n === 1 ? espera() : diz('Pronto.'));
    const vai = assistente.falar('a', 'resume o arquivo de notas para mim');
    await esperar(1);
    await assistente.falar('b', 'Aliás, faz em azul.');
    expect(saidas).toContainEqual({ tipo: 'calado', id: 'b' });
    expect(saidas).toContainEqual(expect.objectContaining({ tipo: 'aviso', titulo: 'Juntei ao pedido', falar: true }));
    expect(pedidos[0]!.sinal.aborted).toBe(false);
    soltar[0]!(le);
    await vai;
    expect(enviado()).toContain('Aliás, faz em azul.');
  });

  it('com nada acontecendo, é um pedido como outro', async () => {
    roda = () => diz('Certo.');
    expect(assistente.juntar('faz em azul')).toBe(false);
    await assistente.falar('a', 'aliás, me conta uma curiosidade');
    expect(respostas()[0]).toMatchObject({ id: 'a', texto: 'Certo.' });
    expect(assistente.juntar('mais uma')).toBe(false);
  });

  it('depois de parar não entra, e tem limite', async () => {
    roda = (p) => new Promise((_, nao) => { p.sinal.addEventListener('abort', () => nao(new Error('parou'))); });
    const vai = assistente.falar('a', 'resume o arquivo de notas para mim');
    await esperar(1);
    for (let i = 0; i < MAX_RECADOS; i++) expect(assistente.juntar(`item ${i}`)).toBe(true);
    expect(assistente.juntar('mais um')).toBe(false);
    assistente.cancelar();
    expect(assistente.juntar('depois')).toBe(false);
    await vai;
  });

  it('chegou no fim dos passos: ela ainda lê', async () => {
    let n = 0;
    // A mesma leitura, igual, até o aplicativo desistir.
    roda = (p) => { n++; if (JSON.stringify(p.mensagens).includes('passa na frente')) return diz('Li o recado.'); return n === 4 ? espera() : le; };
    const vai = assistente.falar('a', 'resume o arquivo de notas para mim');
    await esperar(4);
    assistente.juntar('deixa para lá, só diz oi');
    soltar[0]!(le);
    await vai;
    expect(respostas().at(-1)!.texto).toBe('Li o recado.');
  });

  it('um agente não recebe', async () => {
    roda = (_, n) => (n === 1 ? espera() : diz('Pronto.'));
    assistente = criar({ agente: { nome: () => 'Beto', instrucao: () => '', passos: () => 5, memoria: () => false } });
    const vai = assistente.falar('a', 'resume o arquivo de notas para mim');
    await esperar(1);
    expect(assistente.juntar('faz em azul')).toBe(false);
    soltar[0]!(diz('Pronto.'));
    await vai;
  });
});
