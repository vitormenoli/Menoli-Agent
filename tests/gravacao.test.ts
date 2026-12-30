import { mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { Assistente } from '../nucleo/assistente';
import { juntarConfig } from '../nucleo/config';
import { Deposito } from '../nucleo/deposito';
import { ferramentasDeGravacao } from '../nucleo/ferramentas/gravacao';
import { ferramentasDoDia } from '../nucleo/ferramentas/dia';
import { Registro } from '../nucleo/ferramentas/registro';
import { gravando, guardarAviso, interpretarGravacao, lerMarca, tempoDaMarca } from '../nucleo/gravacao';
import type { DoServidor } from '../nucleo/protocolo';
import { DepositoEmArquivo } from '../servidor/armazenamento';
import { ferramentasDeMexer } from '../servidor/ferramentas/mexer';
import { Lugares } from '../servidor/lugares';

const base = realpathSync.native(mkdtempSync(join(tmpdir(), 'menoli-gravacao-')));
afterAll(() => rmSync(base, { recursive: true, force: true }));
let n = 0;
let casa: string;
let hora: Date;
let deposito: Deposito;
let saidas: DoServidor[];
let assistente: Assistente;

beforeEach(() => {
  casa = join(base, String(++n));
  for (const p of ['Documents', 'Downloads', 'Desktop']) mkdirSync(join(casa, p), { recursive: true });
  hora = new Date(2026, 11, 30, 10, 0);
  deposito = new Deposito();
  deposito.mudar((d) => { d.config = juntarConfig(d.config, { acessoArquivos: 'pc' }); });
  saidas = [];
  const mexer = ferramentasDeMexer(new Lugares(casa, [], false), async () => undefined, join(casa, 'versoes'));
  const registro = new Registro([...ferramentasDoDia(), ...mexer, ...ferramentasDeGravacao(mexer.find((f) => f.nome === 'criar_arquivo'), () => deposito.ler())]);
  assistente = new Assistente({ deposito, registro, agora: () => hora, nomeProvedor: (id) => id, prazoConfirmacaoMs: 2000, emitir: (m) => saidas.push(m), provedor: async () => { throw new Error('sem IA'); } });
});
const passar = (s: number) => { hora = new Date(hora.getTime() + s * 1000); };
const resposta = () => saidas.filter((s) => s.tipo === 'resposta').at(-1) as Extract<DoServidor, { tipo: 'resposta' }>;
const avisos = () => saidas.flatMap((s) => (s.tipo === 'aviso' ? [s] : []));

describe('frases', () => {
  it.each(['modo gravação', 'liga o modo gravação', 'Comecei a gravar.', 'vou gravar agora', 'tô gravando'])('"%s" liga', (t) => expect(interpretarGravacao(t)).toEqual({ acao: 'modo_gravacao', args: { ligar: true } }));
  it.each(['terminei de gravar', 'Pronto, terminei de gravar', 'desliga o modo gravação', 'sai do modo gravação', 'parei de gravar'])('"%s" desliga', (t) => expect(interpretarGravacao(t)).toEqual({ acao: 'modo_gravacao', args: { ligar: false } }));
  it.each(['vou gravar um vídeo amanhã às 8', 'como funciona o modo gravação do OBS', 'terminei de gravar o vídeo da Maria', 'salva o arquivo'])('"%s" não é com o modo', (t) => expect(interpretarGravacao(t)).toBeNull());
  it('salvar aceita a pasta', () => {
    expect(interpretarGravacao('salva as marcas')).toEqual({ acao: 'salvar_marcas', args: {} });
    expect(interpretarGravacao('salva as marcas na pasta Downloads')).toEqual({ acao: 'salvar_marcas', args: { pasta: 'Downloads' } });
  });
  it('a nota da marca fica com as palavras da pessoa', () => {
    expect(lerMarca('Marca aí, corta esse erro.')).toEqual({ nota: 'corta esse erro' });
    expect(lerMarca('marca aqui: Título do Vídeo')).toEqual({ nota: 'Título do Vídeo' });
    expect(lerMarca('marca aí')).toEqual({ nota: '' });
    expect(lerMarca('marca uma reunião amanhã')).toBeNull();
  });
  it('o tempo sai como no editor', () => expect([0, 65_900, 3_725_000].map(tempoDaMarca)).toEqual(['00:00', '01:05', '1:02:05']));
});

describe('uma gravação inteira, por comando', () => {
  it('marca, termina, lista e só salva depois do sim', async () => {
    await assistente.falar('1', 'comecei a gravar');
    passar(75);
    await assistente.falar('2', 'marca aí, corta esse erro');
    passar(30);
    await assistente.falar('3', 'marca aí');
    expect(resposta().texto).toBe('Marquei 01:45.');
    passar(15);
    await assistente.falar('4', 'terminei de gravar');
    expect(resposta().texto).toContain('02:00, com 2 marcas');
    expect(resposta().texto).toContain('1. 01:15, corta esse erro\n2. 01:45');
    expect(gravando(deposito.ler())).toBe(false);

    const salvar = assistente.falar('5', 'salva as marcas');
    const pedido = await vi.waitFor(() => { const c = saidas.find((s) => s.tipo === 'confirmacao'); if (c?.tipo !== 'confirmacao') throw new Error('ainda não'); return c.pedido; });
    expect(pedido.detalhe).toContain('corta esse erro');
    expect(readdirSync(join(casa, 'Documents'))).toEqual([]);
    assistente.confirmar(pedido.id, true);
    await salvar;
    const [arquivo] = readdirSync(join(casa, 'Documents'));
    expect(arquivo).toBe('Marcas da gravação 2026-12-30 10h00.txt');
    expect(readFileSync(join(casa, 'Documents', arquivo!), 'utf8')).toContain('01:15  corta esse erro\n01:45\n');
  });
  it('fora da gravação, "marca aí" não vira marca', async () => {
    await assistente.falar('1', 'marca aí, corta esse erro');
    expect(deposito.ler().gravacao).toBeUndefined();
  });
  it('desfaz a última marca, e ligar de novo não apaga as que já tem', async () => {
    await assistente.falar('1', 'modo gravação');
    await assistente.falar('2', 'marca aí, um');
    await assistente.falar('3', 'marca aí, dois');
    await assistente.falar('4', 'desfaz');
    await assistente.falar('5', 'modo gravação');
    expect(deposito.ler().gravacao!.marcas.map((m) => m.nota)).toEqual(['um']);
  });
});

describe('o que espera o fim', () => {
  it('lembrete e rotina com horário ficam para depois', async () => {
    deposito.mudar((d) => {
      d.lembretes = [{ id: 'l', texto: 'beber água', quando: new Date(2026, 11, 30, 10, 1).toISOString(), avisado: false } as never];
      d.rotinas = [{ id: 'r', nome: 'bom dia', passos: ['que horas são'], ligada: true, hora: '10:01', dias: [0, 1, 2, 3, 4, 5, 6] } as never];
    });
    await assistente.falar('1', 'modo gravação');
    passar(120);
    assistente.tique();
    expect(avisos()).toEqual([]);
    expect(saidas.some((s) => s.tipo === 'rotina')).toBe(false);
    await assistente.falar('2', 'terminei de gravar');
    assistente.tique();
    expect(avisos()).toMatchObject([{ titulo: 'Lembrete', falar: true }]);
    expect(saidas.some((s) => s.tipo === 'rotina')).toBe(true);
  });
  it('os avisos guardados aparecem no fim', async () => {
    await assistente.falar('1', 'modo gravação');
    deposito.mudar((d) => guardarAviso(d, 'Claude Code terminou: o site'));
    await assistente.falar('2', 'terminei de gravar');
    expect(resposta().texto).toContain('- Claude Code terminou: o site');
    expect(resposta().fala).toContain('Um aviso ficou na tela');
  });
  it('esquecido ligado, sai sozinho em 12 horas e mostra o que guardou', async () => {
    await assistente.falar('1', 'modo gravação');
    deposito.mudar((d) => guardarAviso(d, 'Lembrete: beber água'));
    passar(12 * 3600);
    assistente.tique();
    expect(gravando(deposito.ler())).toBe(false);
    expect(avisos()[0]).toMatchObject({ titulo: 'Modo gravação desligado', texto: expect.stringContaining('beber água') });
  });
});

it('continua ligado depois de reabrir, e um arquivo estragado não liga nada', () => {
  const arquivo = join(casa, 'dados.json');
  const a = new DepositoEmArquivo(arquivo);
  a.mudar((d) => { d.gravacao = { inicio: hora.toISOString(), marcas: [{ em: 5, nota: 'x' }, { em: 'y' } as never], avisos: [] }; });
  a.salvar();
  const b = new DepositoEmArquivo(arquivo);
  expect(b.ler().gravacao).toEqual({ inicio: hora.toISOString(), marcas: [{ em: 5, nota: 'x' }], avisos: [] });
  b.mudar((d) => { d.gravacao = { inicio: 'ontem', marcas: [], avisos: [] }; });
  b.salvar();
  expect(new DepositoEmArquivo(arquivo).ler().gravacao).toBeUndefined();
});
