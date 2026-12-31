import { createHash } from 'node:crypto';
import { mkdtempSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import documento from '../public/conector.json';
import { cadastrar, descobrir, DOCUMENTO, enderecoDaVolta, lerDesafio, lerVolta, montarIda, PORTAS_DO_DOCUMENTO, type Servico } from '../nucleo/conectores/conta';
import { Deposito } from '../nucleo/deposito';
import { Registro } from '../nucleo/ferramentas/registro';
import { Aplicativo } from '../servidor/aplicativo';
import { DepositoEmArquivo } from '../servidor/armazenamento';
import { Cofre } from '../servidor/cofre';
import { Conectores, paginaDaVolta } from '../servidor/conectores';
// @ts-expect-error é um programa solto, sem tipos
import { criar } from './conectorDeMentira.mjs';

let pasta: string;
let fechar: Array<() => unknown>;
beforeEach(() => { pasta = mkdtempSync(join(tmpdir(), 'menoli-conta-')); fechar = []; });
afterEach(async () => { for (const f of fechar.reverse()) await f(); await vi.waitFor(() => rm(pasta, { recursive: true, force: true }), 5000); });
const espera = async (certo: () => unknown, ms = 15_000) => { const fim = Date.now() + ms; while (!certo()) { if (Date.now() > fim) throw new Error('não aconteceu'); await new Promise((ok) => setTimeout(ok, 10)); } };
const sinal = () => AbortSignal.timeout(10_000);

/** Um conector e o serviço de login dele, no mesmo endereço. */
async function servico(o: { metadados?: Record<string, unknown>; dura?: number; escopoDaAcao?: string } = {}) {
  const s = criar('nova') as { responder(m: unknown): Promise<object | undefined> };
  const estado = { valem: new Map<string, string>(), renovar: '', codigos: new Map<string, { desafio: string; volta: string; escopo: string }>(), trocas: [] as URLSearchParams[], saiu: [] as string[], cadastros: [] as Array<Record<string, unknown>>, n: 0, dura: o.dura ?? 3600, cortou: false, escopoDaAcao: o.escopoDaAcao, demora: 0, fora: false };
  let base = '';
  const http: Server = createServer((req, res) => {
    let t = '';
    req.on('data', (d: Buffer) => { t += d.toString(); }).on('end', async () => {
      const u = new URL(req.url!, base);
      const json = (v: unknown, status = 200) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(v)); };
      if (u.pathname === '/quem') return json({ resource: `${base}/mcp`, authorization_servers: [`${base}/login`], scopes_supported: ['notas'] });
      if (u.pathname === '/.well-known/oauth-authorization-server/login') return json({ issuer: `${base}/login`, authorization_endpoint: `${base}/login/entrar`, token_endpoint: `${base}/troca`, registration_endpoint: `${base}/cadastro`, revocation_endpoint: `${base}/sair`, code_challenge_methods_supported: ['S256'], authorization_response_iss_parameter_supported: true, scopes_supported: ['notas', 'offline_access'], ...o.metadados });
      if (u.pathname === '/cadastro') { estado.cadastros.push(JSON.parse(t) as Record<string, unknown>); return json({ client_id: `app${estado.cadastros.length}` }, 201); }
      if (u.pathname === '/sair') { estado.saiu.push(new URLSearchParams(t).get('token')!); return json({}); }
      if (u.pathname === '/troca') {
        if (estado.demora) await new Promise((ok) => setTimeout(ok, estado.demora));
        const q = new URLSearchParams(t);
        estado.trocas.push(q);
        if (estado.fora) return json({ error: 'temporarily_unavailable' }, 503);
        const c = estado.codigos.get(q.get('code') ?? '');
        const certo = q.get('grant_type') === 'refresh_token' ? q.get('refresh_token') === estado.renovar && !estado.cortou : c && createHash('sha256').update(q.get('code_verifier')!).digest('base64url') === c.desafio && c.volta === q.get('redirect_uri');
        if (!certo || q.get('resource') !== `${base}/mcp`) return json({ error: 'invalid_grant' }, 400);
        estado.codigos.delete(q.get('code') ?? '');
        const n = ++estado.n;
        estado.valem.set(`t${n}`, c?.escopo ?? 'notas');
        estado.renovar = `r${n}`;
        return json({ access_token: `t${n}`, token_type: 'bearer', expires_in: estado.dura, refresh_token: `r${n}`, ...(c ? { scope: c.escopo } : {}) });
      }
      if (u.pathname !== '/mcp') return json({}, 404);
      const escopo = estado.valem.get(req.headers.authorization?.replace('Bearer ', '') ?? '');
      if (escopo === undefined) { res.writeHead(401, { 'www-authenticate': `Bearer resource_metadata="${base}/quem", scope="notas"` }); return void res.end(); }
      const corpo = JSON.parse(t) as { method?: string };
      if (corpo.method === 'tools/call' && estado.escopoDaAcao && !escopo.split(' ').includes(estado.escopoDaAcao)) { res.writeHead(403, { 'www-authenticate': `Bearer error="insufficient_scope", scope="${estado.escopoDaAcao}", resource_metadata="${base}/quem"` }); return void res.end(); }
      const r = await s.responder(corpo);
      if (!r) { res.writeHead(202); return void res.end(); }
      return json(r);
    });
  });
  await new Promise<void>((ok) => http.listen(0, '127.0.0.1', ok));
  fechar.push(() => new Promise<void>((ok) => { http.close(() => ok()); http.closeAllConnections(); }));
  base = `http://127.0.0.1:${(http.address() as AddressInfo).port}`;
  /** O que a pessoa faz no navegador: autoriza, e o serviço devolve o código. */
  const autorizar = (endereco: string): URLSearchParams => {
    const q = new URL(endereco).searchParams;
    const codigo = `c${estado.codigos.size + estado.n + 1}`;
    estado.codigos.set(codigo, { desafio: q.get('code_challenge')!, volta: q.get('redirect_uri')!, escopo: q.get('scope') ?? '' });
    return new URLSearchParams({ code: codigo, state: q.get('state')!, iss: `${base}/login` });
  };
  return { base, url: `${base}/mcp`, estado, autorizar };
}

