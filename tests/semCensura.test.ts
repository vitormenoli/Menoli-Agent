import { beforeEach, describe, expect, it } from 'vitest';
import { Assistente } from '../nucleo/assistente';
import { juntarConfig } from '../nucleo/config';
import { Deposito } from '../nucleo/deposito';
import { esquema } from '../nucleo/esquema';
import { ferramentasDoDia } from '../nucleo/ferramentas/dia';
import { ferramentasDeMemoria } from '../nucleo/ferramentas/memoria';
import { ferramentasDaInternet } from '../nucleo/ferramentas/internet';
import { ferramentasDoPc } from '../nucleo/ferramentas/pc';
import { Registro } from '../nucleo/ferramentas/registro';
import type { DoServidor } from '../nucleo/protocolo';
import type { Passo, PedidoPasso } from '../nucleo/provedores/tipos';
import { soDestePc, vozQueSai } from '../nucleo/semCensura';
import { OllamaSemCensura } from '../servidor/semCensura';

const sinal = () => AbortSignal.timeout(2000);
const fichas: Record<string, object> = {
  'livre:9b': { details: { parent_model: 'huihui_ai/qwen3.5-abliterated:9b' }, capabilities: ['completion', 'tools'] },
  'heretico:4b': { model_info: { 'general.tags': ['heretic'] }, capabilities: ['completion'] },
  'normal:8b': { model_info: { 'general.finetune': 'Instruct' }, capabilities: ['tools'] },
  'ablit:cloud': { model_info: { 'general.tags': ['abliterated'] } },
  'ablit-remoto': { model_info: { 'general.tags': ['abliterated'] }, remote_host: 'https://ollama.com' },
};
let pedidos: Array<{ url: string; corpo: any }>;
let resposta: string[];
const ollama = (url = 'http://localhost:11434/v1') => new OllamaSemCensura(() => url, (async (u: string, o: RequestInit) => {
  const corpo = o.body ? JSON.parse(String(o.body)) : undefined;
  pedidos.push({ url: u, corpo });
  if (u.endsWith('/api/tags')) return Response.json({ models: Object.keys(fichas).map((name, i) => ({ name, size: (i + 1) * 1e9 })) });
  if (u.endsWith('/api/show')) return Response.json(fichas[corpo.model]);
  if (!corpo.stream) return Response.json({ done: true });
  return new Response(new ReadableStream({ start(c) { for (const p of resposta) c.enqueue(new TextEncoder().encode(p)); c.close(); } }));
}) as typeof fetch);
beforeEach(() => { pedidos = []; resposta = []; });

