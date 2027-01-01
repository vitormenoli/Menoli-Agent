import { beforeEach, describe, expect, it } from 'vitest';
import { interpretarAjuste } from '../nucleo/ajustes';
import { Assistente } from '../nucleo/assistente';
import { juntarConfig } from '../nucleo/config';
import { cuidadoCom, ehCaptcha, vaiDireto } from '../nucleo/cuidado';
import { Deposito } from '../nucleo/deposito';
import { ferramentasDeAjuste, type Painel } from '../nucleo/ferramentas/ajustes';
import { ferramentasDaMaozinha } from '../nucleo/ferramentas/maozinha';
import { ferramentasDoPc, foiDito, soOSite } from '../nucleo/ferramentas/pc';
import { ErroFerramenta, Registro } from '../nucleo/ferramentas/registro';
import { interpretar, interpretarVarios } from '../nucleo/intencoes';
import { ErroDaMao, type Alvo, type JanelaVista, type Mexedor, type NoPonto, type Recusa } from '../nucleo/maozinha';
import type { DoServidor } from '../nucleo/protocolo';
import type { Passo, PedidoPasso } from '../nucleo/provedores/tipos';
import { acharAlvo, interpretarDireto, type Mostrador } from '../nucleo/usarTela';
import { MaozinhaDoPc, tempoDeIr } from '../servidor/maozinha';

const janela = (id: string, titulo: string, m: Partial<JanelaVista> = {}): JanelaVista => ({ id, pid: Number(id), programa: 'chrome', titulo, protegida: false, eu: false, area: { x: 0, y: 0, l: 1000, a: 800 }, ...m });
const alvo = (nome: string, x: number, m: Partial<Alvo> = {}): Alvo => ({ tipo: 'botao', nome, area: { x, y: 100, l: 80, a: 30 }, ...m });

/** Uma tela de mentira: guarda o que foi feito e recusa como a mão de verdade. */
class Tela implements Mexedor {
  feito: string[] = [];
  janelas = [janela('1', 'Loja')];
  alvos: Alvo[] = [];
  focado: Alvo | null = null;
  padrao = '';
  recusas: Recusa[] = [];
  aoClicar: (nome: string) => void = () => undefined;
  private recusar(): void { const r = this.recusas.shift(); if (r) throw new ErroDaMao(r); }
  private em(p: { x: number; y: number }): Alvo | null { return this.alvos.find((a) => p.x >= a.area.x && p.x < a.area.x + a.area.l && p.y >= a.area.y && p.y < a.area.y + a.area.a) ?? null; }
  preparar(): void { /* nada */ }
  async olhar() { return { imagem: { tipo: 'image/jpeg' as const, dados: `FOTO${this.feito.length}` }, monitor: 1, monitores: 2, area: { x: 0, y: 0, l: 1000, a: 800 }, janelas: this.janelas, alvos: this.alvos }; }
  async ponto(p: { x: number; y: number }): Promise<NoPonto> { return { janela: this.janelas[0] ?? null, alvo: this.em(p) }; }
  async foco(): Promise<NoPonto> { return { janela: this.janelas[0] ?? null, alvo: this.focado, ...(this.padrao ? { padrao: this.padrao } : {}) }; }
  async trazer(id: string) { this.feito.push(`trazer ${id}`); this.janelas = [...this.janelas.filter((j) => j.id === id), ...this.janelas.filter((j) => j.id !== id)]; }
  async clicar(p: { x: number; y: number }, jeito: string) { this.recusar(); const a = this.em(p); if (a?.tipo === 'campo') this.focado = a; this.feito.push(`${jeito} ${a?.nome ?? `${p.x},${p.y}`}`); this.aoClicar(a?.nome ?? ''); }
  async arrastar(de: { x: number; y: number }, ate: { x: number; y: number }) { this.recusar(); this.feito.push(`arrastar ${de.x},${de.y} ${ate.x},${ate.y}`); }
  async rolar(_p: object, passos: number) { this.feito.push(`rolar ${passos}`); }
  async escrever(t: string) { this.recusar(); this.feito.push(`escrever ${t}`); }
  async tecla(t: string) { this.recusar(); this.feito.push(`tecla ${t}`); }
  async soltar() { /* nada */ }
  encerrar(): void { /* nada */ }
}

