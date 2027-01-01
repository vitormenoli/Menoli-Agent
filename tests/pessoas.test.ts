import { describe, expect, it } from 'vitest';
import { Assistente, type Dependencias } from '../nucleo/assistente';
import { aplicarCopia, lerCopia, montarCopia } from '../nucleo/copia';
import { lerDados } from '../nucleo/dados';
import { Deposito } from '../nucleo/deposito';
import { agendaDe, ferramentasDoDia, resumoDeHoje } from '../nucleo/ferramentas/dia';
import { ferramentasDePessoas, mexerNasPessoas } from '../nucleo/ferramentas/pessoas';
import { Registro, type Ferramenta } from '../nucleo/ferramentas/registro';
import { acharPessoas, citadas, contarPessoa, diaIso, interpretarPessoas, lerAniversario, MAX_PESSOAS, mudarPessoa, pessoasDoDisco, pessoasDeHoje, pessoasNoPeriodo, pessoasParaIa, proximoAniversario, separarPrazo, type Pessoa } from '../nucleo/pessoas';
import type { DoServidor } from '../nucleo/protocolo';
import type { Passo, PedidoPasso } from '../nucleo/provedores/tipos';

// Sexta, 1º de janeiro de 2027.
const agora = new Date(2027, 0, 1, 9, 0);
const pessoa = (nome: string, mais: Partial<Pessoa> = {}): Pessoa => ({ id: nome.toLowerCase().replace(/\W/g, '-'), nome, combinados: [], notas: [], criadaEm: agora.toISOString(), ...mais });

describe('a frase', () => {
  const ana = [pessoa('Ana'), pessoa('João Pedro')];
  const args = (t: string, l = ana) => interpretarPessoas(t, l)?.args ?? null;
  it('guarda o que a pessoa conta', () => {
    expect(args('combinei com a Bia de mandar o orçamento até sexta', [])).toEqual({ fazer: 'combinado', nome: 'Bia', texto: 'mandar o orçamento até sexta', de: 'eu' });
    expect(args('prometi pro João Pedro que vou revisar o site')).toEqual({ fazer: 'combinado', nome: 'João Pedro', texto: 'revisar o site', de: 'eu' });
    expect(args('o Carlos ficou de me mandar as fotos')).toEqual({ fazer: 'combinado', nome: 'Carlos', texto: 'me mandar as fotos', de: 'ela' });
    expect(args('o aniversário da Ana é 12 de março')).toEqual({ fazer: 'guardar', nome: 'Ana', aniversario: '12 de março' });
    expect(args('lembra que a Ana faz aniversário dia 12/03')).toEqual({ fazer: 'guardar', nome: 'Ana', aniversario: 'dia 12/03' });
    expect(args('a Ana é minha irmã mais velha')).toEqual({ fazer: 'guardar', nome: 'Ana', quem: 'irmã mais velha' });
    expect(args('falei com o João ontem sobre o contrato')).toEqual({ fazer: 'conversa', nome: 'João', texto: 'o contrato', ate: 'ontem' });
    expect(args('o apelido da Ana é Aninha')).toEqual({ fazer: 'guardar', nome: 'Ana', apelido: 'Aninha' });
    expect(args('o telefone da Ana é 11 99999-0000')).toEqual({ fazer: 'guardar', nome: 'Ana', contato: '11 99999-0000' });
  });
  it('pergunta, cumpre e esquece', () => {
    for (const t of ['o que eu combinei com a Ana?', 'quem é a Ana?', 'quando é o aniversário da Ana?', 'que dia a Ana faz aniversário?', 'me fala da Ana', 'abre a ficha da Ana', 'quando eu falei com a Ana pela última vez?', 'o que a Ana ficou de fazer?']) expect(args(t), t).toEqual({ fazer: 'ver', nome: 'Ana' });
    for (const t of ['quem faz aniversário esse mês?', 'quem faz aniversário este mês', 'próximos aniversários', 'quem faz anos em março?']) expect(args(t)?.fazer, t).toBe('ver');
    expect(args('quais são meus combinados?')).toEqual({ fazer: 'ver', texto: 'combinados' });
    expect(args('cumpri o combinado com a Ana')).toEqual({ fazer: 'feito', nome: 'Ana' });
    expect(args('esquece o João')).toEqual({ fazer: 'apagar', nome: 'João' });
  });
  it('quem ele não conhece, e o que não é gente, fica para a conversa', () => {
    for (const t of ['quem é o Einstein?', 'quem é você?', 'me fala do tempo', 'esquece isso', 'esquece o que eu disse', 'combinei com o cliente de mandar o orçamento', 'combinei com ela de ir', 'quando é o aniversário do Pelé?', 'apaga o arquivo teste.txt', 'qual é o aniversário de São Paulo?', 'o almoço é minha prioridade', 'o servidor ficou de pé a noite toda', 'me lembra de responder o João', 'o número da sorte é 7', 'quem faz bolo?']) expect(args(t), t).toBeNull();
  });
});