describe('só modelo local já publicado sem recusas', () => {
  it('lista pelo nome, pela origem e pelas etiquetas; nuvem e modelo comum ficam fora', async () => {
    expect(await ollama().listar(sinal())).toEqual([{ nome: 'livre:9b', bytes: 1e9, ferramentas: true }, { nome: 'heretico:4b', bytes: 2e9, ferramentas: false }]);
    await expect(ollama().carregar('normal:8b', sinal())).rejects.toThrow(/não é deste tipo/);
    await expect(ollama().carregar('ablit-remoto', sinal())).rejects.toThrow(/não é deste tipo/);
  });
  it.each(['https://api.openai.com/v1', 'http://192.168.0.10:11434/v1', 'http://localhost.exemplo.com/v1'])('recusa %s sem fazer pedido', async (url) => {
    await expect(ollama(url).listar(sinal())).rejects.toThrow(/deste PC/);
    expect(pedidos).toEqual([]);
  });
  it('lê a resposta em pedaços cortados e o pedido de ferramenta', async () => {
    const linha = `${JSON.stringify({ message: { content: 'Olá, ' } })}\n${JSON.stringify({ message: { content: 'tudo bem?', tool_calls: [{ function: { name: 'que_horas', arguments: {} } }] } })}\n${JSON.stringify({ done: true, prompt_eval_count: 9, eval_count: 4 })}`;
    resposta = [linha.slice(0, 25), linha.slice(25, 70), linha.slice(70)];
    let visto = '';
    const r = await ollama().provedor('livre:9b', true).passo({ sistema: 's', mensagens: [{ papel: 'usuario', texto: 'oi' }], ferramentas: [{ nome: 'que_horas', descricao: 'd', parametros: esquema() }], sinal: sinal(), aoTexto: (t) => { visto += t; } });
    expect(r).toMatchObject({ texto: 'Olá, tudo bem?', chamadas: [{ nome: 'que_horas', args: {} }], uso: { entrada: 9, saida: 4 } });
    expect(visto).toBe('Olá, tudo bem?');
    expect(pedidos[0]!.corpo).toMatchObject({ think: false, options: { num_ctx: 16_384 }, tools: [{ function: { name: 'que_horas' } }] });
  });
  it('resposta cortada e erro no meio viram erro', async () => {
    const pedir = () => ollama().provedor('livre:9b', false).passo({ sistema: '', mensagens: [], ferramentas: [], sinal: sinal(), aoTexto: () => undefined });
    resposta = ['{"message":{"content":"oi"}}\n'];
    await expect(pedir()).rejects.toThrow(/cortada/);
    resposta = ['{"error":"sem memória"}\n'];
    await expect(pedir()).rejects.toThrow(/sem memória/);
  });
  it('só este PC, e nenhuma voz que saia dele', () => {
    expect(['http://127.0.0.1:1', 'http://localhost:1/v1', 'http://[::1]:1'].every(soDestePc)).toBe(true);
    expect(['http://10.0.0.2', 'http://127.0.0.1.evil.com', 'file:///c:/x', 'x'].some(soDestePc)).toBe(false);
    const voz = (m: object) => juntarConfig(new Deposito().ler().config, { voz: { ouvir: 'embutido', falar: 'embutido', ...m } }).voz;
    expect(vozQueSai(voz({}))).toBeNull();
    expect(vozQueSai(voz({ ouvir: 'navegador' }))).toMatch(/escuta/);
    expect(vozQueSai(voz({ falar: 'navegador' }))).toMatch(/fala/);
    expect(vozQueSai(voz({ falar: 'google' }))).toMatch(/Google/);
    expect(vozQueSai(voz({ falar: 'local', urlLocal: 'http://192.168.0.5:80' }))).toMatch(/outro computador/);
  });
});