let deposito: Deposito; let tela: Tela; let passos: Array<Passo | ((p: PedidoPasso) => Passo)>; let pedidos: PedidoPasso[]; let saidas: DoServidor[]; let respostas: boolean[]; let desenho: string[]; let nao: string | null; let abertos: string[]; let hora: number; let a: Assistente;
const cfg = (m: object) => deposito.mudar((d) => { d.config = juntarConfig(d.config, m); });
const config = () => deposito.ler().config;
let nc = 0;
const usa = (...c: Array<[string, object?]>): Passo => ({ texto: '', chamadas: c.map(([nome, args]) => ({ id: `c${++nc}`, nome, args: args ?? {} })) });
const dizer = (texto: string): Passo => ({ texto, chamadas: [] });
const pronto = (resumo = 'Feito.', conseguiu = true): Passo => usa(['pronto', { conseguiu, resumo }]);
const perguntas = () => saidas.flatMap((s) => (s.tipo === 'confirmacao' ? [s.pedido] : []));
const fala = () => saidas.flatMap((s) => (s.tipo === 'resposta' ? [s.texto] : [])).at(-1);
/** O que a mão de dentro recebeu na última ida: a tela em texto e os resultados. */
const vista = (n = -1) => pedidos.at(n)!.mensagens.map((m) => (m.papel === 'ferramentas' ? m.resultados.map((r) => r.texto).join('|') : m.texto)).join('\n');
const mostrador: Mostrador = {
  comecar: async () => { desenho.push('comecar'); }, ir: async (_p, t) => { desenho.push(`ir ${t}`); }, jeito: (j) => { desenho.push(j); }, levar: () => { desenho.push('levar'); },
  esc: async (l) => { desenho.push(`esc ${l}`); }, fim: () => { desenho.push('fim'); },
};
const pc = { abrirPrograma: async (n: string) => { abertos.push(n); return n; }, abrirEndereco: async (u: string) => { abertos.push(u); } } as unknown as Parameters<typeof ferramentasDoPc>[0];

beforeEach(() => {
  deposito = new Deposito(); cfg({ cerebro: 'openai', usarTela: true });
  tela = new Tela(); passos = []; pedidos = []; saidas = []; respostas = []; desenho = []; nao = null; abertos = []; hora = 0;
  const painel = { ler: config, mudar: async (m: object) => cfg(m), apertar: async () => 0, temMaozinha: () => true } as unknown as Painel;
  a = new Assistente({
    deposito, nomeProvedor: (i) => i, prazoConfirmacaoMs: 60, agora: () => new Date(1_800_000_000_000 + hora),
    registro: new Registro([...ferramentasDeAjuste(painel), ...ferramentasDaMaozinha({ semPoder: () => '', mexedor: () => tela, mostrar: () => mostrador, naoPode: () => nao, lembrar: () => cfg({ usarTela: true }), dormir: async () => undefined }), ...ferramentasDoPc(pc)]),
    emitir: (m) => { saidas.push(m); if (m.tipo === 'confirmacao') setTimeout(() => a.confirmar(m.pedido.id, respostas.shift() ?? false)); },
    provedor: async (id) => ({ id, listarModelos: async () => [], passo: async (p) => { pedidos.push(structuredClone({ ...p, sinal: undefined, aoTexto: undefined }) as never); const x = passos.shift()!; if (x instanceof Error) throw x; return typeof x === 'function' ? x(p) : x; } }),
  });
});
/** A IA da conversa chama a ferramenta, a mão trabalha com `dentro`, e a conversa fecha. */
const pedir = async (texto: string, ...dentro: typeof passos) => { passos = [usa(['usar_tela', { objetivo: texto }]), ...dentro, dizer('fim')]; await a.falar('1', `me ajuda aqui, ${texto}`); };

describe('as regras da pessoa no mouse e no teclado', () => {
  const regra = (tipo: 'nunca' | 'pergunte', alvo: object) => deposito.mudar((d) => { d.regras = [{ id: 'r', frase: 'minha regra', tipo, alvo, ligada: true, vezes: 0, criadaEm: '2027-01-01T00:00:00.000Z' }]; });
  it('nunca mandar: o botão Enviar não é clicado, nem com tudo liberado', async () => {
    cfg({ autonomo: 'total' }); regra('nunca', { assunto: 'mandar' }); tela.alvos = [alvo('Enviar', 10)];
    await pedir('clica em Enviar na tela', usa(['clicar', { alvo: 1, o_que: 'enviar' }]), pronto());
    expect(tela.feito).not.toContain('um Enviar'); expect(perguntas()).toEqual([]);
  });
  it('perguntar antes: o cartão aparece mesmo com tudo liberado', async () => {
    cfg({ autonomo: 'total' }); regra('pergunte', { assunto: 'mandar' }); tela.alvos = [alvo('Enviar', 10)]; respostas = [true];
    await pedir('clica em Enviar na tela', usa(['clicar', { alvo: 1, o_que: 'enviar' }]), pronto());
    expect(perguntas()).toMatchObject([{ motivo: expect.stringContaining('minha regra') }]); expect(tela.feito).toContain('um Enviar');
  });
  it('nunca usar a tela: a mão nem começa', async () => {
    cfg({ autonomo: 'total' }); regra('nunca', { assunto: 'tela' });
    await pedir('clica em Enviar na tela', pronto());
    expect(tela.feito).toEqual([]); expect(desenho).toEqual([]);
  });
});

