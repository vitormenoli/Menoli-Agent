// O Menoli do PC de verdade, com janelas de mentira, para o celular simulado conectar e mandar nele.
// É usado por celular/apoio.mjs, que monta este arquivo antes.
import { mkdirSync, mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import WebSocket from 'ws';
import type { DoCliente, DoServidor, Retrato } from '../nucleo/protocolo';
import { Aplicativo } from '../servidor/aplicativo';
import { DepositoEmArquivo } from '../servidor/armazenamento';
import { Cofre } from '../servidor/cofre';
import { PcDeVerdade } from '../servidor/ferramentas/computador';
import { Lugares } from '../servidor/lugares';

export async function pcDeTeste() {
  const pasta = realpathSync.native(mkdtempSync(join(tmpdir(), 'menoli-pc-')));
  mkdirSync(join(pasta, 'web'));
  const abertos: string[] = [], fechados: string[] = [];
  class Pc extends PcDeVerdade { override async abrirPrograma(n: string): Promise<string> { abertos.push(n.toLowerCase()); return n; } }
  const discord = { id: '1', pid: 1, processo: 'Discord', nome: 'Discord', titulo: 'Discord', minimizada: false, protegida: false };
  const janelas = { listar: async () => [discord], fechar: async (l: Array<{ processo: string }>) => { fechados.push(...l.map((j) => j.processo.toLowerCase())); return []; } } as never;
  const deposito = new DepositoEmArquivo(join(pasta, 'dados.json'));
  // "Permitir tudo" ligado no PC: o celular tem que perguntar mesmo assim.
  deposito.mudar((d) => { d.config.cerebro = 'comandos'; d.config.primeiraVez = false; d.config.autonomo = 'tudo'; });
  const cofre = new Cofre(join(pasta, 'chaves'));
  await cofre.abrir();
  const app = new Aplicativo({
    jogoAberto: () => false, areaDeCopia: { vigia: () => ({ existe: false, ligar() {}, fechar() {} }), copiar: async () => undefined },
    deposito, cofre, token: 't', versao: 'teste', pastaDados: pasta, pastaWeb: join(pasta, 'web'), pastasPlugins: [], pc: new Pc(), janelas, lugares: new Lugares(pasta, [], false), ondeDoElo: '127.0.0.1',
  });
  const porta = await app.iniciar(0);
  let retrato: Retrato | null = null;
  const ws = new WebSocket(`ws://127.0.0.1:${porta}/ws`, { origin: `http://127.0.0.1:${porta}` });
  const clicar = (m: DoCliente) => ws.send(JSON.stringify(m));
  ws.on('message', (t) => { const m = JSON.parse(String(t)) as DoServidor; if (m.tipo === 'retrato') retrato = m.retrato; });
  await new Promise((ok) => ws.on('open', ok));
  clicar({ tipo: 'entrar', token: 't' });
  return {
    abertos, fechados,
    elo: () => retrato?.elo ?? null,
    comecar: () => clicar({ tipo: 'elo', fazer: 'comecar' }),
    aceitar: () => clicar({ tipo: 'elo', fazer: 'aceitar' }),
    async fechar() { ws.close(); await app.fechar(); rmSync(pasta, { recursive: true, force: true, maxRetries: 5 }); },
  };
}
