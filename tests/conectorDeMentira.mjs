// Um servidor MCP de mentira, para os testes. `nova` fala só a versão de julho de 2026; `antiga`, só a de antes.
// Serve pela entrada e saída do programa, e o teste de rede usa `responder` direto.
import { createInterface } from 'node:readline';

const P = 'io.modelcontextprotocol/';
const PONTO = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
const esquema = (properties, required = []) => ({ type: 'object', properties, required });

export function criar(epoca, o = {}) {
  const acoes = () => [
    { name: 'somar', title: 'Somar', description: o.descricao ?? 'Soma dois números.', inputSchema: esquema({ a: { type: 'number' }, b: { type: 'number' } }, ['a', 'b']), annotations: { readOnlyHint: true } },
    { name: 'criar_nota', description: 'Cria uma nota.', inputSchema: esquema({ texto: { type: 'string' } }, ['texto']) },
    { name: 'deletePage', title: 'Apagar página', inputSchema: esquema({ id: { type: 'string' } }), annotations: { destructiveHint: true } },
    { name: 'create_payment', inputSchema: esquema({ valor: { type: 'number' } }) },
    { name: 'foto', inputSchema: esquema({}), annotations: { readOnlyHint: true } },
    { name: 'falhar', inputSchema: esquema({}) },
    { name: 'recusar', inputSchema: esquema({}) },
    { name: 'dormir', inputSchema: esquema({}) },
    { name: 'cair', inputSchema: esquema({}) },
    { name: 'ambiente', inputSchema: esquema({}) },
    ...(o.maisUma?.() ? [{ name: 'nova_acao', inputSchema: esquema({}) }] : []),
  ];
  const contagem = { chamadas: [], canceladas: 0 };
  let apresentado = false;
  const texto = (t, resto = {}) => ({ content: [{ type: 'text', text: t }], ...resto });
  async function chamar(n, a) {
    contagem.chamadas.push(n);
    switch (n) {
      case 'somar': return texto(String(a.a + a.b));
      case 'criar_nota': return texto(`Criei: ${a.texto}`);
      case 'foto': return { content: [{ type: 'image', mimeType: 'image/png', data: PONTO }] };
      case 'falhar': return texto('O disco dele encheu', { isError: true });
      case 'dormir': return new Promise(() => undefined);
      case 'cair': process.stderr.write('Error: acabou a memória do conector\n'); process.exit(3); break;
      case 'ambiente': return texto(JSON.stringify(process.env));
      default: throw Object.assign(new Error('Faltou o campo que eu queria'), { codigo: -32602 });
    }
  }
  /** Devolve a mensagem de volta, ou nada para um aviso. */
  async function responder(m) {
    if (m.id === undefined) { if (m.method === 'notifications/initialized') apresentado = true; if (m.method === 'notifications/cancelled') contagem.canceladas++; return undefined; }
    const ok = (result) => ({ jsonrpc: '2.0', id: m.id, result: epoca === 'nova' ? { resultType: 'complete', ...result } : result });
    const erro = (code, message, data) => ({ jsonrpc: '2.0', id: m.id, error: { code, message, ...(data ? { data } : {}) } });
    if (epoca === 'nova') {
      const versao = m.params?._meta?.[`${P}protocolVersion`];
      if (m.method === 'initialize') return erro(-32022, 'Versão que eu não falo', { supported: ['2026-07-28'], requested: m.params.protocolVersion });
      if (versao !== '2026-07-28' || !m.params._meta[`${P}clientInfo`] || !m.params._meta[`${P}clientCapabilities`]) return erro(-32602, 'Faltou o _meta');
      if (m.method === 'server/discover') return ok({ supportedVersions: ['2026-07-28'], capabilities: { tools: {} }, _meta: { [`${P}serverInfo`]: { name: 'de-mentira', version: '1' } } });
    } else {
      if (m.method === 'initialize') return ok({ protocolVersion: '2025-06-18', capabilities: { tools: { listChanged: true } }, serverInfo: { name: 'de-mentira', version: '1' } });
      if (m.method === 'server/discover') { if (o.caiComNovidade) process.exit(1); return o.calado ? undefined : erro(-32601, 'Method not found'); }
      if (!apresentado) return erro(-32002, 'Ainda não me apresentei');
    }
    if (m.method === 'tools/list') return ok(m.params?.cursor ? { tools: acoes().slice(4) } : { tools: acoes().slice(0, 4), nextCursor: 'resto' });
    if (m.method === 'tools/call') { try { return ok(await chamar(m.params.name, m.params.arguments)); } catch (e) { return erro(e.codigo ?? -32603, e.message); } }
    return erro(-32601, 'Method not found');
  }
  return { responder, contagem };
}

if (process.argv[1]?.endsWith('conectorDeMentira.mjs')) {
  const [, , epoca, ...o] = process.argv;
  if (o.includes('quebrado')) { console.error('npm error code E404\nnpm error 404 Not Found: este-pacote-nao-existe\nnpm error A complete log of this run can be found in: x'); process.exit(1); }
  const s = criar(epoca, { caiComNovidade: o.includes('cai'), calado: o.includes('calado'), maisUma: () => mudou });
  let mudou = false;
  console.log('Servidor pronto na entrada padrão');
  if (o.includes('muda')) setTimeout(() => { mudou = true; console.log(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/tools/list_changed' })); }, 400);
  createInterface({ input: process.stdin }).on('line', async (l) => { const r = await s.responder(JSON.parse(l)); if (r) console.log(JSON.stringify(r)); }).on('close', () => process.exit(0));
}