describe('a mão trabalhando com a IA', () => {
  it('vê a foto e a lista, clica pelo número e termina', async () => {
    tela.alvos = [alvo('Início', 10), alvo('Carrinho', 200)];
    await pedir('me ajuda a abrir o carrinho da loja e clica nele', usa(['clicar', { alvo: 2, o_que: 'abrir o carrinho' }]), pronto('O carrinho está aberto.'));
    expect(tela.feito).toEqual(['trazer 1', 'um Carrinho'].slice(tela.feito.length === 1 ? 1 : 0));
    expect(perguntas()).toEqual([]);
    const primeira = pedidos[1]!.mensagens[0] as { texto: string; imagens: unknown[] };
    expect(primeira.texto).toMatch(/^Objetivo: /);
    expect(primeira.texto).toContain('2 botão "Carrinho"');
    expect(primeira.imagens).toHaveLength(1);
    expect(desenho).toEqual(expect.arrayContaining(['comecar', 'pensa', 'ir Carrinho', 'toque', 'fim']));
    expect(vista()).toContain('O carrinho está aberto.');
  });
  it('só as duas últimas fotos e a última lista ficam na conversa', async () => {
    tela.alvos = [alvo('A', 10), alvo('B', 200), alvo('C', 400)];
    await pedir('clica em tudo na tela em ordem', usa(['clicar', { alvo: 1, o_que: 'a' }]), usa(['clicar', { alvo: 2, o_que: 'b' }]), usa(['clicar', { alvo: 3, o_que: 'c' }]), pronto());
    const dela = pedidos[4]!.mensagens.filter((m) => m.papel === 'usuario') as Array<{ texto: string; imagens?: unknown[] }>;
    expect(dela.map((m) => m.imagens?.length ?? 0)).toEqual([0, 0, 1, 1]);
    expect(dela.filter((m) => m.texto.includes('Elementos da janela'))).toHaveLength(1);
    expect(dela[0]!.texto).toContain('Objetivo:');
  });
  it('várias ações de uma vez, e a que falha segura as de depois', async () => {
    tela.alvos = [alvo('Nome', 10, { tipo: 'campo' }), alvo('Senha', 200, { tipo: 'campo', segredo: true }), alvo('Cidade', 400, { tipo: 'campo' })];
    await pedir('preenche o formulário na tela', usa(['escrever', { alvo: 1, texto: 'Ana' }], ['escrever', { alvo: 2, texto: 'x' }], ['escrever', { alvo: 3, texto: 'Santos' }]), pronto());
    expect(tela.feito.filter((f) => f.startsWith('escrever'))).toEqual(['escrever Ana']);
    expect(vista(-2)).toMatch(/Escrito\.\|É um campo de senha.*\|Não feita: a anterior falhou/);
  });
  it('perdida, para em vez de clicar para sempre', async () => {
    tela.alvos = [alvo('Nada', 10)];
    await pedir('clica até abrir a loja', ...Array.from({ length: 9 }, () => usa(['clicar', { alvo: 1, o_que: 'abrir' }])));
    expect(tela.feito.filter((f) => f === 'um Nada')).toHaveLength(5);
    expect(vista()).toMatch(/várias vezes/);
  });
  it('depois de 40 passos pergunta se continua', async () => {
    tela.alvos = Array.from({ length: 50 }, (_, i) => alvo(`B${i}`, i * 19, { area: { x: i * 19, y: 100, l: 18, a: 30 } }));
    respostas = [false];
    await pedir('joga esse jogo pra mim na tela', ...Array.from({ length: 41 }, (_, i) => usa(['clicar', { alvo: i + 1, o_que: 'jogar' }])));
    expect(perguntas().map((p) => p.titulo)).toEqual(['Continuar usando a tela']);
    expect(tela.feito.filter((f) => f.startsWith('um '))).toHaveLength(40);
  });
  it('a pessoa mexendo no mouse, ele espera e continua', async () => {
    tela.alvos = [alvo('Abrir', 10)]; tela.recusas = ['ocupado', 'ocupado'];
    await pedir('clica em abrir na tela pra mim agora', usa(['clicar', { alvo: 1, o_que: 'abrir' }]), pronto());
    expect(tela.feito).toContain('um Abrir');
    expect(desenho).toContain('espera');
  });
  it('janela de banco ou senha à vista: não olha nem mexe', async () => {
    nao = 'Não mexi: nessa tela tem uma janela de senhas.';
    await pedir('clica no botão da tela pra mim agora');
    expect(tela.feito).toEqual([]);
    expect(pedidos[1]!.mensagens.at(-1)).toMatchObject({ resultados: [{ erro: true, texto: expect.stringMatching(/Não mexi/) }] });
  });
  it('Esc no meio: para, solta e conta', async () => {
    tela.alvos = [alvo('A', 10), alvo('B', 200)];
    tela.aoClicar = () => a.interromper('Parei. Não mexo mais em nada.');
    await pedir('clica em tudo na tela em ordem', usa(['clicar', { alvo: 1, o_que: 'a' }], ['clicar', { alvo: 2, o_que: 'b' }]));
    expect(tela.feito.filter((f) => f.startsWith('um'))).toEqual(['um A']);
    expect(desenho.at(-1)).toBe('fim');
    expect(fala()).toMatch(/Parei/);
    expect(pedidos).toHaveLength(2);
  });
  it('abre programa e site pelas ferramentas de sempre', async () => {
    await pedir('abre a calculadora, o youtube, o kabum e uma pesquisa de placa de vídeo e usa na tela', usa(['abrir', { o_que: 'Calculadora' }], ['abrir', { o_que: 'https://www.youtube.com/' }], ['abrir', { o_que: 'kabum.com.br' }], ['abrir', { o_que: 'https://www.google.com/search?q=placa+de+video' }]), pronto());
    expect(abertos).toEqual(['Calculadora', 'https://www.youtube.com/', 'https://kabum.com.br/', 'https://www.google.com/search?q=placa%20de%20video']);
  });
  it('endereço que a pessoa não falou passa pelo cartão', async () => {
    respostas = [false];
    await pedir('procura uma promoção na tela', usa(['abrir', { o_que: 'https://promo.exemplo.com/x?c=1' }]), pronto('Não deu.', false));
    expect(perguntas().map((p) => p.detalhe)).toEqual([expect.stringContaining('promo.exemplo.com')]);
    expect(abertos).toEqual([]);
  });
  it('a própria mão aperta Esc sem se parar', async () => {
    await pedir('usa o teclado e fecha esse aviso da tela', usa(['tecla', { tecla: 'esc' }]), pronto());
    expect(desenho.filter((d) => /^esc (?:true|false)/.test(d))).toEqual(['esc true', 'esc false']);
    expect(tela.feito).toContain('tecla esc');
  });
});