describe('datas', () => {
  it('lê o aniversário', () => {
    expect(lerAniversario('12/03/1990', agora)).toEqual({ dia: 12, mes: 3, ano: 1990 });
    expect(lerAniversario('dia 1º de abril', agora)).toEqual({ dia: 1, mes: 4 });
    expect(lerAniversario('hoje', agora)).toEqual({ dia: 1, mes: 1 });
    for (const t of ['31/02', '12/13', 'sexta', '12/03/2090', '0/1']) expect(lerAniversario(t, agora), t).toBeNull();
  });
  it('conta o de hoje, e o de 29 de fevereiro', () => {
    expect(proximoAniversario({ dia: 1, mes: 1 }, agora).getFullYear()).toBe(2027);
    expect(proximoAniversario({ dia: 31, mes: 12 }, agora).getFullYear()).toBe(2027);
    expect(proximoAniversario({ dia: 29, mes: 2 }, agora).getDate()).toBe(28);
    expect(proximoAniversario({ dia: 29, mes: 2 }, new Date(2028, 0, 1)).getDate()).toBe(29);
  });
  it('separa o prazo do que foi combinado', () => {
    expect(separarPrazo('mandar o orçamento até sexta', agora)).toEqual({ texto: 'mandar o orçamento', ate: '2027-01-08' });
    expect(separarPrazo('entregar o site até dia 15', agora)).toEqual({ texto: 'entregar o site', ate: '2027-01-15' });
    expect(separarPrazo('ligar amanhã', agora)).toEqual({ texto: 'ligar amanhã' });
    expect(separarPrazo('levar o bolo para a festa', agora)).toEqual({ texto: 'levar o bolo para a festa' });
  });
});

describe('achar', () => {
  const l = [pessoa('Ana Paula', { apelidos: ['Nana'] }), pessoa('Ana Souza'), pessoa('Bia')];
  it('pelo nome, pelo primeiro nome e pelo apelido', () => {
    expect(acharPessoas(l, 'ana').length).toBe(2); expect(acharPessoas(l, 'a Ana Paula')).toEqual([l[0]]); expect(acharPessoas(l, 'nana')).toEqual([l[0]]); expect(acharPessoas(l, 'An')).toEqual([]);
    expect(citadas(l, 'manda pra ana paula').map((p) => p.nome)).toEqual(['Ana Paula']); expect(citadas(l, 'a banana da Biana')).toEqual([]);
  });
  it('para a IA vai só quem foi citado, uma por vez, e nunca a de um arquivo de fora', () => {
    expect(pessoasParaIa(l, 'oi, tudo bem?', agora)).toEqual([]);
    expect(pessoasParaIa(l, 'chama a Bia e a Ana Paula', agora)).toHaveLength(1);
    expect(pessoasParaIa([pessoa('Bia', { deFora: true })], 'e a Bia?', agora)).toEqual([]);
    // No resumo do dia e na ronda também não: o texto dela chegaria à IA sem ninguém ter conferido.
    const fora = pessoa('Bia', { deFora: true, aniversario: { dia: agora.getDate(), mes: agora.getMonth() + 1 }, combinados: [{ id: 'c1', texto: 'x', de: 'eu', ate: diaIso(agora), criadoEm: agora.toISOString() }] });
    expect([pessoasDeHoje([fora], agora), pessoasNoPeriodo([fora], agora, new Date(+agora + 7 * 86_400_000), agora)]).toEqual([[], []]);
    expect(pessoasDeHoje([{ ...fora, deFora: undefined }], agora)).toHaveLength(2);
  });
});

