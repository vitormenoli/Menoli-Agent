// O que os testes do Android e do iPhone têm em comum: a IA de mentira, a espera e a conversa com a página.
import { mkdtempSync, symlinkSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

export const dormir = (ms) => new Promise((ok) => setTimeout(ok, ms));
export async function ate(oQue, f, ms = 45_000) {
  const fim = Date.now() + ms;
  for (let ultimo; ; await dormir(250)) {
    try { const r = await f(); if (r) return r; ultimo = r; } catch (e) { ultimo = e; }
    if (Date.now() > fim) throw new Error(`Esperei e não aconteceu: ${oQue}. Último: ${ultimo instanceof Error ? ultimo.message : JSON.stringify(ultimo)}`);
  }
}
/** A ordem dos campos não conta: o iPhone sorteia. */
const emOrdem = (v) => JSON.stringify(v, (_, x) => (x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => (a < b ? -1 : 1))) : x));
export const igual = (tem, quer, oQue = '') => { if (emOrdem(tem) !== emOrdem(quer)) throw new Error(`${oQue} Esperava ${JSON.stringify(quer)}, veio ${JSON.stringify(tem)}`); };
export const verdade = (v, oQue) => { if (!v) throw new Error(oQue); };

/** Um Ollama que segue o roteiro: cada resposta recebe o pedido e diz o que a IA faria. */
export async function iaDeMentira() {
  const ia = { roteiro: [], pedidos: [], porta: 0, fechar: () => servidor.close() };
  let anterior;
  const servidor = createServer((req, res) => {
    let corpo = '';
    req.on('data', (d) => { corpo += d; });
    req.on('end', () => {
      ia.pedidos.push({ url: req.url, cabecalhos: req.headers, corpo, quando: Date.now() });
      if (req.url === '/desvio') { res.writeHead(302, { location: '/outro' }); res.end(); return; }
      if (req.url === '/eco') { res.setHeader('set-cookie', 'a=1'); res.end(JSON.stringify(req.headers)); return; }
      if (req.url !== '/api/chat') { res.setHeader('content-type', 'application/json'); res.end(JSON.stringify({ data: [{ id: 'teste' }] })); return; }
      const p = JSON.parse(corpo);
      // Quando a tela muda bem na hora do toque, o Menoli não toca e manda olhar de novo. Uma IA de verdade repete o passo.
      const novas = p.messages.slice(p.messages.findLastIndex((m) => m.role === 'assistant') + 1);
      const repete = anterior && novas.some((m) => /A tela mudou antes da ação/.test(m.content));
      const passo = repete ? anterior : ia.roteiro.shift();
      anterior = passo;
      let r;
      try { r = passo ? passo({ texto: p.messages.at(-1).content, p, imagem: p.messages.findLast((m) => m.images)?.images[0] }) : { texto: 'Sem roteiro.' }; } catch (e) { console.error('[ia]', e.message); r = { texto: `Falhou: ${e.message.slice(0, 200)}` }; }
      const linha = (o) => res.write(`${JSON.stringify(o)}\n`);
      for (const pedaco of (r.texto ?? '').match(/.{1,12}/gs) ?? []) linha({ message: { content: pedaco } });
      if (r.fazer) linha({ message: { content: '', tool_calls: r.fazer.map(([name, args]) => ({ function: { name, arguments: args } })) } });
      linha({ done: true, prompt_eval_count: 10, eval_count: 5 });
      res.end();
    });
  });
  await new Promise((ok) => servidor.listen(0, '127.0.0.1', ok));
  ia.porta = servidor.address().port;
  return ia;
}

/** `js` roda uma expressão dentro da página e devolve o valor dela. */
export function conversa(js) {
  let antes = 0;
  const respostas = () => js(`menoliTeste.estado().falas.filter((f) => f.de === 'assistente' && f.pronta).map((f) => f.texto)`);
  return {
    respostas,
    pedir: (f, a = {}) => js(`menoliTeste.ponte.pedir(${JSON.stringify(f)}, ${JSON.stringify(a)}).then((r) => ({ ok: r }), (e) => ({ erro: e.motivo ?? String(e) }))`),
    enviar: (m) => js(`void menoliTeste.enviar(${JSON.stringify(m)})`),
    pronta: () => ate('a página ficar pronta', () => js('Boolean(window.menoliTeste && menoliTeste.estado().retrato)'), 240_000),
    /** Pelo campo de texto da tela, como uma pessoa faria. */
    async dizer(texto) {
      antes = (await respostas()).length;
      await js(`(() => { const c = document.querySelector('.comando textarea'); Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(c, ${JSON.stringify(texto)}); c.dispatchEvent(new Event('input', { bubbles: true })); })()`);
      await ate('o botão de enviar', () => js(`(() => { const b = document.querySelector('.comando .enviar'); if (!b || b.disabled || b.type === 'button') return false; b.click(); return true; })()`));
    },
    respondeu: (o, ms) => ate(`a resposta com ${o}`, async () => (await respostas()).slice(antes).findLast((t) => o.test(t)), ms),
    cartao: (sim) => ate('o cartão de confirmação', () => js(`(() => { const p = menoliTeste.estado().confirmacao; if (!p) return null; menoliTeste.enviar({ tipo: 'confirmar', id: p.id, aceita: ${sim} }); return p; })()`)),
    abrirConfiguracoes: async () => {
      await js(`[...document.querySelectorAll('button')].find((b) => /configura/i.test(b.getAttribute('aria-label') ?? b.textContent)).click()`);
      await ate('as configurações', () => js('Boolean(document.querySelector("dialog[open]"))'));
      await dormir(500);
    },
  };
}