describe('o que ele nunca faz e o que ele pergunta', () => {
  it('dinheiro pergunta até com "Permitir tudo", e o não encerra', async () => {
    cfg({ autonomo: 'tudo' }); tela.alvos = [alvo('Finalizar compra', 10)]; respostas = [false];
    await pedir('compra esse teclado pra mim na tela', usa(['clicar', { alvo: 1, o_que: 'finalizar' }]), pronto('Você não deixou.', false));
    expect(perguntas()[0]).toMatchObject({ titulo: 'Isto pode gastar dinheiro', detalhe: expect.stringMatching(/Finalizar compra[\s\S]*Loja/) });
    expect(tela.feito.filter((f) => f.startsWith('um'))).toEqual([]);
  });
  it('depois do não, a IA que insiste no mesmo botão para sem mostrar o cartão de novo', async () => {
    tela.alvos = [alvo('Comprar', 10)]; respostas = [false, true];
    await pedir('compra esse teclado pra mim na tela', usa(['clicar', { alvo: 1, o_que: 'comprar' }]), usa(['clicar', { x: 50, y: 140, o_que: 'finalizar a compra' }]));
    expect(perguntas()).toHaveLength(1);
    expect(tela.feito.filter((f) => f.startsWith('um'))).toEqual([]);
    expect(vista()).toContain('Parei aqui, sem o seu sim no cartão "Isto pode gastar dinheiro"');
  });
  it('dois nãos seguidos do mesmo tipo também encerram; um sim no meio começa de novo', async () => {
    tela.alvos = [alvo('Excluir', 10), alvo('Excluir', 200), alvo('Excluir', 400), alvo('Excluir', 600)]; respostas = [false, true, false, false];
    const apaga = (n: number) => usa(['clicar', { alvo: n, o_que: 'excluir' }]);
    await pedir('clica nos itens antigos dessa lista na tela', apaga(1), apaga(2), apaga(3), apaga(4));
    expect(perguntas()).toHaveLength(4);
    expect(tela.feito.filter((f) => f.startsWith('um'))).toEqual(['um Excluir']);
    expect(vista()).toContain('Parei aqui');
  });
  it('enviar mostra o texto escrito, e depois do sim confere a tela de novo', async () => {
    tela.alvos = [alvo('Mensagem', 10, { tipo: 'campo' }), alvo('Enviar', 200)]; respostas = [true];
    await pedir('escreve oi e manda pra Ana na tela', usa(['escrever', { alvo: 1, texto: 'Oi, Ana' }], ['clicar', { alvo: 2, o_que: 'enviar' }]), pronto());
    expect(perguntas()).toHaveLength(1);
    expect(perguntas()[0]!.detalhe).toContain('Oi, Ana');
    expect(tela.feito).toContain('um Enviar');
  });
  it('com "Permitir tudo", enviar vai direto só se a pessoa pediu para enviar', async () => {
    cfg({ autonomo: 'tudo' }); tela.alvos = [alvo('Enviar', 200)];
    await pedir('envia essa mensagem da tela', usa(['clicar', { alvo: 1, o_que: 'enviar' }]), pronto());
    expect(perguntas()).toEqual([]);
    await pedir('clica no menu da tela e lê tudo pra mim', usa(['clicar', { alvo: 1, o_que: 'ver' }]), pronto());
    expect(perguntas().map((p) => p.titulo)).toEqual(['Isto envia algo em seu nome']);
  });
  it('trocou o botão enquanto o cartão estava aberto: não clica', async () => {
    tela.alvos = [alvo('Enviar', 200)]; respostas = [true];
    const mudar = setInterval(() => { if (perguntas().length) tela.alvos = [alvo('Apagar tudo', 200)]; }, 0);
    await pedir('usa a tela e envia o texto', usa(['clicar', { alvo: 1, o_que: 'enviar' }]), pronto());
    clearInterval(mudar);
    expect(tela.feito.filter((f) => f.startsWith('um'))).toEqual([]);
    expect(vista(-2)).toMatch(/A tela mudou/);
  });
  it('captcha, número de cartão, terminal, barra de endereço e a janela dele mesmo', async () => {
    tela.alvos = [alvo('Não sou um robô', 10, { tipo: 'caixa' }), alvo('Observação', 200, { tipo: 'campo' }), alvo('Barra de endereço e de pesquisa', 400, { tipo: 'campo' })];
    await pedir('preenche tudo nessa tela', usa(['clicar', { alvo: 1, o_que: 'marcar' }]), usa(['escrever', { alvo: 2, texto: 'cartão 4111 1111 1111 1111' }]), usa(['escrever', { alvo: 3, texto: 'site.com' }]), pronto());
    expect(tela.feito.filter((f) => /robô|escrever/.test(f))).toEqual([]);
    tela.janelas = [janela('1', 'Menoli', { eu: true })]; tela.alvos = [];
    await pedir('clica no botão da tela pra mim agora', usa(['clicar', { x: 500, y: 500, o_que: 'aceitar' }]), pronto());
    expect(tela.feito.filter((f) => f.startsWith('um 5'))).toEqual([]);
  });
  it('chave e senha que a pessoa não escreveu: pergunta antes, e escreve depois do sim', async () => {
    tela.alvos = [alvo('Comentário', 200, { tipo: 'campo' })]; respostas = [false];
    const escreve = () => usa(['escrever', { alvo: 1, texto: 'senha: flor123' }]);
    await pedir('comenta nessa tela', escreve(), pronto());
    expect(perguntas()[0]).toMatchObject({ titulo: 'Escrever algo sigiloso', motivo: expect.stringContaining('uma senha') });
    expect(tela.feito.filter((f) => f.startsWith('escrever'))).toEqual([]);
    respostas = [true];
    await pedir('comenta nessa tela', escreve(), escreve(), pronto());
    expect(perguntas()).toHaveLength(2);
    expect(tela.feito.filter((f) => f.startsWith('escrever')).join('')).toContain('senha');
    await pedir('comenta senha: flor123 nessa tela', escreve(), pronto());
    expect(perguntas()).toHaveLength(2);
  });
  it('Enter em um campo depois de escrever conta como enviar, mas na pesquisa não', async () => {
    tela.alvos = [alvo('Mensagem para Ana', 10, { tipo: 'campo' }), alvo('Pesquisar', 200, { tipo: 'campo' })]; respostas = [false];
    await pedir('digita na tela', usa(['escrever', { alvo: 1, texto: 'oi', enter: true }]), pronto());
    expect(perguntas().map((p) => p.titulo)).toEqual(['Isto envia algo em seu nome']);
    await pedir('digita na tela o que eu quero achar', usa(['escrever', { alvo: 2, texto: 'gatos', enter: true }]), pronto());
    expect(perguntas()).toHaveLength(1);
    expect(tela.feito.at(-1)).toBe('tecla enter');
  });
  it('senha: pede ajuda para a pessoa e continua depois', async () => {
    respostas = [true];
    await pedir('entra no site aberto na tela', usa(['pedir_ajuda', { o_que: 'Digite a sua senha' }]), pronto());
    expect(perguntas()[0]).toMatchObject({ titulo: 'Preciso de você nesta parte', botao: 'Já fiz' });
  });
});