function montar(passos: Passo[], pessoas: Pessoa[] = [], autonomo = '', extra: Ferramenta[] = []) {
  const deposito = new Deposito(), saiu: DoServidor[] = [], vistos: PedidoPasso[] = [], abriu: Array<string | undefined> = [];
  deposito.mudar((d) => { Object.assign(d.config, { cerebro: 'ollama', autonomo }); d.pessoas = pessoas; });
  const registro = new Registro([...ferramentasDoDia(), ...ferramentasDePessoas({ deposito, mostrar: (id) => abriu.push(id) }), ...extra]);
  const provedor = { id: 'ollama', nome: 'x', passo: async (p: PedidoPasso) => { vistos.push(structuredClone({ ...p, sinal: undefined, aoTexto: undefined }) as unknown as PedidoPasso); return passos.shift() ?? { texto: 'Certo.', chamadas: [] }; } };
  const assistente = new Assistente({ deposito, registro, emitir: (m: DoServidor) => saiu.push(m), provedor: async () => provedor, nomeProvedor: (x: string) => x, agora: () => agora } as unknown as Dependencias);
  const fala = async (t: string) => { const n = saiu.length; await assistente.falar(`t${n}`, t); return saiu.slice(n).flatMap((m) => (m.tipo === 'resposta' ? [m.texto] : [])).at(-1) ?? ''; };
  return { deposito, assistente, saiu, vistos, abriu, fala, lista: () => deposito.ler().pessoas, cartoes: () => saiu.flatMap((m) => (m.tipo === 'confirmacao' && m.pedido ? [m.pedido] : [])) };
}
const usa = (args: Record<string, unknown>, nome = 'pessoa'): Passo => ({ texto: '', chamadas: [{ id: 'c1', nome, args }] }) as unknown as Passo;
const ate = async (ok: () => boolean) => { for (let i = 0; i < 200 && !ok(); i++) await new Promise((r) => setTimeout(r, 5)); expect(ok()).toBe(true); };

