import { readFileSync, rmSync, writeSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Aplicativo } from './aplicativo';
import { DepositoEmArquivo, gravarSeguro } from './armazenamento';
import { PASTA_DADOS, PASTA_PLUGINS, prepararPastas } from './caminhos';
import { Cofre } from './cofre';
import { ComandoNoPc } from './comandoNoPc';
import { ComandoNoUnix } from './comandoNoUnix';
import { semConversa } from '../nucleo/erro';
import { RESPOSTAS_DA_MINHA_JANELA, type AcaoDaMinhaJanela, type RespostaDaMinhaJanela } from '../nucleo/minhaJanela';
import type { ConfigTeclas } from '../nucleo/teclas';
import type { ParaAvisar } from '../nucleo/avisos';
import { novoToken } from './seguranca';

// Um erro que derruba o servidor ainda deixa uma linha no registro, sem nada da conversa.
process.on('uncaughtExceptionMonitor', (e) => { try { writeSync(2, `[queda] ${semConversa(e)}\n`); } catch { /* sem saída de erro */ } });

const raiz = join(dirname(fileURLToPath(import.meta.url)), '..');
const versao = (JSON.parse(readFileSync(join(raiz, 'package.json'), 'utf8')) as { version: string }).version;

/** O pai é o terminal ("npm start") ou o aplicativo de janela. */
const janela = (process as NodeJS.Process & { parentPort?: { postMessage(m: unknown): void; on(e: 'message', f: (m: { data: unknown }) => void): void } }).parentPort;
const aoPai = (m: unknown): void => { if (janela) janela.postMessage(m); else process.send?.(m); };

prepararPastas();
const sessao = join(PASTA_DADOS, 'sessao.json');
// Dois servidores nos mesmos dados apagariam as mudanças um do outro.
try {
  const s = JSON.parse(readFileSync(sessao, 'utf8')) as { porta: number; token: string };
  const r = await fetch(`http://127.0.0.1:${s.porta}/api/saude`, { headers: { authorization: `Bearer ${s.token}` }, signal: AbortSignal.timeout(1500) });
  if (r.ok) {
    console.error('\n  O assistente já está aberto com estes dados.\n');
    aoPai({ tipo: 'erro', texto: 'O assistente já está aberto no navegador. Feche a janela do terminal dele e abra o aplicativo de novo.' });
    await new Promise((ok) => setTimeout(ok, 200));
    process.exit(1);
  }
} catch { /* não tem outro rodando */ }
const deposito = new DepositoEmArquivo(join(PASTA_DADOS, 'dados.json'));
// No servidor existe uma pasta só para o trabalho dele, e ela já vem liberada.
if (process.env.MENOLI_PONTE && !deposito.ler().config.pastasBusca.length) deposito.mudar((d) => { d.config.pastasBusca = [homedir()]; });
const cofre = new Cofre(join(PASTA_DADOS, 'chaves'));
await cofre.abrir();