function montar(porta = 4999) {
  const abriu: string[] = [];
  const cofre = new Cofre(join(pasta, 'chaves'));
  const registro = new Registro([]);
  const c: Conectores = new Conectores({ deposito: new Deposito(), registro, cofre, pasta, versao: '9', mudou: () => undefined, avisar: () => undefined, imagem: async () => ({}) as never, abrirNavegador: async (u) => { abriu.push(u); }, porta: () => porta });
  fechar.push(() => c.fechar());
  const de = (id = 'teste') => c.estado()[id]!;
  const usar = (texto: string) => registro.todas().find((f) => f.nome === 'mcp_teste_criar_nota')!.executar({ dados: JSON.stringify({ texto }) }, { sinal: sinal() } as never);
  return {
    c, abriu, cofre, de, usar, registro,
    async com(url: string) { await c.adicionar('Teste', { tipo: 'endereco', url, cabecalhos: {} }); await espera(() => ['aberto', 'erro', 'entrar'].includes(de().situacao)); return de(); },
    async entrar(s: Awaited<ReturnType<typeof servico>>) { await c.entrar('teste'); const r = await c.volta(s.autorizar(abriu.at(-1)!)); await espera(() => de().situacao !== 'abrindo'); return r; },
  };
}
const guardada = (t: ReturnType<typeof montar>) => JSON.parse(t.cofre.obter('conta-do-conector:teste', '') ?? 'null') as { cadastro: { id: string }; acesso?: { token: string; renovar: string; vence: number } } | null;