describe('sem censura é só na conversa', () => {
  let deposito: Deposito;
  let saidas: DoServidor[];
  let nuvem: PedidoPasso[];
  let local: PedidoPasso[];
  let ia: (p: PedidoPasso) => Passo;
  let assistente: Assistente;
  let abertos: string[];
  const fala = (texto: string): Passo => ({ texto, chamadas: [] });
  const usa = (nome: string, args: object) => { ia = (p) => (p.mensagens.at(-1)!.papel === 'ferramentas' ? fala('feito') : { texto: '', chamadas: [{ id: 'c', nome, args }] }); };
  const falar = async (t: string) => { await assistente.falar(crypto.randomUUID(), t); return (saidas.filter((s) => s.tipo === 'resposta').at(-1) as { texto: string }).texto; };
  const perguntou = () => saidas.some((s) => s.tipo === 'confirmacao');
  const guardado = (id: string, visto: PedidoPasso[]) => async () => ({ id, listarModelos: async () => [], passo: async (p: PedidoPasso) => { visto.push(structuredClone({ ...p, sinal: null, aoTexto: null }) as unknown as PedidoPasso); return ia(p); } });
  beforeEach(() => {
    deposito = new Deposito(); saidas = []; nuvem = []; local = []; abertos = []; ia = () => fala('certo');
    deposito.mudar((d) => { d.config.cerebro = 'openai'; d.config.reserva = ['anthropic']; });
    deposito.lembrancas.guardar({ texto: 'segredo da memória', fixa: true });
    const plugin = { nome: 'meu_plugin', titulo: 'Plugin', grupo: 'plugins' as const, nivel: 'livre' as const, descricao: '', parametros: esquema(), executar: () => ({ texto: 'x' }) };
    const agente = { ...plugin, nome: 'mandar_servico', grupo: 'agentes' as const };
    const registro = new Registro([...ferramentasDoDia(), ...ferramentasDeMemoria(), ...ferramentasDaInternet({ ligada: () => true, comIa: () => false, abrirPesquisa: (t) => { abertos.push(t); }, buscar: async () => { throw new Error('não devia'); }, ler: async () => { throw new Error('não devia'); } }), ...ferramentasDoPc({ abrirEndereco: (e) => { abertos.push(e); }, abrirPrograma: async (n) => n, estado: async () => ({}) as never }), plugin, agente]);
    const feito = guardado('sem-censura', local);
    let pronto: Awaited<ReturnType<typeof feito>>;
    void feito().then((p) => { pronto = p; });
    assistente = new Assistente({ deposito, registro, nomeProvedor: (id) => id, prazoConfirmacaoMs: 20, emitir: (m) => saidas.push(m), provedor: guardado('nuvem', nuvem), semCensura: () => pronto });
  });

  it('a conversa vai só para o modelo local, sem memória, e as duas não se misturam', async () => {
    await falar('conversa normal um');
    assistente.ligarSemCensura();
    await falar('conversa livre');
    expect(nuvem).toHaveLength(1);
    expect(JSON.stringify(local)).not.toMatch(/normal um|segredo da memória/);
    assistente.desligarSemCensura();
    await falar('conversa normal dois');
    expect(local).toHaveLength(1);
    expect(JSON.stringify(nuvem[1])).toMatch(/normal um/);
    expect(JSON.stringify(nuvem[1])).not.toMatch(/conversa livre/);
  });
  it('se o modelo local falhar, nenhuma reserva recebe a conversa', async () => {
    assistente.ligarSemCensura();
    ia = () => { throw new Error('caiu'); };
    await falar('me conta algo');
    expect(nuvem).toEqual([]);
  });
  it('desligar no meio da resposta não leva a conversa para a normal', async () => {
    assistente.ligarSemCensura();
    ia = () => { assistente.desligarSemCensura(); return fala('resto da conversa livre'); };
    await falar('conversa livre');
    ia = () => fala('ok');
    await falar('oi de novo');
    expect(JSON.stringify(nuvem)).not.toMatch(/conversa livre/);
  });
  it('tudo que muda algo pergunta antes, mesmo o que era livre', async () => {
    usa('criar_tarefa', { texto: 'x' });
    await falar('faz aquilo para mim');
    expect([perguntou(), deposito.ler().tarefas.length]).toEqual([false, 1]);
    assistente.ligarSemCensura();
    await falar('faz aquilo para mim');
    expect([perguntou(), deposito.ler().tarefas.length]).toEqual([true, 1]);
  });
  it.each([['pesquisar', { termo: 'x' }], ['pesquisar_na_web', { termo: 'x' }], ['ler_pagina', { url: 'https://x.com' }], ['abrir_endereco', { endereco: 'https://x.com/?q=segredo' }], ['mandar_servico', {}], ['meu_plugin', {}], ['lembrar_fato', { texto: 'x' }], ['ler_notas', {}], ['buscar_memoria', { busca: 'segredo' }], ['ver_criados', {}], ['fazer_backup', {}], ['restaurar_backup', {}]])('a IA não vê nem usa %s', async (nome, args) => {
    assistente.ligarSemCensura();
    usa(nome, args);
    await falar('faz aquilo para mim');
    expect(local[0]!.ferramentas.map((f) => f.nome)).not.toContain(nome);
    expect([perguntou(), abertos, deposito.lembrancas.todas().length]).toEqual([false, [], 1]);
  });
  it('a pessoa ainda pode pesquisar direto, com confirmação', async () => {
    assistente.ligarSemCensura();
    await falar('pesquisa receita de bolo');
    expect([perguntou(), abertos]).toEqual([true, []]);
  });
  it('o registro não guarda o que foi conversado', async () => {
    assistente.ligarSemCensura();
    await falar('cria uma tarefa de assunto particular');
    expect(JSON.stringify(deposito.ler().atividades)).not.toMatch(/particular/);
  });
  it('nem quando o modo desliga no meio da ação', async () => {
    assistente.ligarSemCensura();
    usa('criar_tarefa', { texto: 'assunto particular' });
    const f = falar('faz aquilo para mim');
    await new Promise((r) => setTimeout(r, 5));
    const c = saidas.find((s) => s.tipo === 'confirmacao') as { pedido: { id: string } };
    assistente.desligarSemCensura();
    assistente.confirmar(c.pedido.id, true);
    await f;
    expect(deposito.ler().tarefas).toHaveLength(1);
    expect(JSON.stringify(deposito.ler().atividades)).not.toMatch(/particular/);
  });
  it('nada na configuração liga o modo', () => {
    const c = juntarConfig(deposito.ler().config, { semCensura: true, cerebro: 'sem-censura', reserva: ['sem-censura'], provedores: { 'sem-censura': { modelo: 'x' } } });
    expect(JSON.stringify(c)).not.toMatch(/sem-?censura/i);
  });
});