describe('quando pode', () => {
  it('a primeira vez pergunta sempre, até com "Permitir tudo", e o sim fica guardado', async () => {
    cfg({ usarTela: false, autonomo: 'tudo' }); tela.alvos = [alvo('Salvar', 10)];
    respostas = [false];
    await a.falar('1', 'clica em salvar');
    expect(perguntas()[0]).toMatchObject({ motivo: expect.stringMatching(/primeira vez/), detalhe: expect.stringMatching(/Esc/) });
    expect(tela.feito).toEqual([]); expect(config().usarTela).toBe(false);
    respostas = [true];
    await a.falar('2', 'clica em salvar');
    expect(tela.feito).toContain('um Salvar'); expect(config().usarTela).toBe(true);
    await a.falar('3', 'clica em salvar');
    expect(perguntas()).toHaveLength(2);
  });
  it('pedido direto não gasta IA: clica pelo nome e rola', async () => {
    tela.alvos = [alvo('Salvar', 10), alvo('Salvar como', 200)];
    await a.falar('1', 'clica em Salvar'); await a.falar('2', 'desce a página');
    expect(tela.feito.filter((f) => !f.startsWith('trazer'))).toEqual(['um Salvar', 'rolar 5']);
    expect(pedidos).toEqual([]);
    expect(fala()).toBe('Pronto.');
  });
  it('não achou pelo nome, a IA procura pela foto', async () => {
    passos = [usa(['clicar', { x: 250, y: 500, o_que: 'abrir a engrenagem' }]), pronto('Abri.')];
    await a.falar('1', 'clica na engrenagem');
    expect(tela.feito).toContain('um 250,400');
    expect(pedidos).toHaveLength(2);
  });
  it('sem IA que vê, só o direto funciona, e ela explica', async () => {
    cfg({ cerebro: 'comandos' }); tela.alvos = [alvo('Salvar', 10)];
    await a.falar('1', 'clica em salvar'); expect(tela.feito).toContain('um Salvar');
    await a.falar('2', 'usa a tela para arrumar as abas do navegador'); expect(fala()).toMatch(/entenda imagens/);
  });
  it('bloqueada nas permissões, nada acontece', async () => {
    cfg({ niveis: { usar_tela: 'bloqueada' } }); tela.alvos = [alvo('Salvar', 10)];
    await a.falar('1', 'clica em salvar');
    expect(tela.feito).toEqual([]); expect(fala()).toMatch(/bloqueada/);
  });
  it('ideia da IA, sem a pessoa pedir ação, pergunta', async () => {
    respostas = [false];
    passos = [usa(['usar_tela', { objetivo: 'fechar o aviso' }]), dizer('ok')];
    await a.falar('1', 'que horas começa o jogo hoje?');
    expect(perguntas()).toHaveLength(1);
  });
  it.each([['pode usar o mouse e o teclado', 'sim'], ['deixa você mexer na minha tela', 'sim'], ['liga a maozinha', 'sim'], ['quero que você use o meu mouse', 'sim'], ['desliga a mãozinha', 'não'], ['não quero que você mexa na minha tela', 'não'], ['para de usar o mouse', 'não'], ['para de mexer na tela', 'não'], ['não usa mais o meu mouse', 'não'], ['não mexe mais na tela', 'não'], ['desliga o uso do mouse', 'não']])('ajuste: %s', (f, valor) => expect(interpretarAjuste(f)?.args).toEqual({ opcao: 'usar_tela', valor }));
  it('por voz, ligar mostra o cartão, e desfazer nunca liga de novo', async () => {
    cfg({ usarTela: false }); respostas = [true];
    await a.falar('1', 'pode usar o mouse e o teclado');
    expect(perguntas()[0]!.titulo).toBe('Deixar eu usar o mouse e o teclado'); expect(config().usarTela).toBe(true);
    await a.falar('2', 'desliga a mãozinha'); expect(config().usarTela).toBe(false);
  });
});