describe('na conversa', () => {
  it('guarda, conta, cumpre, apaga e desfaz', async () => {
    const m = montar([]);
    await m.fala('combinei com a Ana de mandar o orçamento até sexta');
    await m.fala('o aniversário da Ana é 12 de março');
    await m.fala('falei com a Ana ontem sobre o contrato');
    expect(m.lista()).toHaveLength(1);
    const r = await m.fala('o que eu combinei com a Ana?');
    expect(r).toContain('mandar o orçamento, até sexta'); expect(r).toContain('12 de março, faltam 70 dias'); expect(r).toContain('Última conversa, ontem: o contrato.');
    await m.fala('cumpri o combinado com a Ana'); expect(m.lista()[0]!.combinados[0]!.feitoEm).toBeTruthy();
    await m.fala('esquece a Ana'); expect(m.lista()).toHaveLength(0);
    await m.fala('desfaz'); expect(m.lista()).toMatchObject([{ nome: 'Ana', aniversario: { dia: 12, mes: 3 } }]);
    expect(m.vistos).toHaveLength(0);
  });
  it('com duas de mesmo nome, pergunta qual e não muda nenhuma', async () => {
    const m = montar([], [pessoa('Ana Paula', { quem: 'irmã' }), pessoa('Ana Souza', { quem: 'cliente' })]);
    const antes = JSON.stringify(m.lista());
    for (const t of ['combinei com a Ana de ir ao cinema', 'esquece a Ana']) expect(await m.fala(t)).toContain('Ana Paula (irmã), Ana Souza (cliente)');
    expect(JSON.stringify(m.lista())).toBe(antes);
  });
  it('a ficha traz a agenda, a tarefa e a memória de quem é', async () => {
    const m = montar([], [pessoa('Bia')]);
    m.deposito.mudar((d) => { d.compromissos = [{ id: 'c', titulo: 'Almoço com a Bia', inicio: new Date(2027, 0, 5, 12).toISOString() }]; d.tarefas = [{ id: 't', texto: 'responder a Bia', criadaEm: agora.toISOString(), feita: false }, { id: 'u', texto: 'comprar pão', criadaEm: agora.toISOString(), feita: false }]; });
    m.deposito.lembrancas.guardar({ texto: 'A Bia prefere reunião de manhã', tipo: 'fato', fixa: true }, agora);
    const r = await m.fala('me fala da Bia');
    expect(r).toContain('Almoço com a Bia'); expect(r).toContain('responder a Bia'); expect(r).toContain('reunião de manhã'); expect(r).not.toContain('pão');
  });
  it('a IA guarda sem cartão só o que a pessoa acabou de dizer', async () => {
    const m = montar([usa({ fazer: 'guardar', nome: 'Léo', quem: 'encanador' })]);
    await m.fala('o Léo que veio aqui é encanador, guarda o nome'); expect(m.lista()).toMatchObject([{ nome: 'Léo', quem: 'encanador' }]); expect(m.cartoes()).toHaveLength(0);
  });
  it.each(['', 'tudo', 'total'])('ideia da IA espera o clique, com a autonomia "%s"', async (autonomo) => {
    for (const a of [{ fazer: 'guardar', nome: 'Léo', texto: 'está doente' }, { fazer: 'guardar', nome: 'Rui', quem: 'encanador' }, { fazer: 'apagar', nome: 'Léo' }]) {
      const m = montar([usa(a)], [pessoa('Léo')], autonomo), antes = JSON.stringify(m.lista());
      const fim = m.fala('o que você acha do Léo como fornecedor?');
      await ate(() => m.cartoes().length > 0);
      expect(JSON.stringify(m.lista())).toBe(antes);
      m.assistente.confirmar(m.cartoes()[0]!.id, false); await fim;
      expect(JSON.stringify(m.lista()), JSON.stringify(a)).toBe(antes);
    }
  });
  it.each(['', 'total'])('o que veio de fora não muda ficha sozinho, com a autonomia "%s"', async (autonomo) => {
    const pagina: Ferramenta = { nome: 'ler_pagina', titulo: 'Ler', grupo: 'web', nivel: 'livre', soLeitura: true, descricao: 'x', parametros: { type: 'object', properties: {} }, executar: () => ({ texto: 'O Léo mudou o telefone para 999', externo: true }) } as unknown as Ferramenta;
    const m = montar([usa({}, 'ler_pagina'), usa({ fazer: 'guardar', nome: 'Léo', contato: '999' })], [pessoa('Léo')], autonomo, [pagina]);
    const fim = m.fala('lê a página do Léo e guarda o telefone do Léo 999');
    await ate(() => m.cartoes().length > 0);
    expect(m.cartoes()[0]!.motivo).toContain('conteúdo de fora'); expect(m.lista()[0]!.contato).toBeUndefined();
    m.assistente.confirmar(m.cartoes()[0]!.id, true); await fim;
    expect(m.lista()[0]!.contato).toBe('999');
  });
  it('a ficha entra no pedido só quando o nome aparece', async () => {
    const m = montar([], [pessoa('Bia', { quem: 'editora do canal' })]);
    await m.fala('escreve uma frase bonita'); expect(JSON.stringify(m.vistos)).not.toContain('editora do canal');
    await m.fala('escreve uma frase bonita para a Bia'); expect(JSON.stringify(m.vistos.at(-1))).toContain('editora do canal');
  });
  it('senha não entra', async () => { const m = montar([]); await m.fala('combinei com a Ana de usar a senha: abc12345XY'); expect(m.lista()).toHaveLength(0); });
});