describe('entrar com a conta', () => {
  it('do clique até usar: descobre o login, prova quem pediu e guarda o acesso só no cofre', async () => {
    const s = await servico();
    const t = montar();
    expect(await t.com(s.url)).toMatchObject({ situacao: 'entrar', campos: [] });
    await t.c.entrar('teste');
    expect(t.de().conta).toBe('esperando');
    const q = new URL(t.abriu[0]!).searchParams;
    expect(Object.fromEntries(q)).toMatchObject({ response_type: 'code', client_id: 'app1', redirect_uri: 'http://127.0.0.1:4999/conector/volta', code_challenge_method: 'S256', resource: s.url, scope: 'notas offline_access', prompt: 'consent' });
    expect(s.estado.cadastros[0]).toMatchObject({ client_name: 'Menoli', application_type: 'native', token_endpoint_auth_method: 'none', redirect_uris: ['http://127.0.0.1:4999/conector/volta'] });
    const volta = s.autorizar(t.abriu[0]!);
    expect(await t.c.volta(volta)).toMatchObject({ certo: true });
    await espera(() => t.de().situacao === 'aberto');
    expect(t.de()).toMatchObject({ conta: 'dentro', campos: [] });
    expect(await t.usar('oi')).toMatchObject({ texto: expect.stringContaining('Criei: oi') as string });
    expect(JSON.stringify(t.c.estado())).not.toMatch(/t1|r1/);
    // O mesmo endereço de volta não entra duas vezes.
    expect(await t.c.volta(volta)).toMatchObject({ certo: false, texto: expect.stringMatching(/não vale mais/) as string });
    expect(s.estado.trocas).toHaveLength(1);
  });

  it('o acesso vencido se renova uma vez só, mesmo com dois pedidos juntos', async () => {
    const s = await servico();
    const t = montar();
    await t.com(s.url);
    // Este já nasce para vencer em 30 segundos, então o primeiro uso renova.
    s.estado.dura = 30;
    await t.entrar(s);
    s.estado.dura = 3600;
    s.estado.demora = 60;
    const antes = s.estado.trocas.length;
    await Promise.all([t.usar('a'), t.usar('b')]);
    expect(s.estado.trocas.length - antes).toBe(1);
    expect(guardada(t)!.acesso).toMatchObject({ token: `t${s.estado.n}`, renovar: `r${s.estado.n}` });
  });

  it('acesso cortado no serviço: tenta renovar, e se não der pede para entrar de novo', async () => {
    const s = await servico();
    const t = montar();
    await t.com(s.url);
    await t.entrar(s);
    s.estado.valem.clear();
    expect(await t.usar('depois')).toMatchObject({ texto: expect.stringContaining('Criei: depois') as string });
    // O serviço fora do ar não joga fora o login.
    s.estado.valem.clear();
    s.estado.fora = true;
    await expect(t.usar('x')).rejects.toThrow(/problema/);
    expect(guardada(t)!.acesso).toBeTruthy();
    s.estado.fora = false;
    s.estado.cortou = true;
    await expect(t.usar('y')).rejects.toThrow(/identifique|de novo/);
    expect(t.de()).toMatchObject({ situacao: 'entrar' });
    expect(t.de().conta).toBeUndefined();
    // O cadastro continua valendo.
    expect(guardada(t)).toMatchObject({ cadastro: { id: 'app1' } });
    s.estado.cortou = false;
    await t.entrar(s);
    expect(s.estado.cadastros).toHaveLength(1);
    expect(t.de().situacao).toBe('aberto');
  });

  it('uma ação que precisa de mais permissão pede para entrar de novo, sem perder a de antes', async () => {
    const s = await servico({ escopoDaAcao: 'escrever' });
    const t = montar();
    await t.com(s.url);
    await t.entrar(s);
    await expect(t.usar('x')).rejects.toThrow(/mais uma permissão/);
    await t.entrar(s);
    expect(new URL(t.abriu.at(-1)!).searchParams.get('scope')!.split(' ').sort()).toEqual(['escrever', 'notas', 'offline_access']);
    expect(await t.usar('agora')).toMatchObject({ texto: expect.stringContaining('Criei: agora') as string });
  });

  it('recusa a volta de outro serviço, de outro número e de quem não autorizou', async () => {
    const s = await servico();
    const t = montar();
    await t.com(s.url);
    const com = async (muda: (q: URLSearchParams) => void) => { await t.c.entrar('teste'); const q = s.autorizar(t.abriu.at(-1)!); muda(q); return (await t.c.volta(q)).texto; };
    expect(await com((q) => q.set('iss', 'https://outro.com'))).toMatch(/outro serviço/);
    expect(await com((q) => q.delete('iss'))).toMatch(/outro serviço/);
    expect(await com((q) => q.set('state', 'x'))).toMatch(/não vale mais/);
    expect(await com((q) => { q.delete('code'); q.set('error', 'access_denied'); })).toMatch(/não autorizou/);
    expect(await com((q) => { q.delete('code'); q.set('error', '<b>x</b>'); })).not.toMatch(/<b>/);
    expect(s.estado.trocas).toHaveLength(0);
    expect(guardada(t)?.acesso).toBeUndefined();
  });

  it('sair e apagar esquecem o acesso e avisam o serviço', async () => {
    const s = await servico();
    const t = montar();
    await t.com(s.url);
    await t.entrar(s);
    await t.c.sair('teste');
    await espera(() => s.estado.saiu.length === 2 && t.de().situacao === 'entrar');
    expect(s.estado.saiu).toEqual(['r1', 't1']);
    expect(t.de().conta).toBeUndefined();
    await t.entrar(s);
    await t.c.apagar('teste');
    expect(guardada(t)).toBeNull();
    await espera(() => s.estado.saiu.length === 4);
  });

  it('também dá para usar uma chave, e ela vale no lugar da conta', async () => {
    const s = await servico();
    const t = montar();
    await t.com(s.url);
    s.estado.valem.set('minha', 'notas');
    await t.c.valores('teste', { Authorization: 'minha' });
    await espera(() => t.de().situacao === 'aberto');
    expect(t.de()).toMatchObject({ campos: ['Authorization'] });
    expect(t.de().conta).toBeUndefined();
  });
});