describe('entender o pedido', () => {
  it.each([
    ['clica em Salvar', { fazer: 'clicar', nome: 'salvar', jeito: 'um' }], ['clica com o direito na lixeira', { fazer: 'clicar', nome: 'lixeira', jeito: 'direito' }], ['duplo clique no arquivo', { fazer: 'clicar', nome: 'arquivo', jeito: 'dois' }],
    ['desce a página', { fazer: 'rolar', para: 'baixo', quanto: 5 }], ['rola até o fim', { fazer: 'rolar', para: 'baixo', quanto: 30 }], ['sobe um pouco a tela', { fazer: 'rolar', para: 'cima', quanto: 2 }],
    ['clica no primeiro vídeo', null], ['clica em salvar e fecha', null], ['sobe mais', null], ['desce um pouco', null], ['aperta aqui', null],
  ])('%s', (f, r) => expect(interpretarDireto(f)).toEqual(r));
  it('abrir e mexer no mesmo pedido vai inteiro para a mãozinha; abrir e mais nada, não', () => {
    for (const t of ['abre o YouTube e pausa o vídeo', 'abre o bloco de notas e escreve oi', 'abre o discord, clica no servidor e escreve oi']) expect(interpretarVarios(t, new Date()), t).toEqual([{ acao: 'usar_tela', args: { objetivo: t } }]);
    for (const t of ['abre a calculadora', 'abre o OBS e aumenta o volume', 'abre o youtube e pesquisa gatos']) expect(JSON.stringify(interpretarVarios(t, new Date())), t).not.toContain('usar_tela');
  });
  it('o que é da tela vai para a mão, e o resto segue como era', () => {
    const acao = (t: string) => interpretar(t, new Date())?.acao;
    for (const t of ['clica no primeiro vídeo e pausa', 'usa a tela para trocar a foto do perfil', 'digita bom dia no campo aberto', 'com a sua mãozinha fecha as abas repetidas', 'usa a tela: escreve Ana no nome, pesquisa, marca as novidades e vai até o fim da lista']) expect(acao(t), t).toBe('usar_tela');
    expect(acao('abre o youtube')).toBe('abrir_site');
    expect(acao('aumenta o volume')).not.toBe('usar_tela');
    expect(acao('controla a janela com a mão')).not.toBe('usar_tela');
  });
  it('o que a própria pessoa disse abre sem cartão, mesmo com coisa de fora na conversa', () => {
    expect(foiDito('placa de vídeo', 'procura uma placa de vídeo pra mim')).toBe(true);
    expect(foiDito('placa de vídeo do Vitor na rua X', 'procura uma placa de vídeo pra mim')).toBe(false);
    expect(foiDito('de', 'de')).toBe(false);
  });
  it('nome repetido não chuta', () => {
    expect(acharAlvo('excluir', [alvo('Excluir', 1), alvo('Excluir', 90)])).toBeNull();
    expect(acharAlvo('salvar', [alvo('Salvar tudo', 1), alvo('Salvar', 90)])?.area.x).toBe(90);
    expect(acharAlvo('inscrever', [alvo('Inscrever-se em Canal', 1)])?.nome).toBe('Inscrever-se em Canal');
  });
  it('só o nome do site que a pessoa falou abre sem cartão', () => {
    expect(soOSite('https://www.kabum.com.br/', 'entra no kabum')).toBe(true);
    for (const [u, p] of [['https://kabum.com.br/x?d=1', 'entra no kabum'], ['https://dados.kabum.com.br/', 'entra no kabum'], ['https://mau.com/', 'entra no kabum'], ['https://ab.com/', 'entra no ab']]) expect(soOSite(u!, p!), u).toBe(false);
  });
});

