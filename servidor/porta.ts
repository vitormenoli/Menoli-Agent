import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { createServer, request } from 'node:http';
import { join } from 'node:path';
import { Porteiro } from './porteiro';

/**
 * A porta da rua, em um processo só dela. Roda em outro contêiner, sem internet e com a pasta dela,
 * então nem a IA nem um comando do terminal do Menoli alcançam a senha ou criam um código.
 *
 *   node dist-servidor/porta.js            abre a porta
 *   node dist-servidor/porta.js codigo     um código para entrar com outro aparelho
 *   node dist-servidor/porta.js senha      esqueci a senha: tira todos os aparelhos e cria outra
 *   node dist-servidor/porta.js aparelhos  quem está dentro
 */
const pasta = process.env.MENOLI_PORTA_DADOS || '/porta', ponte = process.env.MENOLI_PONTE || '/ponte';
const controle = join(pasta, 'controle.sock');
const endereco = (process.env.MENOLI_ENDERECO ?? '').replace(/^https?:\/\//, '').replace(/\/+$/, '');
const pedido = process.argv[2];

if (pedido) await mandar(pedido);
else await abrir();

async function mandar(o: string): Promise<void> {
  if (!['codigo', 'senha', 'aparelhos'].includes(o)) { console.error('Use: codigo, senha ou aparelhos.'); process.exit(2); }
  const texto = await new Promise<string>((ok, nao) => {
    request({ socketPath: controle, path: `/${o}`, method: 'POST' }, (r) => { let t = ''; r.on('data', (b) => { t += String(b); }).on('end', () => ok(t)); }).on('error', nao).end();
  }).catch(() => { console.error('A porta ainda não está aberta. Espere um pouco e tente de novo.'); process.exit(1); });
  console.log(texto);
}

async function abrir(): Promise<void> {
  mkdirSync(pasta, { recursive: true, mode: 0o700 });
  const ler = (): { porta: number; token: string; nome: string } => JSON.parse(readFileSync(join(ponte, 'ficha.json'), 'utf8')) as never;
  const p = new Porteiro({
    arquivo: join(pasta, 'porta.json'), atras: process.env.MENOLI_ATRAS === '1',
    dentro: () => ({ ...ler(), socket: join(ponte, 'menoli.sock') }),
    nome: () => { try { return ler().nome; } catch { return 'Menoli'; } },
  });
  const convite = (): string => {
    const codigo = p.criarCodigo();
    return `\n  Abra:    ${endereco ? `https://${endereco}/#c=${codigo}` : 'o endereço deste servidor, com https:// na frente'}\n  Código:  ${codigo}\n\n  Ele vale 15 minutos e uma vez só.${p.temDono ? '' : ' Você cria a sua senha na primeira entrada.'}\n`;
  };
  rmSync(controle, { force: true });
  const c = createServer((q, r) => {
    r.setHeader('content-type', 'text/plain; charset=utf-8');
    if (q.url === '/codigo') return void r.end(convite());
    if (q.url === '/senha') { p.recomecar(); return void r.end(`\n  Tirei a senha e todos os aparelhos. A memória e os arquivos continuam lá.\n${convite()}`); }
    const a = p.aparelhos();
    r.end(a.length ? a.map((x) => `  ${x.nome}, visto em ${new Date(x.visto).toLocaleString('pt-BR')}`).join('\n') : '  Ninguém entrou ainda.');
  });
  await new Promise<void>((ok, nao) => { c.once('error', nao); c.listen(controle, ok); });
  if (existsSync(controle)) chmodSync(controle, 0o600);
  const porta = await p.abrir(Number(process.env.MENOLI_PORTA) || 8080);
  console.log(`A porta está aberta na ${porta}.${p.temDono ? '' : ' Ninguém entrou ainda: peça o código com "menoli codigo".'}`);
  for (const s of ['SIGINT', 'SIGTERM'] as const) process.on(s, () => { c.close(); void p.fechar().finally(() => process.exit(0)); });
}