describe('como o serviço conhece o Menoli', () => {
  const s = (extra: Partial<Servico> = {}): Servico => ({ emissor: 'https://a.com', recurso: 'https://a.com/mcp', autorizar: 'https://a.com/e', troca: 'https://a.com/t', cadastrar: 'https://a.com/c', documento: true, emissorNaVolta: false, jeitos: [], renova: false, ...extra });
  const buscar = (async () => Response.json({ client_id: 'feito', client_secret: 's', client_secret_expires_at: 0 })) as unknown as typeof fetch;

  it('usa o documento do site quando a porta está nele, e o cadastro quando não está ou não foi aceito', async () => {
    expect(documento.client_id).toBe(DOCUMENTO);
    expect(documento.redirect_uris).toEqual(PORTAS_DO_DOCUMENTO.map(enderecoDaVolta));
    expect(await cadastrar(s(), enderecoDaVolta(4720), { buscar, sinal: sinal() })).toMatchObject({ id: DOCUMENTO, jeito: 'none' });
    expect(await cadastrar(s(), enderecoDaVolta(5000), { buscar, sinal: sinal() })).toMatchObject({ id: 'feito', segredo: 's', jeito: 'client_secret_post' });
    expect(await cadastrar(s(), enderecoDaVolta(4720), { buscar, sinal: sinal(), semDocumento: true })).toMatchObject({ id: 'feito' });
    const sem = s({ documento: false });
    delete sem.cadastrar;
    await expect(cadastrar(sem, enderecoDaVolta(4720), { buscar, sinal: sinal() })).rejects.toThrow(/uma chave/);
  });

  it('sem permissões listadas, não inventa nenhuma', async () => {
    const ida = await montarIda(s({ renova: true }), { id: 'x', jeito: 'none', volta: enderecoDaVolta(4720) });
    expect(new URL(ida.endereco).searchParams.has('scope')).toBe(false);
    expect(ida.estado).not.toBe((await montarIda(s(), { id: 'x', jeito: 'none', volta: enderecoDaVolta(4720) })).estado);
  });

  it('a resposta sem emissor só passa quando o serviço não promete mandar', () => {
    const q = new URLSearchParams({ code: 'c' });
    expect(lerVolta(q, s())).toBe('c');
    expect(() => lerVolta(q, s({ emissorNaVolta: true }))).toThrow(/outro serviço/);
  });
});

