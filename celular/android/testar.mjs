// Abre o aplicativo em um Android ligado no adb e confere pedidos inteiros: da frase escrita até o toque na tela.
// Uso: node celular/android/testar.mjs <pasta das fotos>. A IA é de mentira e roda neste computador.
import { execFileSync } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const APP = 'com.vitormenoli.menoli';
const ALVO = 'com.vitormenoli.alvo';
const MAO = `${APP}/${APP}.MaoService`;
const fotos = resolve(process.argv[2] ?? 'fotos-android');
mkdirSync(fotos, { recursive: true });

const adb = (...a) => execFileSync('adb', a, { encoding: 'utf8', maxBuffer: 64e6, timeout: 60_000 });
const sh = (c) => adb('shell', c).trim();
const dormir = (ms) => new Promise((ok) => setTimeout(ok, ms));
async function ate(oQue, f, ms = 15_000) {
  const fim = Date.now() + ms;
  for (let ultimo; ; await dormir(250)) {
    try { const r = await f(); if (r) return r; ultimo = r; } catch (e) { ultimo = e; }
    if (Date.now() > fim) throw new Error(`Esperei e não aconteceu: ${oQue}. Último: ${ultimo instanceof Error ? ultimo.message : JSON.stringify(ultimo)}`);
  }
}
const foto = (nome) => writeFileSync(join(fotos, `${nome}.png`), execFileSync('adb', ['exec-out', 'screencap', '-p'], { maxBuffer: 64e6 }));
const naFrente = () => (/(?:topResumedActivity|mResumedActivity|ResumedActivity)[=:].*?\s([\w.]+)\//.exec(sh('dumpsys activity activities')) ?? [])[1];
const doAlvo = () => adb('logcat', '-d', '-s', 'Alvo:I').split('\n').map((l) => l.split(/Alvo\s*:\s/)[1]?.trim()).filter(Boolean);
const limpar = () => adb('logcat', '-c');

// ------------------------------------------------------------ a IA de mentira

/** Cada resposta recebe o pedido e diz o que a IA faria. */
let roteiro = [];
const pedidos = [];
const numeroDe = (texto, nome) => { const m = new RegExp(`^(\\d+) [^"\\n]+"${nome}"`, 'm').exec(texto); if (!m) throw new Error(`A lista não tem "${nome}":\n${texto}`); return Number(m[1]); };
const ia = createServer((req, res) => {
  let corpo = '';
  req.on('data', (d) => { corpo += d; });
  req.on('end', () => {
    pedidos.push({ url: req.url, cabecalhos: req.headers, corpo });
    if (req.url === '/desvio') { res.writeHead(302, { location: '/outro' }); res.end(); return; }
    if (req.url === '/eco') { res.end(JSON.stringify(req.headers)); return; }
    if (req.url !== '/api/chat') { res.setHeader('content-type', 'application/json'); res.end(JSON.stringify({ data: [{ id: 'teste' }] })); return; }
    const p = JSON.parse(corpo);
    const texto = p.messages.at(-1).content;
    const passo = roteiro.shift();
    let r;
    try { r = passo ? passo({ texto, p, imagem: p.messages.findLast((m) => m.images)?.images[0] }) : { texto: 'Sem roteiro.' }; } catch (e) { console.error('[ia]', e.message); r = { texto: `Falhou: ${e.message.slice(0, 200)}` }; }
    const linha = (o) => res.write(`${JSON.stringify(o)}\n`);
    for (const pedaco of (r.texto ?? '').match(/.{1,12}/gs) ?? []) linha({ message: { content: pedaco } });
    if (r.fazer) linha({ message: { content: '', tool_calls: r.fazer.map(([name, args]) => ({ function: { name, arguments: args } })) } });
    linha({ done: true, prompt_eval_count: 10, eval_count: 5 });
    res.end();
  });
});
await new Promise((ok) => ia.listen(0, '127.0.0.1', ok));
const porta = ia.address().port;
/** O celular simulado enxerga este computador por este número. */
const IA = `http://10.0.2.2:${porta}`;

// ------------------------------------------------------------ a página por dentro

let ws;
let numero = 0;
const esperando = new Map();
const erros = [];
async function ligar() {
  const pid = await ate('o aplicativo abrir', () => sh(`pidof ${APP}`));
  adb('forward', 'tcp:9333', `localabstract:webview_devtools_remote_${pid}`);
  const pagina = await ate('a página aparecer', async () => (await (await fetch('http://127.0.0.1:9333/json')).json()).find((x) => x.url.endsWith('/celular.html')), 30_000);
  ws = new WebSocket(pagina.webSocketDebuggerUrl);
  await new Promise((ok, nao) => { ws.onopen = ok; ws.onerror = () => nao(new Error('Não consegui ligar na página.')); });
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.id) { esperando.get(m.id)?.(m); esperando.delete(m.id); }
    if (m.method === 'Runtime.exceptionThrown') erros.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text);
    if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') erros.push(m.params.args.map((a) => a.value ?? a.description).join(' '));
    if (m.method === 'Log.entryAdded' && m.params.entry.level === 'error') erros.push(`${m.params.entry.text} ${m.params.entry.url ?? ''}`);
  };
  await cdp('Runtime.enable');
  await cdp('Log.enable');
}
const cdp = (method, params = {}) => new Promise((ok, nao) => { const id = ++numero; const prazo = setTimeout(() => nao(new Error(`A página não respondeu: ${method}`)), 30_000); esperando.set(id, (m) => { clearTimeout(prazo); if (m.error) nao(new Error(m.error.message)); else ok(m.result); }); ws.send(JSON.stringify({ id, method, params })); });
async function js(expressao) {
  const r = await cdp('Runtime.evaluate', { expression: expressao, awaitPromise: true, returnByValue: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
  return r.result.value;
}
const pedir = (f, a = {}) => js(`menoliTeste.ponte.pedir(${JSON.stringify(f)}, ${JSON.stringify(a)}).then((r) => ({ ok: r }), (e) => ({ erro: e.motivo ?? String(e) }))`);
const enviar = (m) => js(`void menoliTeste.enviar(${JSON.stringify(m)})`);
/** Pelo campo de texto da tela, como uma pessoa faria. */
async function dizer(texto) {
  antes = (await respostas()).length;
  await js(`(() => { const c = document.querySelector('.comando textarea'); Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(c, ${JSON.stringify(texto)}); c.dispatchEvent(new Event('input', { bubbles: true })); })()`);
  await ate('o botão de enviar', () => js(`(() => { const b = document.querySelector('.comando .enviar'); if (!b || b.disabled || b.type === 'button') return false; b.click(); return true; })()`));
}
let antes = 0;
const respostas = () => js(`menoliTeste.estado().falas.filter((f) => f.de === 'assistente' && f.pronta).map((f) => f.texto)`);
async function respondeu(o, ms) { return ate(`a resposta com ${o}`, async () => (await respostas()).slice(antes).findLast((t) => o.test(t)), ms); }
const abrirMenoli = async () => { sh(`am start -n ${APP}/.MainActivity`); await ate('o Menoli voltar', () => naFrente() === APP); };
const cartao = (sim) => ate('o cartão de confirmação', () => js(`(() => { const p = menoliTeste.estado().confirmacao; if (!p) return null; menoliTeste.enviar({ tipo: 'confirmar', id: p.id, aceita: ${sim} }); return p; })()`));

// ------------------------------------------------------------ os testes

const feitos = [];
async function teste(nome, f) {
  const comecou = Date.now();
  try { await f(); feitos.push([nome, '']); console.log(`ok    ${nome} (${((Date.now() - comecou) / 1000).toFixed(1)} s)`); } catch (e) {
    feitos.push([nome, e.message]);
    console.log(`FALHA ${nome}\n      ${e.message}`);
    try { foto(`falha-${feitos.length}`); console.log(`      Na frente: ${naFrente()}. Respostas: ${JSON.stringify((await respostas()).slice(-2))}. Alvo: ${JSON.stringify(doAlvo().slice(-6))}`); } catch { /* o que der para contar */ }
    roteiro = [];
    try { await enviar({ tipo: 'cancelar' }); await abrirMenoli(); } catch { /* o próximo teste mostra */ }
  }
}
const igual = (tem, quer, oQue = '') => { if (JSON.stringify(tem) !== JSON.stringify(quer)) throw new Error(`${oQue} Esperava ${JSON.stringify(quer)}, veio ${JSON.stringify(tem)}`); };
const verdade = (v, oQue) => { if (!v) throw new Error(oQue); };

const sdk = Number(sh('getprop ro.build.version.sdk'));
console.log(`Android ${sh('getprop ro.build.version.release')} (${sdk}), navegador interno ${(/versionName=(\S+)/.exec(sh('dumpsys package com.google.android.webview')) ?? [])[1]}`);
for (const p of [APP, ALVO]) try { adb('uninstall', p); } catch { /* não estava lá */ }
adb('install', '-r', resolve('celular/android/app/build/outputs/apk/debug/app-debug.apk'));
adb('install', '-r', resolve('celular/android/alvo/build/outputs/apk/debug/alvo-debug.apk'));
sh('settings put global window_animation_scale 1; settings put system screen_off_timeout 1800000; input keyevent 82; wm dismiss-keyguard');
limpar();
sh(`am start -W -n ${APP}/.MainActivity`);
await ligar();

await teste('abre, mostra as boas-vindas e não tem erro na página', async () => {
  await ate('a página ficar pronta', () => js('Boolean(window.menoliTeste && document.querySelector(".veu"))'), 40_000);
  await dormir(1500);
  foto('1-boas-vindas');
  const s = await pedir('sobre');
  igual([s.ok.sistema, s.ok.mao, s.ok.app], ['android', sdk < 30 ? 'antigo' : 'desligada', JSON.parse(readFileSync('package.json', 'utf8')).version]);
  igual(erros, []);
});
await enviar({ tipo: 'configurar', config: { primeiraVez: false, cerebro: 'ollama', provedores: { ollama: { url: `${IA}/v1`, modelo: 'teste' } }, voz: { falar: 'desligado' }, usarTela: true, verTela: true } });

await teste('conversa com a IA da rede de casa', async () => {
  roteiro = [() => ({ texto: 'Oi! Aqui é o Menoli do celular.' })];
  await dizer('oi, tudo bem com você?');
  await respondeu(/Menoli do celular/);
  await dormir(600);
  foto('2-conversa');
  igual(erros, []);
});

await teste('guarda tudo e abre de novo com a conversa e as escolhas', async () => {
  await dizer('anota aí: comprar pilha');
  await ate('a nota ficar guardada', () => JSON.parse(sh(`run-as ${APP} cat files/menoli/dados.json`)).notas.length === 1);
  sh(`am force-stop ${APP}`);
  sh(`am start -W -n ${APP}/.MainActivity`);
  await ligar();
  await ate('a página voltar', () => js('Boolean(window.menoliTeste && menoliTeste.estado().retrato)'), 40_000);
  igual(await js('[menoliTeste.estado().retrato.notas.length, menoliTeste.estado().retrato.config.cerebro]'), [1, 'ollama']);
});

await teste('a chave só vai para o endereço dela, e a página não a recebe', async () => {
  igual(await pedir('chave', { id: 'teste', origem: IA, valor: 'segredo-123' }), { ok: null });
  igual((await pedir('chaves')).ok, [{ id: 'teste', origem: IA }]);
  verdade(!sh(`run-as ${APP} cat shared_prefs/chaves.xml`).includes('segredo-123'), 'A chave está legível no disco.');
  const r = await pedir('buscar', { n: 9001, url: `${IA}/eco`, metodo: 'GET', cabecalhos: { authorization: 'Bearer {{chave teste}}' } });
  igual(r.ok?.status, 200);
  const eco = pedidos.findLast((p) => p.url === '/eco');
  igual([eco.cabecalhos.authorization, eco.cabecalhos['user-agent'].startsWith('Menoli/'), eco.cabecalhos.cookie], ['Bearer segredo-123', true, undefined]);
  igual((await pedir('buscar', { n: 9002, url: 'https://example.com/', metodo: 'GET', cabecalhos: { authorization: 'Bearer {{chave teste}}' } })).erro, 'chave');
  igual((await pedir('buscar', { n: 9003, url: `${IA}/desvio`, metodo: 'GET', cabecalhos: {} })).ok.status, 302);
  await pedir('chave', { id: 'teste', origem: IA, valor: '' });
  igual((await pedir('chaves')).ok, []);
});

await teste('uma página pública não leva à rede de casa, e sem criptografia só a rede de casa', async () => {
  igual((await pedir('buscar', { n: 9101, url: `${IA}/eco`, metodo: 'GET', cabecalhos: {}, publico: true })).erro, 'rede_particular');
  igual((await pedir('buscar', { n: 9102, url: 'http://127.0.0.1:1/', metodo: 'GET', cabecalhos: {}, publico: true })).erro, 'rede_particular');
  igual((await pedir('buscar', { n: 9103, url: 'http://example.com/', metodo: 'GET', cabecalhos: {} })).erro, 'rede_particular');
  igual((await pedir('buscar', { n: 9104, url: 'file:///etc/hosts', metodo: 'GET', cabecalhos: {} })).erro, 'falhou');
  const fora = await pedir('buscar', { n: 9105, url: 'https://example.com/', metodo: 'GET', cabecalhos: {}, publico: true });
  igual(fora.ok?.status, 200, 'Página pública de verdade.');
});

await teste('abre um aplicativo pelo nome e conta o estado do celular', async () => {
  await dizer('como está a bateria?');
  await respondeu(/bateria/i);
  await dizer('abre o Alvo');
  await ate('o Alvo abrir', () => naFrente() === ALVO);
  await abrirMenoli();
  const e = (await pedir('estado')).ok;
  verdade(e.bateria > 0 && e.ramTotal > 1e8 && e.discoTotal > e.discoLivre && ['wifi', 'movel', 'outra'].includes(e.rede), `Estado estranho: ${JSON.stringify(e)}`);
});

await teste('o botão de voltar fecha a janela aberta e depois sai', async () => {
  await js(`[...document.querySelectorAll('button')].find((b) => /configura/i.test(b.getAttribute('aria-label') ?? b.textContent)).click()`);
  await ate('as configurações', () => js('Boolean(document.querySelector("dialog[open]"))'));
  await dormir(500);
  foto('3-configuracoes');
  sh('input keyevent 4');
  await ate('a janela fechar', () => js('!document.querySelector("dialog[open]")'));
  igual(naFrente(), APP);
  sh('input keyevent 4');
  await ate('sair', () => naFrente() !== APP);
  await abrirMenoli();
});

await teste('um lembrete chega com o Menoli fechado', async () => {
  if (sdk >= 33) sh(`pm grant ${APP} android.permission.POST_NOTIFICATIONS`);
  await pedir('avisos', { lista: [{ id: 'l-x', quando: Date.now() + 7000, titulo: 'Menoli', texto: 'Beber água agora' }, { id: 'r-y', quando: Date.now() + 6000, titulo: 'Rotina', texto: 'Toque', repetir: 'diario' }] });
  sh('input keyevent 3');
  // Fechado de verdade, mas sem "forçar parada": esse botão desliga até o despertador do aplicativo.
  await dormir(1200);
  sh(`am kill ${APP}`);
  await ate('a notificação', () => /Beber (?:á|\S+)gua agora/.test(sh('dumpsys notification --noredact')), 25_000);
  verdade(/r-y/.test(sh(`run-as ${APP} cat shared_prefs/avisos.xml`)), 'A rotina diária sumiu depois de avisar.');
  sh(`am start -W -n ${APP}/.MainActivity`);
  await ligar();
  await ate('a página voltar', () => js('Boolean(window.menoliTeste && menoliTeste.estado().retrato)'), 40_000);
  sh('service call notification 1');
});

await teste('fala com a voz do celular', async () => {
  const vozes = (await pedir('vozes')).ok;
  console.log(`      vozes em português: ${vozes.length}`);
  if (!vozes.length) return;
  await js(`(() => { window.ditas = []; menoliTeste.ponte.em('fala', (e) => ditas.push(e.ev)); })()`);
  igual((await pedir('falar', { id: 500, texto: 'Oi, eu sou o Menoli.', voz: vozes[0].id, lang: 'pt-BR', ritmo: 1, tom: 1, volume: 1 })).erro, undefined);
  await ate('a fala acabar', () => js('ditas.includes("acabou") || ditas.includes("erro")'), 25_000);
  console.log(`      ${JSON.stringify(await js('ditas'))}`);
});

// ------------------------------------------------------------ a mãozinha

if (sdk >= 30) {
  await teste('sem a Acessibilidade ligada, ele explica o caminho', async () => {
    await dizer('usa a tela e clica em Dizer olá');
    await respondeu(/Acessibilidade/);
  });
  sh(`settings put secure enabled_accessibility_services ${MAO}; settings put secure accessibility_enabled 1`);
  await ate('a mão ligar', async () => (await pedir('sobre')).ok.mao === 'ligada');
  await enviar({ tipo: 'permitir', qual: 'nada' });
  sh('input keyevent 3');
  await abrirMenoli();
  await ate('a página saber', () => js('menoliTeste.estado().retrato.aparelho.mao === "ligada"'));

  /** O Alvo atrás e o Menoli na frente, como quando a pessoa pede. */
  const arrumar = async () => {
    sh(`am force-stop ${ALVO}`);
    sh(`am start -W -n ${ALVO}/.Alvo`);
    await dormir(700);
    limpar();
    await abrirMenoli();
    await dormir(500);
  };
  const doTexto = (texto, nome) => ({ alvo: numeroDe(texto, nome) });

  await teste('clica pelo nome, sem IA nenhuma', async () => {
    await arrumar();
    await dizer('clica em Dizer olá');
    await ate('o toque', () => doAlvo().includes('tocou Dizer olá'));
    await respondeu(/Cliquei em "Dizer olá"/);
  });

  await teste('com a IA: vê a tela, escreve, aperta a busca, marca, arrasta e rola', async () => {
    await arrumar();
    let vista;
    roteiro = [
      ({ texto, imagem }) => { vista = imagem; return { fazer: [['escrever', { ...doTexto(texto, 'Seu nome'), texto: 'Ana Souza' }]] }; },
      () => { foto('5-escrevendo'); return { fazer: [['tecla', { tecla: 'enter' }]] }; },
      ({ texto }) => ({ fazer: [['clicar', { ...doTexto(texto, 'Receber novidades'), o_que: 'a caixa de novidades' }]] }),
      ({ texto }) => ({ fazer: [['escrever', { ...doTexto(texto, 'Seu nome'), texto: 'Bia', limpar: true }]] }),
      () => ({ fazer: [['rolar', { para: 'baixo', quanto: 10 }], ['rolar', { para: 'baixo', quanto: 10 }], ['rolar', { para: 'baixo', quanto: 10 }]] }),
      ({ texto }) => { foto('6-rolou'); return { fazer: [['clicar', { ...doTexto(texto, 'Fim da lista'), o_que: 'o fim da lista' }]] }; },
      () => ({ fazer: [['rolar', { para: 'cima', quanto: 10 }], ['rolar', { para: 'cima', quanto: 10 }], ['rolar', { para: 'cima', quanto: 10 }], ['rolar', { para: 'cima', quanto: 10 }]] }),
      ({ texto }) => ({ fazer: [['clicar', { ...doTexto(texto, 'Dizer olá'), jeito: 'direito', o_que: 'segurar o botão de olá' }]] }),
      () => ({ fazer: [['pronto', { resumo: 'Fiz tudo no Alvo.', conseguiu: true }]] }),
    ];
    await dizer('usa a tela: escreve Ana Souza no nome, pesquisa, marca as novidades e vai até o fim da lista');
    await respondeu(/Fiz tudo no Alvo/, 90_000);
    igual(doAlvo(), ['enter Ana Souza', 'caixa true', 'tocou Fim da lista', 'segurou Dizer olá']);
    writeFileSync(join(fotos, '4-o-que-a-ia-ve.jpg'), Buffer.from(vista, 'base64'));
    await ate('voltar para o Menoli ou avisar', () => /Fiz tudo no Alvo/.test(sh('dumpsys notification --noredact')) || naFrente() === APP);
  });

  await teste('enviar pergunta antes, e sem o sim nada acontece', async () => {
    await arrumar();
    const passos = () => [({ texto }) => ({ fazer: [['clicar', { ...doTexto(texto, 'Enviar'), o_que: 'enviar o formulário' }]] }), () => ({ fazer: [['pronto', { resumo: 'Acabei aqui.', conseguiu: true }]] })];
    roteiro = passos();
    await dizer('usa a tela e preenche esse formulário pra mim');
    const p = await cartao(false);
    verdade(/Enviar/.test(p.detalhe), `O cartão não diz o que vai tocar: ${p.detalhe}`);
    await respondeu(/Acabei aqui/);
    igual(doAlvo().filter((l) => l.startsWith('enviou')), []);
    await arrumar();
    roteiro = passos();
    await dizer('usa a tela e preenche esse formulário pra mim de novo');
    await ate('o Menoli voltar com o cartão', async () => naFrente() === APP && await js('Boolean(menoliTeste.estado().confirmacao)'));
    await dormir(500);
    foto('7-cartao');
    await cartao(true);
    await ate('o envio', () => doAlvo().some((l) => l.startsWith('enviou')));
  });

  await teste('nunca escreve em um campo de senha', async () => {
    await arrumar();
    const ditos = [];
    roteiro = [
      ({ texto }) => ({ fazer: [['escrever', { ...doTexto(texto, 'Sua senha'), texto: 'abc123' }]] }),
      ({ p }) => { ditos.push(JSON.stringify(p.messages.slice(-3))); return { fazer: [['pronto', { resumo: 'Não deu.', conseguiu: false }]] }; },
    ];
    await dizer('usa a tela e preenche a senha com abc123');
    await respondeu(/Não deu/);
    verdade(/só a pessoa preenche/.test(ditos.join()), `A IA não soube por quê: ${ditos.join().slice(0, 400)}`);
  });

  await teste('não fotografa um aplicativo que proíbe', async () => {
    const ja = pedidos.length;
    sh(`am start -W -n ${ALVO}/.Secreto`);
    await dormir(700);
    await abrirMenoli();
    await dizer('usa a tela e me diz o saldo');
    await respondeu(/não deixa ninguém ver a tela/);
    igual(pedidos.slice(ja).filter((p) => p.corpo.includes('images')).length, 0, 'Uma foto saiu do celular.');
  });

  const trabalhando = async () => {
    await arrumar();
    roteiro = Array.from({ length: 12 }, (_, i) => () => ({ fazer: [['rolar', { para: i % 2 ? 'cima' : 'baixo', quanto: 3 }]] }));
    await dizer('usa a tela e fica rolando essa lista sem parar');
    await ate('a faixa de parar', () => /Parar o Menoli/.test(sh('dumpsys window windows')));
    await dormir(2500);
  };
  const parou = async () => {
    await respondeu(/Parei/);
    await dormir(400);
    verdade(!/Parar o Menoli/.test(sh('dumpsys window windows')), 'A faixa ficou na tela.');
    const restam = roteiro.length;
    await dormir(2500);
    igual(roteiro.length, restam, 'Ele continuou pedindo ações.');
    roteiro = [];
  };
  await teste('o botão Parar para na hora', async () => {
    await trabalhando();
    foto('8-faixa');
    const [l] = sh('wm size').match(/(\d+)x\d+/)?.slice(1).map(Number) ?? [1080];
    const dp = Number(/(\d+)/.exec(sh('wm density').split('\n').at(-1))[1]) / 160;
    sh(`input tap ${Math.round(l - 45 * dp)} ${Math.round(27 * dp)}`);
    await parou();
  });
  await teste('a tecla de volume também para', async () => {
    await trabalhando();
    adb('emu', 'event', 'send', 'EV_KEY:KEY_VOLUMEDOWN:1', 'EV_KEY:KEY_VOLUMEDOWN:0');
    await parou();
  });
  await teste('desligar a Acessibilidade no meio também para', async () => {
    await trabalhando();
    sh('settings delete secure enabled_accessibility_services');
    await respondeu(/sumiu da tela|Parei|parou/);
  });
}

await teste('nenhum erro na página até aqui', async () => { igual(erros, []); });
await teste('nenhuma queda do aplicativo', async () => { const q = adb('logcat', '-d', '-b', 'crash'); verdade(!q.includes(APP), q.slice(0, 1500)); });

ws.close();
ia.close();
const falhas = feitos.filter(([, e]) => e);
console.log(`\n${feitos.length - falhas.length} de ${feitos.length} passaram.`);
process.exit(falhas.length ? 1 : 0);
