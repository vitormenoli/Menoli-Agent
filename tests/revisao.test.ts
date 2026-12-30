import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { connect } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import WebSocket from 'ws';
import { Assistente } from '../nucleo/assistente';
import { juntarConfig, urlSegura } from '../nucleo/config';
import { Deposito } from '../nucleo/deposito';
import { esquema } from '../nucleo/esquema';
import { Registro } from '../nucleo/ferramentas/registro';
import type { DoServidor } from '../nucleo/protocolo';
import { ProvedorCompativel } from '../nucleo/provedores/compativel';
import { ErroProvedor, type Passo } from '../nucleo/provedores/tipos';
import { Aplicativo } from '../servidor/aplicativo';
import { DepositoEmArquivo } from '../servidor/armazenamento';
import { Cofre } from '../servidor/cofre';
import { Lugares } from '../servidor/lugares';
import { rodar } from '../servidor/processos';
import { Plugins } from '../servidor/plugins';

const pasta = mkdtempSync(join(tmpdir(), 'menoli-revisao-'));
let app: Aplicativo;
let porta: number;
let deposito: DepositoEmArquivo;
let cofre: Cofre;
beforeAll(async () => {
  mkdirSync(join(pasta, 'web'));
  deposito = new DepositoEmArquivo(join(pasta, 'dados.json'));
  cofre = new Cofre(join(pasta, 'chaves'));
  app = new Aplicativo({ deposito, cofre, token: 't', versao: '0', pastaDados: pasta, pastaWeb: join(pasta, 'web'), pastasPlugins: [] });
  porta = await app.iniciar(0);
});
afterAll(async () => { await app.fechar(); rmSync(pasta, { recursive: true, force: true }); });