describe('descobrir o login', () => {
  const login = (extra: Record<string, unknown> = {}) => ({ issuer: 'https://login.com', authorization_endpoint: 'https://login.com/e', token_endpoint: 'https://login.com/t', code_challenge_methods_supported: ['S256'], ...extra });
  const rede = (paginas: Record<string, unknown>) => {
    const vistos: string[] = [];
    const buscar = (async (u: string) => { vistos.push(u); const p = paginas[u]; return typeof p === 'string' ? new Response(null, { status: 302, headers: { location: p } }) : p ? Response.json(p) : new Response('', { status: 404 }); }) as unknown as typeof fetch;
    return { vistos, achar: (desafio = '') => descobrir({ url: 'https://a.com/x/mcp', desafio, buscar, sinal: sinal() }) };
  };
  const quem = 'https://a.com/.well-known/oauth-protected-resource/x/mcp';
  const onde = 'https://login.com/.well-known/oauth-authorization-server';

  it('lê o desafio com aspas, vírgulas e outros jeitos de entrar no meio', () => {
    expect(lerDesafio('Basic realm="a, b", Bearer error="invalid_token", resource_metadata="https://a.com/q", scope="ler escrever"')).toEqual({ metadados: 'https://a.com/q', escopo: 'ler escrever', erro: 'invalid_token' });
    expect(lerDesafio('Basic realm="x"')).toEqual({});
  });

  it('acha pelo caminho, pela raiz e no próprio endereço, como faziam os antigos', async () => {
    expect(await rede({ [quem]: { resource: 'https://a.com/x', authorization_servers: ['https://login.com'], scopes_supported: ['b'] }, [onde]: login() }).achar()).toMatchObject({ emissor: 'https://login.com', recurso: 'https://a.com/x', escopo: 'b' });
    expect(await rede({ 'https://a.com/.well-known/oauth-protected-resource': { resource: 'https://a.com', authorization_servers: ['https://login.com/'] }, 'https://login.com/.well-known/openid-configuration': login() }).achar('Bearer scope="c"')).toMatchObject({ escopo: 'c' });
    expect(await rede({ 'https://a.com/.well-known/oauth-authorization-server': login({ issuer: 'https://a.com' }) }).achar()).toMatchObject({ emissor: 'https://a.com', recurso: 'https://a.com/x/mcp' });
  });

  it.each([
    ['sem PKCE', { [quem]: { authorization_servers: ['https://login.com'] }, [onde]: login({ code_challenge_methods_supported: ['plain'] }) }, /PKCE/],
    ['documento de outro', { [quem]: { authorization_servers: ['https://login.com'] }, [onde]: login({ issuer: 'https://falso.com' }) }, /não aceita entrar/],
    ['login de outro conector', { [quem]: { resource: 'https://b.com/mcp', authorization_servers: ['https://login.com'] } }, /outro endereço/],
    ['rede de casa', { [quem]: { authorization_servers: ['https://192.168.0.1'] } }, /não é seguro/],
    ['este PC', { [quem]: { authorization_servers: ['https://login.com'] }, [onde]: login({ token_endpoint: 'http://localhost:4720/api/falar' }) }, /não é seguro/],
    ['desvio para a rede de casa', { [quem]: 'https://roteador/' }, /não é seguro/],
    ['sem nada', {}, /não aceita entrar/],
  ])('para quando não dá para confiar: %s', async (_, paginas, erro) => {
    const r = rede(paginas);
    await expect(r.achar()).rejects.toThrow(erro);
    expect(r.vistos.every((u) => /^https:\/\/(?:a|login)\.com\//.test(u))).toBe(true);
  });
});

describe('a volta do navegador, no aplicativo', () => {
  it('não precisa do token, não aceita número inventado e não vira página de ninguém', async () => {
    const app = new Aplicativo({ deposito: new DepositoEmArquivo(join(pasta, 'dados.json')), cofre: new Cofre(join(pasta, 'chaves')), token: 't', versao: '0', pastaDados: pasta, pastaWeb: join(pasta, 'web'), pastasPlugins: [] });
    const porta = await app.iniciar(0);
    fechar.push(() => app.fechar());
    const r = await fetch(`http://127.0.0.1:${porta}/conector/volta?code=a&state=b`);
    expect(r.status).toBe(400);
    expect(r.headers.get('content-security-policy')).toContain("default-src 'self'");
    expect(await r.text()).toMatch(/não vale mais/);
    expect(paginaDaVolta({ certo: true, texto: 'O <script>x</script> & "y"' })).not.toMatch(/<script>|"y"/);
  });
});