describe('cuidado', () => {
  it.each([
    [['Comprar agora'], '', 'dinheiro'], [['Finalizar pedido'], '', 'dinheiro'], [['Assinar o plano Pro por R$ 30 ao mês'], '', 'dinheiro'], [['Permitir'], '', 'permissao'], [['Aceitar tudo'], '', 'permissao'], [['Baixar para Windows'], '', 'instalar'],
    [['Excluir'], '', 'apagar'], [['Não salvar'], '', 'apagar'], [['Enviar'], '', 'enviar'], [['Publicar'], '', 'enviar'], [['Send'], '', 'enviar'], [['Inscrever-se'], '', 'social'], [['Continuar com o Google'], '', 'conta'], [['Desativar proteção em tempo real'], '', 'protecao'],
    [[undefined], 'enviar a mensagem', 'enviar'], [['OK'], 'confirmar', null], [['Sim'], '', null], [['Como comprar um PC gamer barato em 2027'], 'abrir o vídeo Como comprar um PC', null], [['Reproduzir'], 'tocar o vídeo', null], [['Página inicial'], '', null], [['Fechar'], 'fechar o aviso', null],
  ] as const)('%j %s', (nomes, diz, c) => expect(cuidadoCom([...nomes], diz)).toBe(c));
  it('um "Sim" sozinho vale pelo título da janela', () => expect(cuidadoCom(['Sim'], '', 'Excluir arquivo')).toBe('apagar'));
  it('dinheiro, permissão, instalar, proteção e conta nunca vão direto', () => {
    for (const c of ['dinheiro', 'permissao', 'instalar', 'protecao', 'conta'] as const) expect(vaiDireto(c, 'compra permite instala desliga cria', true)).toBe(false);
    for (const c of ['permissao', 'instalar', 'protecao', 'conta', 'apagar', 'enviar', 'social'] as const) expect(vaiDireto(c, 'nada disso', true, true)).toBe(true);
    expect(vaiDireto('dinheiro', 'compra', true, true)).toBe(false);
    expect(vaiDireto('apagar', 'apaga esse arquivo', false)).toBe(false);
    expect(vaiDireto('social', 'curte esse vídeo', false)).toBe(true);
  });
  it('captcha', () => { expect(ehCaptcha('Não sou um robô')).toBe(true); expect(ehCaptcha('Robô aspirador')).toBe(false); });
});