const fotos = new Map<number, () => void>();
let foto = 0;
/** Sem resposta do aplicativo a tempo, a foto sai do mesmo jeito: a janelinha só ficaria na imagem. */
const semMini = (sim: boolean): Promise<void> => {
  if (!sim) { aoPai({ tipo: 'foto', sim }); return Promise.resolve(); }
  const n = ++foto;
  return new Promise((ok) => {
    const pronto = () => { clearTimeout(prazo); fotos.delete(n); ok(); };
    const prazo = setTimeout(pronto, 500);
    fotos.set(n, pronto);
    aoPai({ tipo: 'foto', sim, n });
  });
};
const copias = new Map<number, (sim: boolean) => void>();
let copia = 0;
/** Quem fala com a área de transferência é o aplicativo. */
const copiarImagem = (caminho: string): Promise<boolean> => new Promise((ok) => {
  const n = ++copia;
  const pronto = (sim: boolean) => { clearTimeout(prazo); copias.delete(n); ok(sim); };
  const prazo = setTimeout(() => pronto(false), 5000);
  copias.set(n, pronto);
  aoPai({ tipo: 'copiar-imagem', n, m: caminho });
});
const lidas = new Map<number, (png: Uint8Array | null) => void>();
let lida = 0;
const lerImagemCopiada = (): Promise<Uint8Array | null> => new Promise((ok) => {
  const n = ++lida;
  const pronto = (png: Uint8Array | null) => { clearTimeout(prazo); lidas.delete(n); ok(png); };
  const prazo = setTimeout(() => pronto(null), 5000);
  lidas.set(n, pronto);
  aoPai({ tipo: 'ler-imagem', n });
});
const mexidas = new Map<number, (r: RespostaDaMinhaJanela) => void>();
let mexida = 0;
/** A janela do Menoli é do aplicativo: só ele a acha quando ela está pequena ou na bandeja. */
const minhaJanela = (acao: AcaoDaMinhaJanela): Promise<RespostaDaMinhaJanela> => new Promise((ok) => {
  const n = ++mexida;
  const pronto = (r: RespostaDaMinhaJanela) => { clearTimeout(prazo); mexidas.delete(n); ok(r); };
  const prazo = setTimeout(() => pronto('falhou'), 5000);
  mexidas.set(n, pronto);
  aoPai({ tipo: 'minha-janela', n, m: acao });
});
const livres = new Map<number, (sim: boolean) => void>();
let livre = 0;
/** Os atalhos do computador inteiro e a barra rápida são do aplicativo. */
const teclas = {
  valer: (m: ConfigTeclas) => aoPai({ tipo: 'teclas', m }),
  barra: () => aoPai({ tipo: 'barra' }),
  livres: (m: string): Promise<boolean> => new Promise((ok) => {
    const n = ++livre;
    const pronto = (sim: boolean) => { clearTimeout(prazo); livres.delete(n); ok(sim); };
    const prazo = setTimeout(() => pronto(false), 5000);
    livres.set(n, pronto);
    aoPai({ tipo: 'teclas-livres', n, m });
  }),
};
const notificar = (m: ParaAvisar): void => aoPai({ tipo: 'notificar', m });
const pdfs = new Map<number, (pdf: Uint8Array | null) => void>();
let pdf = 0;
/** Quem transforma a página em PDF é o aplicativo, que já tem o navegador. */
const imprimir = (html: string): Promise<Uint8Array | null> => new Promise((ok) => {
  const n = ++pdf;
  const pronto = (r: Uint8Array | null) => { clearTimeout(prazo); pdfs.delete(n); ok(r); };
  const prazo = setTimeout(() => pronto(null), 35_000);
  pdfs.set(n, pronto);
  aoPai({ tipo: 'pdf', n, m: html });
});
const origemDev = process.env.MENOLI_ORIGEM_DEV;
/** A pasta que ele divide com a porta da rua (`porta.ts`), quando mora em um servidor. */
const ponte = process.env.MENOLI_PONTE;
const token = novoToken();
// No aplicativo, este processo é o próprio Menoli.exe. Pelo "npm start", é o node.
const teste = process.env.MENOLI_TESTE === '1';
/** Só nos testes do pacote: um GitHub de mentira, neste PC, para atualizar de verdade sem publicar nada. */
const deMentira = teste && /^http:\/\/127\.0\.0\.1:\d+$/.test(process.env.MENOLI_GITHUB ?? '') ? process.env.MENOLI_GITHUB! : null;
const jeito = process.env.MENOLI_ATUALIZA === 'reabre' || process.env.MENOLI_ATUALIZA === 'abre' ? process.env.MENOLI_ATUALIZA : null;
const comando = new (process.platform === 'win32' ? ComandoNoPc : ComandoNoUnix)({ pastaDados: PASTA_DADOS, programa: process.execPath, cli: join(raiz, 'dist-app', 'cli.cjs') });
try { comando.ajustar(); } catch (e) { console.error('[comando] Não consegui atualizar o comando menoli:', e instanceof Error ? e.message : 'erro'); }
const app = new Aplicativo({
  ...(ponte ? {} : { comando }), ...(teste ? {} : { olharVersao: true as const }),
  ...(deMentira ? { pegarVersao: async (_url: string, signal: AbortSignal) => (await fetch(`${deMentira}/ultima`, { signal })).json() } : {}),
  ...(janela && jeito ? { atualizar: {
    jeito, instalar: (arquivo: string) => aoPai({ tipo: 'instalar', m: arquivo }),
    ...(deMentira ? { buscar: (url: string, signal: AbortSignal) => fetch(url.replace('https://github.com', deMentira), { signal }), confiavel: (url: string) => url.startsWith(`${deMentira}/`) } : {}),
  } } : {}),
  deposito, cofre, token, versao, pastaDados: PASTA_DADOS, pastaWeb: join(raiz, 'dist'),
  pastasPlugins: [{ pasta: PASTA_PLUGINS, origem: 'seu' }, { pasta: join(raiz, 'plugins'), origem: 'exemplo' }],
  ...(ponte ? { nuvem: true as const } : {}), ...(origemDev ? { origemDev } : {}), ...(janela ? { semMini, copiarImagem, lerImagemCopiada, minhaJanela, imprimir, teclas, notificar } : {}),
  ...(janela ? { navegador: (m: unknown) => aoPai({ tipo: 'navegador', m }), paginas: (m: unknown) => aoPai({ tipo: 'pagina', m }) } : {}),
  ...(janela && process.platform === 'win32' ? { gravador: (m: unknown) => aoPai({ tipo: 'gravador', m }), maozinha: (m: unknown) => aoPai({ tipo: 'maozinha', m }), camera: { mandar: (m: unknown) => aoPai({ tipo: 'mao', m }), foto: (m: unknown) => aoPai({ tipo: 'webcam', m }) } } : {}),
});
const porta = await app.iniciar(Number(process.env.MENOLI_PORTA) || 4720);
// O token fica depois do #, que o navegador nunca manda pela rede. Este arquivo deixa o "npm start" reabrir a janela.
const url = `${origemDev ?? `http://127.0.0.1:${porta}`}/#t=${token}`;
gravarSeguro(sessao, JSON.stringify({ porta, token, url, pid: process.pid }));
if (ponte) {
  await app.atenderEm(join(ponte, 'menoli.sock'));
  gravarSeguro(join(ponte, 'ficha.json'), JSON.stringify({ porta, token, nome: deposito.ler().config.nome }));
  console.log(`\n  ${deposito.ler().config.nome} está no ar, e só a porta com senha chega até aqui.\n`);
} else console.log(`\n  ${deposito.ler().config.nome} está no ar, só neste PC.\n\n  Abra: ${url}\n\n  Para desligar: Ctrl+C\n`);
aoPai({ tipo: 'pronto', url });
teclas.valer(deposito.ler().config.teclas);
// Um pedido comprido não pode morrer porque o PC dormiu no meio.
let acordado = false;
if (janela) setInterval(() => { if (app.trabalhando !== acordado) aoPai({ tipo: 'acordado', sim: (acordado = !acordado) }); }, 15_000).unref();