describe('falhas achadas na revisão de segurança', () => {
  it('conexão recusada e cortada não derruba o servidor', async () => {
    const caiu = vi.fn();
    process.on('uncaughtException', caiu);
    await Promise.all(Array.from({ length: 30 }, () => new Promise<void>((ok) => {
      const s = connect(porta, '127.0.0.1', () => {
        s.write(`GET /ws HTTP/1.1\r\nHost: 127.0.0.1:${porta}\r\nOrigin: http://evil.example\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Version: 13\r\nSec-WebSocket-Key: AAAAAAAAAAAAAAAAAAAAAA==\r\n\r\n`);
        s.resetAndDestroy();
      });
      s.on('error', () => undefined).on('close', () => ok());
    })));
    await new Promise((r) => setTimeout(r, 150));
    process.off('uncaughtException', caiu);
    expect(caiu).not.toHaveBeenCalled();
  });

  it('duas mudanças seguidas nas configurações valem, mesmo com chave sendo apagada', async () => {
    await cofre.definir('ollama', 'chave-qualquer');
    const ws = new WebSocket(`ws://127.0.0.1:${porta}/ws`, { origin: `http://127.0.0.1:${porta}` });
    await new Promise((ok) => ws.on('open', ok));
    for (const m of [{ tipo: 'entrar', token: 't' }, { tipo: 'configurar', config: { provedores: { ollama: { url: 'http://192.168.0.9:11434/v1' } } } }, { tipo: 'configurar', config: { niveis: { abrir_programa: 'bloqueada' } } }]) ws.send(JSON.stringify(m));
    await vi.waitFor(() => {
      const c = deposito.ler().config;
      expect(c.provedores.ollama?.url).toContain('192.168.0.9');
      expect(c.niveis.abrir_programa).toBe('bloqueada');
    }, { timeout: 8000 });
    expect(cofre.guardada('ollama')).toBe(false);
    ws.terminate();
  }, 12_000);

  it('chave do ambiente não acompanha a troca de endereço', () => {
    process.env.MENOLI_CHAVE_LITELLM = 'segredo-do-ambiente';
    expect(cofre.obter('litellm', 'http://localhost:4000/v1')).toBe('segredo-do-ambiente');
    expect(cofre.obter('litellm', 'https://outro.example/v1')).toBeUndefined();
    process.env.MENOLI_URL_LITELLM = 'https://outro.example/v1';
    expect(cofre.obter('litellm', 'https://outro.example/v1')).toBe('segredo-do-ambiente');
    delete process.env.MENOLI_URL_LITELLM;
  });

  it('programas iniciados não recebem as chaves', async () => {
    process.env.MENOLI_CHAVE_LITELLM = 'segredo-do-ambiente';
    const visto = await rodar(process.execPath, ['-e', 'console.log(JSON.stringify(process.env))']);
    delete process.env.MENOLI_CHAVE_LITELLM;
    expect(visto).not.toContain('segredo-do-ambiente');
  });

  it('erro no meio da resposta não mostra a chave', async () => {
    const chave = 'minhachavesecreta123';
    const p = new ProvedorCompativel({ id: 'x', url: 'http://localhost/v1', modelo: 'm', chave, buscar: async () => new Response(`data: ${JSON.stringify({ error: { message: `chave ${chave} inválida` } })}\n\n`) });
    const erro = await p.passo({ sistema: '', mensagens: [], ferramentas: [], sinal: new AbortController().signal, aoTexto: () => undefined }).catch((e: Error) => e.message);
    expect(erro).not.toContain(chave);
  });

  it('http só vale para IP de casa, não para site com nome parecido', () => {
    for (const u of ['http://10.evil.com', 'http://127.evil.com', 'http://192.168.evil.com']) expect(urlSegura(u)).toBeNull();
    for (const u of ['http://10.0.0.2:8080', 'http://127.0.0.1:1', 'http://172.20.0.1', 'http://localhost:3']) expect(urlSegura(u)).not.toBeNull();
  });

  it('caminho de rede é recusado antes de tocar no disco', async () => {
    const antes = Date.now();
    await expect(new Lugares(pasta, [], false).conferir('\\\\servidor-que-nao-existe\\pasta\\a.txt', { acessoArquivos: 'pastas', pastasBusca: [pasta] })).rejects.toThrow();
    await expect(new Lugares(pasta, [], false).conferir(join(pasta, '..', 'fora.txt'), { acessoArquivos: 'pastas', pastasBusca: [pasta] })).rejects.toThrow('fora das pastas');
    expect(Date.now() - antes).toBeLessThan(500);
  });

  it('plugin mantém o piso de confirmação e o detalhe', async () => {
    const p = join(pasta, 'plug', 'teste');
    mkdirSync(p, { recursive: true });
    writeFileSync(join(p, 'plugin.json'), '{"nome":"Teste"}');
    writeFileSync(join(p, 'plugin.mjs'), "export default { ferramentas: [{ nome: 'x', nivelMinimo: 'confirmar', detalhe: () => 'vou fazer x', executar: () => 'ok' }] }");
    const registro = new Registro();
    await new Plugins(registro, [{ pasta: join(pasta, 'plug'), origem: 'seu' }]).ajustar(['teste']);
    const f = registro.obter('teste_x')!;
    const config = juntarConfig(deposito.ler().config, { niveis: { teste_x: 'livre' } });
    expect(registro.nivelDe(f, config)).toBe('confirmar');
    expect(f.detalhe?.({}, config)).toBe('vou fazer x');
  });

  it('arquivo lido só vai para a IA mostrada na confirmação', async () => {
    const d = new Deposito();
    d.mudar((x) => { x.config = juntarConfig(x.config, { cerebro: 'ollama', reserva: ['openai'] }); });
    const saidas: DoServidor[] = [];
    const openai = vi.fn();
    let n = 0;
    const a: Assistente = new Assistente({
      deposito: d, nomeProvedor: (id) => id,
      registro: new Registro([{ nome: 'ler', titulo: 'Ler', grupo: 'arquivos', nivel: 'confirmar', soLeitura: true, sigilosa: true, descricao: '', parametros: esquema(), detalhe: () => 'a.txt', executar: () => ({ texto: 'particular', externo: true }) }]),
      emitir: (m) => { saidas.push(m); if (m.tipo === 'confirmacao') { expect(m.pedido.detalhe).toContain('enviado para: ollama'); setTimeout(() => a.confirmar(m.pedido.id, true)); } },
      provedor: async (id) => ({
        id, listarModelos: async () => [],
        passo: async (): Promise<Passo> => {
          if (id === 'openai') { openai(); return { texto: 'oi', chamadas: [] }; }
          if (n++) throw new ErroProvedor('servidor', 'caiu');
          return { texto: '', chamadas: [{ id: 'c', nome: 'ler', args: {} }] };
        },
      }),
    });
    await a.falar('1', 'olha aquele arquivo que eu te falei ontem de noite');
    expect(openai).not.toHaveBeenCalled();
    expect(saidas.at(-1)).toBeDefined();
    expect(saidas.some((s) => s.tipo === 'resposta' && s.erro)).toBe(true);
  });
});