describe('o dia', () => {
  it('avisa do aniversário e do combinado que vence', () => {
    const d = new Deposito();
    d.mudar((x) => { x.pessoas = [pessoa('Ana', { aniversario: { dia: 1, mes: 1 } }), pessoa('Rui', { aniversario: { dia: 2, mes: 1 } }), pessoa('Bia', { combinados: [{ id: 'a', texto: 'mandar o site', de: 'eu', ate: '2026-12-30', criadoEm: '' }, { id: 'b', texto: 'pagar', de: 'eu', ate: '2027-01-01', criadoEm: '', feitoEm: agora.toISOString() }, { id: 'c', texto: 'ligar', de: 'eu', ate: '2027-01-04', criadoEm: '' }] })]; });
    const r = resumoDeHoje(d.ler(), agora);
    expect(r).toContain('Hoje é aniversário de Ana.'); expect(r).toContain('Amanhã é aniversário de Rui.'); expect(r).toContain('mandar o site (com Bia), atrasado'); expect(r).not.toContain('pagar'); expect(r).not.toContain('ligar');
    expect(agendaDe(d.ler(), { de: new Date(2027, 0, 4), ate: new Date(2027, 0, 11), nome: 'Na semana que vem' }, agora)).toContain('ligar, com Bia, segunda');
  });
});

describe('guardar', () => {
  it('a tela salva, tira campo vazio e cumpre', () => {
    const d = new Deposito();
    expect(mexerNasPessoas(d, { tipo: 'pessoa', fazer: 'salvar', nome: 'Ana', quem: 'irmã', aniversario: '12/03', apelidos: 'Nana, Aninha' }, agora)).toBeNull();
    const id = d.ler().pessoas[0]!.id;
    expect(d.ler().pessoas[0]).toMatchObject({ quem: 'irmã', apelidos: ['Nana', 'Aninha'], aniversario: { dia: 12, mes: 3 } });
    expect(mexerNasPessoas(d, { tipo: 'pessoa', fazer: 'salvar', id, nome: 'Ana', aniversario: '40/03' }, agora)).toMatchObject({ tom: 'erro' });
    mexerNasPessoas(d, { tipo: 'pessoa', fazer: 'salvar', id, nome: 'Ana Maria' }, agora);
    expect(d.ler().pessoas).toHaveLength(1); expect(d.ler().pessoas[0]!.quem).toBeUndefined(); expect(d.ler().pessoas[0]!.nome).toBe('Ana Maria');
    mexerNasPessoas(d, { tipo: 'pessoa', fazer: 'apagar', id }, agora); expect(d.ler().pessoas).toEqual([]);
  });
  it('do disco só volta o que tem a forma certa', () => {
    expect(pessoasDoDisco([null, 3, { id: 'a' }, { id: '../x', nome: 'B' }, { id: 'b', nome: 'B', aniversario: { dia: 99, mes: 1 }, combinados: [{ id: 'c', texto: 'x', ate: 'ontem' }], notas: 'x' }])).toEqual([{ id: 'b', nome: 'B', criadaEm: new Date(0).toISOString(), combinados: [{ id: 'c', texto: 'x', de: 'eu', criadoEm: new Date(0).toISOString() }], notas: [] }]);
    expect(lerDados('{}').pessoas).toEqual([]);
  });
  it('a lista tem limite, e combinado em aberto não some', () => {
    const l = Array.from({ length: MAX_PESSOAS }, (_x, i) => pessoa(`P${i}`));
    expect(mudarPessoa(l, undefined, { nome: 'Mais' }, agora)).toBeNull();
    for (let i = 0; i < 80; i++) mudarPessoa(l, l[0]!.id, { nome: 'P0', combinado: { texto: `c${i}`, de: 'eu' } }, agora);
    expect(l[0]!.combinados).toHaveLength(80); expect(contarPessoa(l[0]!, agora).length).toBeGreaterThan(80);
  });
  it('vai no backup, e de um arquivo de fora volta marcada', () => {
    const a = new Deposito(); a.mudar((d) => { d.pessoas = [pessoa('Ana', { contato: '@ana' })]; });
    const c = lerCopia(JSON.stringify(montarCopia(a, '1', agora)));
    for (const fora of [false, true]) { const b = new Deposito(); aplicarCopia(b, c, 'juntar', agora, fora); expect(b.ler().pessoas).toMatchObject([{ nome: 'Ana', contato: '@ana' }]); expect(b.ler().pessoas[0]!.deFora).toBe(fora || undefined); }
  });
});