let saindo = false;
const sair = () => {
  if (saindo) return;
  saindo = true;
  try { if ((JSON.parse(readFileSync(sessao, 'utf8')) as { token: string }).token === token) rmSync(sessao); } catch { /* já não existe */ }
  void app.fechar().finally(() => process.exit(0));
};
process.on('SIGINT', sair);
process.on('SIGTERM', sair);
process.on('disconnect', sair);
janela?.on('message', (m) => {
  const d = m.data as { tipo?: string; n?: number; m?: unknown; sim?: boolean } | null;
  if (d?.tipo === 'sair') sair();
  else if (d?.tipo === 'voltou') app.voltou();
  else if (d?.tipo === 'teclas-valendo') app.dasTeclas(d.m);
  else if (d?.tipo === 'teclas-livres') livres.get(d.n ?? 0)?.(d.sim === true);
  else if (d?.tipo === 'mao') app.daCamera(d.m);
  else if (d?.tipo === 'webcam') app.daWebcam(d.m);
  else if (d?.tipo === 'maozinha') app.daMaozinha(d.m);
  else if (d?.tipo === 'navegador') app.doNavegador(d.m);
  else if (d?.tipo === 'pagina') app.daPagina(d.m);
  else if (d?.tipo === 'gravador') app.doGravador(d.m);
  else if (d?.tipo === 'imagem-copiada') copias.get(d.n ?? 0)?.(d.sim === true);
  else if (d?.tipo === 'imagem-lida') lidas.get(d.n ?? 0)?.(d.m instanceof Uint8Array ? d.m : null);
  else if (d?.tipo === 'mexi-na-janela') mexidas.get(d.n ?? 0)?.(RESPOSTAS_DA_MINHA_JANELA.find((r) => r === d.m) ?? 'falhou');
  else if (d?.tipo === 'pdf-pronto') pdfs.get(d.n ?? 0)?.(d.m instanceof Uint8Array ? d.m : null);
  else if (d?.tipo === 'foto-pronta') fotos.get(d.n ?? 0)?.();
});