/** Liga o servidor do PC neste computador, sem tela nenhuma. */
async function ligarPc() {
  const { build } = await import('esbuild');
  const pasta = mkdtempSync(join(tmpdir(), 'menoli-pc-codigo-'));
  symlinkSync(resolve('node_modules'), join(pasta, 'node_modules'), 'junction');
  await build({ entryPoints: ['celular/pcDeTeste.ts'], outfile: join(pasta, 'pc.mjs'), bundle: true, platform: 'node', format: 'esm', packages: 'external', logLevel: 'error' });
  return (await import(pathToFileURL(join(pasta, 'pc.mjs')).href)).pcDeTeste();
}

/** Da aba "Meu PC" até o programa abrir lá, com a rede do celular de verdade no meio. `endereco`: onde o celular acha este computador. */
export async function mandarNoPc(js, c, endereco, foto) {
  const clicar = (texto) => js(`(() => { const b = [...document.querySelectorAll('dialog[open] button')].find((x) => x.textContent === ${JSON.stringify(texto)}); if (!b || b.disabled) return false; b.click(); return true; })()`);
  const rede = (await c.pedir('rede_local')).ok;
  verdade(rede.nome && rede.enderecos.every((e) => /^(?:10|172|192)\./.test(e)), `Rede estranha: ${JSON.stringify(rede)}`);
  console.log(`      na rede: ${rede.enderecos.length ? 'com endereço da casa' : 'sem endereço da casa'}`);
  const pc = await ligarPc();
  try {
    pc.comecar();
    await ate('o PC esperar o celular', () => pc.elo()?.situacao === 'ligado' && pc.elo().ate > 0);
    await c.abrirConfiguracoes();
    await ate('a aba Meu PC', () => clicar('Meu PC'));
    await ate('o campo do endereço', () => js(`(() => { const i = document.querySelector('[aria-label="Endereço do PC"]'); if (!i) return false; Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(i, ${JSON.stringify(endereco)}); i.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`));
    await ate('o botão de conectar', () => clicar('Conectar'));
    const numero = await ate('o número no celular', () => js(`document.querySelector('dialog output.numero-do-par')?.textContent ?? ''`))
      .catch(async (e) => { throw new Error(`${e.message}. PC: ${JSON.stringify(pc.elo())}. Na tela: ${await js(`document.querySelector('dialog[open]')?.innerText ?? ''`)}`.slice(0, 1500)); });
    igual((await ate('o número no PC', () => pc.elo()?.pedido)).numero, numero, 'Os números não batem.');
    await foto('pc-numero');
    await ate('confirmar no celular', () => clicar('É igual'));
    pc.aceitar();
    await ate('a conexão', () => js(`menoliTeste.estado().retrato.meuPc?.situacao === 'ligado'`));
    // O celular sabe antes: o PC conta para a tela dele um instante depois.
    await ate('o PC ver o celular', () => pc.elo().celulares.length === 1 && pc.elo().celulares[0].aqui);
    await foto('pc-conectado');
    await js('document.querySelector("dialog[open]").dispatchEvent(new Event("cancel", { cancelable: true }))');
    await c.dizer('abre o discord');
    await c.respondeu(/Abrindo/);
    igual(pc.abertos, ['discord']);
    await c.dizer('fecha o discord');
    const cartao = await c.cartao(true);
    verdade(cartao.onde, 'O cartão não diz que é no PC.');
    await c.respondeu(/Fechei/);
    igual(pc.fechados, ['discord']);
    await foto('pc-mandou');
    await c.dizer('volta para o celular');
    await ate('voltar para o celular', () => js('menoliTeste.estado().retrato.meuPc.conversando === false'));
    await c.enviar({ tipo: 'meu_pc', fazer: 'esquecer' });
    await ate('esquecer o PC', () => js(`menoliTeste.estado().retrato.meuPc.nome === ''`));
  } finally { await pc.fechar(); }
}

/** Um teste que falha conta o motivo e deixa os outros seguirem. */
/** O `deNovo` diz quando a culpa foi do aparelho simulado, e não do Menoli: só então o teste roda mais uma vez. */
export function contagem(depoisDaFalha, deNovo) {
  const feitos = [];
  const teste = async (nome, f, repetido = false) => {
    const comecou = Date.now();
    try { await f(); feitos.push(true); console.log(`ok    ${nome} (${((Date.now() - comecou) / 1000).toFixed(1)} s)`); } catch (e) {
      const motivo = repetido ? null : deNovo?.();
      console.log(`${motivo ? `${motivo}, e eu repito uma vez:` : 'FALHA'} ${nome}\n      ${e.message}`);
      await depoisDaFalha(feitos.length + 1).catch(() => undefined);
      if (motivo) return teste(nome, f, true);
      feitos.push(false);
    }
  };
  return {
    teste,
    sair() {
      const bons = feitos.filter(Boolean).length;
      console.log(`\n${bons} de ${feitos.length} passaram.`);
      process.exit(bons === feitos.length ? 0 : 1);
    },
  };
}