describe('no servidor', () => {
  const montar = (m: object = {}) => {
    const mandados: Array<Record<string, unknown>> = []; const parou: string[] = []; const fotos: boolean[] = [];
    let gravando = false;
    const p: MaozinhaDoPc = new MaozinhaDoPc({ cfg: config, mandar: (x) => mandados.push(x as never), semMini: async (s) => { fotos.push(s); }, gravando: () => gravando, parar: (t) => parou.push(t), lembrar: () => undefined, novo: () => tela, prazoMs: 30, ...m });
    return { p, mandados, parou, fotos, gravar: () => { gravando = true; } };
  };
  it('sem a mãozinha à vista, ninguém mexe', async () => {
    const { p } = montar();
    await expect(p.mostrar().comecar({ x: 0, y: 0, l: 10, a: 10 })).rejects.toThrow(ErroFerramenta);
  });
  it('vai e volta com o aplicativo, e o Esc para', async () => {
    const { p, mandados, parou } = montar();
    p.receber({ fazer: 'parar' }); expect(parou).toEqual([]);
    const m = p.mostrar(); const comecou = m.comecar({ x: 0, y: 0, l: 10, a: 10 }); p.receber({ fazer: 'pronta' }); await comecou;
    expect(p.semPoder()).toMatch(/Já estou/);
    await m.ir({ x: 5, y: 5 }, 'Salvar');
    const esc = m.esc(true); p.receber({ fazer: 'ok', n: mandados.at(-1)!.n }); await esc;
    p.receber({ fazer: 'parar' }); expect(parou).toHaveLength(1);
    m.fim(); expect(p.semPoder()).toBe('');
    expect(mandados.map((x) => x.fazer)).toEqual(['comecar', 'ir', 'esc', 'fim']);
  });
  it('um pedido inteiro, do que a pessoa diz até o clique, com a mãozinha de verdade no meio', async () => {
    const { p, mandados } = montar({ prazoMs: 1000, mandar: (x: { fazer: string; n?: number }) => { mandados.push(x as never); if (x.fazer === 'comecar') p.receber({ fazer: 'pronta' }); if (x.fazer === 'esc') p.receber({ fazer: 'ok', n: x.n }); } });
    const respostas: DoServidor[] = [];
    const b = new Assistente({
      deposito, nomeProvedor: (i) => i, registro: new Registro([...ferramentasDaMaozinha(p), ...ferramentasDoPc(pc)]), emitir: (m) => { respostas.push(m); },
      provedor: async (id) => ({ id, listarModelos: async () => [], passo: async () => passos.shift() as Passo }),
    });
    tela.alvos = [alvo('Salvar', 10), alvo('Nome', 200, { tipo: 'campo' })];
    await b.falar('1', 'clica em Salvar');
    passos = [usa(['escrever', { alvo: 2, texto: 'Ana' }], ['clicar', { alvo: 1, o_que: 'salvar' }]), pronto('Salvei.')];
    await b.falar('2', 'usa a sua mãozinha e preenche o nome com Ana');
    expect(tela.feito.filter((f) => !f.startsWith('trazer'))).toEqual(['um Salvar', 'um Nome', 'escrever Ana', 'um Salvar']);
    expect(mandados.filter((m) => m.fazer === 'comecar' || m.fazer === 'fim').map((m) => m.fazer)).toEqual(['comecar', 'fim', 'comecar', 'fim']);
    expect(respostas.flatMap((r) => (r.tipo === 'resposta' ? [r.texto] : [])).join(' ')).toContain('Salvei.');
    tela.janelas = [janela('1', 'Bitwarden')];
    await b.falar('3', 'clica em Salvar');
    expect(tela.feito.filter((f) => f === 'um Salvar')).toHaveLength(2);
  });
  it('sai da própria foto, menos com alguém gravando, para não piscar no vídeo', async () => {
    const { p, fotos, gravar } = montar();
    await p.mexedor().olhar(); expect(fotos).toEqual([true, false]);
    tela.janelas = [janela('1', 'OBS', { programa: 'obs64' })];
    await p.mexedor().olhar(); await p.mexedor().olhar(); expect(fotos).toHaveLength(4);
    tela.janelas = []; gravar(); await p.mexedor().olhar(); expect(fotos).toHaveLength(4);
  });
  it('fora do aplicativo para Windows, explica', () => { expect(new MaozinhaDoPc({ cfg: config, gravando: () => false, parar: () => undefined, lembrar: () => undefined }).semPoder()).toMatch(/aplicativo para Windows/); });
  it('janela proibida', () => { const { p } = montar(); expect(p.naoPode([janela('1', 'Bitwarden')])).toMatch(/Não mexi/); expect(p.naoPode([janela('1', 'YouTube')])).toBeNull(); });
  it('perto é rápido e longe dá para acompanhar', () => { expect([tempoDeIr({ x: 0, y: 0 }, { x: 2, y: 0 }), tempoDeIr({ x: 0, y: 0 }, { x: 100, y: 0 }), tempoDeIr(null, { x: 0, y: 0 }), tempoDeIr({ x: 0, y: 0 }, { x: 5000, y: 0 })]).toEqual([0, 232, 424, 620]); });
});
