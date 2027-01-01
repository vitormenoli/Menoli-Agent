// Abre o aplicativo em um Android ligado no adb e confere pedidos inteiros: da frase escrita até o toque na tela.
// Uso: node celular/android/testar.mjs <pasta das fotos>. A IA é de mentira e roda neste computador.
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { ate, contagem, conversa, dormir, iaDeMentira, igual, mandarNoPc, verdade } from '../apoio.mjs';

const APP = 'com.vitormenoli.menoli';
const ALVO = 'com.vitormenoli.alvo';
const MAO = `${APP}/${APP}.MaoService`;
const fotos = resolve(process.argv[2] ?? 'fotos-android');
mkdirSync(fotos, { recursive: true });

// O Android 14 simulado cai inteiro quando uma página desenha em 3D. Lá, o teste confere o Menoli sem placa de vídeo.
const sem3d = process.env.SEM_3D === '1';

const usarAdb = (...a) => execFileSync('adb', a, { encoding: 'utf8', maxBuffer: 64e6, timeout: 180_000 });
/** O emulador às vezes some por uns segundos logo depois de ligar. */
const adb = (...a) => {
  for (let i = 0; ; i++) {
    try { return usarAdb(...a); }
    catch (e) {
      if (i === 6 || !/device offline|device '?[^ ]*'? ?not found|no devices/.test(`${e.stderr}`)) throw e;
      try { execFileSync('adb', ['reconnect', 'offline'], { timeout: 10_000, stdio: 'ignore' }); execFileSync('adb', ['wait-for-device'], { timeout: 20_000, stdio: 'ignore' }); } catch { /* tenta de novo */ }
    }
  }
};
const sh = (c) => adb('shell', c).trim();
const foto = (nome) => writeFileSync(join(fotos, `${nome}.png`), execFileSync('adb', ['exec-out', 'screencap', '-p'], { maxBuffer: 64e6 }));
const naFrente = () => (/(?:topResumedActivity|mResumedActivity|ResumedActivity)[=:].*?\s([\w.]+)\//.exec(sh('dumpsys activity activities')) ?? [])[1];
const doAlvo = () => adb('logcat', '-d', '-s', 'Alvo:I').split('\n').map((l) => l.split(/Alvo\s*:\s/)[1]?.trim()).filter(Boolean);
const limpar = () => adb('logcat', '-c');
// O espaço de fábrica é pequeno: em um emulador lento, a primeira linha some antes de o teste ler.
adb('logcat', '-G', '16M');

// ------------------------------------------------------------ a IA de mentira

const numeroDe = (texto, nome) => { const m = new RegExp(`^(\\d+) [^"\\n]+"${nome}"`, 'm').exec(texto); if (!m) throw new Error(`A lista não tem "${nome}":\n${texto}`); return Number(m[1]); };
const ia = await iaDeMentira();
/** O celular simulado enxerga este computador por este número. */
const IA = `http://10.0.2.2:${ia.porta}`;

// ------------------------------------------------------------ a página por dentro

let ws;
let numero = 0;
const esperando = new Map();
const erros = [];
/** Sem placa de vídeo, a biblioteca do desenho 3D reclama antes de o Menoli trocar para o desenho simples. */
const anotarErro = (t) => { if (!(sem3d && t.includes('THREE.WebGLRenderer'))) erros.push(t); };
async function ligar() {
  const pid = await ate('o aplicativo abrir', () => sh(`pidof ${APP}`));
  adb('forward', 'tcp:9333', `localabstract:webview_devtools_remote_${pid}`);
  const pagina = await ate('a página aparecer', async () => (await (await fetch('http://127.0.0.1:9333/json')).json()).find((x) => x.url.endsWith('/celular.html')), 30_000);
  ws = new WebSocket(pagina.webSocketDebuggerUrl);
  await new Promise((ok, nao) => { ws.onopen = ok; ws.onerror = () => nao(new Error('Não consegui ligar na página.')); });
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.id) { esperando.get(m.id)?.(m); esperando.delete(m.id); }
    if (m.method === 'Runtime.exceptionThrown') anotarErro(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text);
    if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') anotarErro(m.params.args.map((a) => a.value ?? a.description).join(' '));
    if (m.method === 'Log.entryAdded' && m.params.entry.level === 'error') anotarErro(`${m.params.entry.text} ${m.params.entry.url ?? ''}`);
  };
  await cdp('Runtime.enable');
  await cdp('Log.enable');
}
const cdp = (method, params = {}) => new Promise((ok, nao) => { const id = ++numero; const prazo = setTimeout(() => nao(new Error(`A página não respondeu: ${method}`)), 120_000); esperando.set(id, (m) => { clearTimeout(prazo); if (m.error) nao(new Error(m.error.message)); else ok(m.result); }); ws.send(JSON.stringify({ id, method, params })); });
async function js(expressao) {
  const r = await cdp('Runtime.evaluate', { expression: expressao, awaitPromise: true, returnByValue: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
  return r.result.value;
}
const { pedir, enviar, dizer, respostas, respondeu, cartao, pronta, abrirConfiguracoes } = conversa(js);
/** Logo depois da tecla de início, o Android às vezes engole o pedido de abrir: por isso ele se repete. */
const abrirMenoli = () => ate('o Menoli voltar', async () => {
  sh(`am start -n ${APP}/.MainActivity`);
  for (let i = 0; i < 8; i++) { if (naFrente() === APP) return true; await dormir(400); }
  throw new Error(`Na frente: ${naFrente()}. ${/mCurrentFocus=.*/.exec(sh('dumpsys window'))?.[0] ?? ''}`);
});

/** O Android anota o que a linha principal fazia quando o aplicativo parou de responder. */
function travou() {
  const linhas = sh('dumpsys activity lastanr-traces').split('\n');
  const inicio = linhas.findIndex((l) => l.startsWith('"main"'));
  const motivo = linhas.find((l) => /Subject:|Reason:/.test(l)) ?? sh('dumpsys activity lastanr').split('\n').find((l) => /Reason:/.test(l));
  return motivo || inicio >= 0 ? `      Parou de responder: ${motivo ?? ''}\n${linhas.slice(inicio, inicio + 45).filter((l) => /^"main"|^ +(at|native|- )/.test(l)).join('\n')}` : '      O Android não anotou nenhuma parada.';
}

/** O Alvo é só o formulário que o teste usa. Em uma máquina lenta, o Android às vezes o fecha no meio. */
let jaTravou = '';
const alvoTravou = () => {
  try {
    const r = sh('dumpsys activity lastanr-traces'), quem = /^.*Subject:.*$/m.exec(r)?.[0] ?? '';
    if (!quem.includes(`${ALVO}/`) || quem === jaTravou) return null;
    jaTravou = quem;
    return 'O formulário do teste travou';
  } catch { return null; }
};

// ------------------------------------------------------------ os testes

const { teste, sair } = contagem(async (n) => {
  foto(`falha-${n}`);
  console.log(`      Na frente: ${naFrente()}. Respostas: ${JSON.stringify((await respostas()).slice(-2))}. Alvo: ${JSON.stringify(doAlvo().slice(-6))}`);
  const vezes = ia.pedidos.filter((p) => p.url === '/api/chat').slice(-14).map((p) => p.quando);
  console.log(`      Segundos entre um pedido à IA e o outro: ${vezes.slice(1).map((v, i) => ((v - vezes[i]) / 1000).toFixed(1)).join(', ')}`);
  // Sem isto, uma falha que só acontece no emulador dos testes não conta onde parou.
  console.log(`      Por dentro: ${await js('JSON.stringify({ ...(({ ligado, servidor, passo, janela, confirmacao }) => ({ ligado, servidor, passo, janela, cartao: Boolean(confirmacao) }))(menoliTeste.estado()), pagina: document.visibilityState, tempos: window.tempos })').catch((e) => String(e))}`);
  console.log(travou());
  ia.roteiro = [];
  await enviar({ tipo: 'cancelar' });
  await abrirMenoli();
}, alvoTravou);

const sdk = Number(sh('getprop ro.build.version.sdk'));
console.log(`Android ${sh('getprop ro.build.version.release')} (${sdk}), navegador interno ${(/versionName=(\S+)/.exec(sh('dumpsys package com.google.android.webview')) ?? [])[1]}`);
for (const p of [APP, ALVO]) try { adb('uninstall', p); } catch { /* não estava lá */ }
adb('install', '-r', resolve('celular/android/app/build/outputs/apk/debug/app-debug.apk'));
adb('install', '-r', resolve('celular/android/alvo/build/outputs/apk/debug/alvo-debug.apk'));
sh('settings put global window_animation_scale 1; settings put system screen_off_timeout 1800000; input keyevent 82; wm dismiss-keyguard');
sh(sem3d ? 'echo "_ --disable-webgl --disable-webgl2" > /data/local/tmp/webview-command-line' : 'rm -f /data/local/tmp/webview-command-line');
limpar();
sh(`am start -W -n ${APP}/.MainActivity`);
await ligar();

await teste('abre, mostra as boas-vindas e não tem erro na página', async () => {
  await ate('a página ficar pronta', () => js('Boolean(window.menoliTeste && document.querySelector(".veu"))'), 40_000);
  await dormir(1500);
  foto('1-boas-vindas');
  const s = await pedir('sobre');
  igual(await js('Boolean(document.querySelector(".nucleo-simples"))'), sem3d, 'O desenho simples só entra no lugar do 3D.');
  igual([s.ok.sistema, s.ok.mao, s.ok.app], ['android', sdk < 30 ? 'antigo' : 'desligada', JSON.parse(readFileSync('package.json', 'utf8')).version]);
  igual(erros, []);
});
await enviar({ tipo: 'configurar', config: { primeiraVez: false, cerebro: 'ollama', provedores: { ollama: { url: `${IA}/v1`, modelo: 'teste' } }, voz: { falar: 'desligado' }, usarTela: true, verTela: true } });

await teste('conversa com a IA da rede de casa', async () => {
  ia.roteiro = [() => ({ texto: 'Oi! Aqui é o Menoli do celular.' })];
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
  await pronta();
  igual(await js('[menoliTeste.estado().retrato.notas.length, menoliTeste.estado().retrato.config.cerebro]'), [1, 'ollama']);
});

await teste('a chave só vai para o endereço dela, e a página não a recebe', async () => {
  igual(await pedir('chave', { id: 'teste', origem: IA, valor: 'segredo-123' }), { ok: null });
  igual((await pedir('chaves')).ok, [{ id: 'teste', origem: IA }]);
  verdade(!sh(`run-as ${APP} cat shared_prefs/chaves.xml`).includes('segredo-123'), 'A chave está legível no disco.');
  const r = await pedir('buscar', { n: 9001, url: `${IA}/eco`, metodo: 'GET', cabecalhos: { authorization: 'Bearer {{chave teste}}' } });
  igual(r.ok?.status, 200);
  const eco = ia.pedidos.findLast((p) => p.url === '/eco');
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
  igual((await pedir('buscar', { n: 9104, url: 'file:///etc/hosts', metodo: 'GET', cabecalhos: {} })).erro, 'endereco');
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
  await abrirConfiguracoes();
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
  const guardados = () => sh(`run-as ${APP} cat shared_prefs/avisos.xml`);
  // Filtrar aqui, e não no celular: num emulador que já está falhando, o "grep" dele também cai.
  const achar = (comando, o_que) => { try { return sh(comando).split('\n').filter((l) => o_que.test(l)).slice(-40).join('\n') || 'nada'; } catch (e) { return `não li: ${String(e.message).slice(0, 200)}`; } };
  // A página manda a lista dela quando algo muda. Por isso a de teste só vai depois que ela sossega.
  // Em um emulador lento, fechar o aplicativo leva segundos: com uma hora curta, ele era fechado bem no meio do aviso.
  await dormir(1500);
  // O "forçar parada" de um teste anterior apaga o despertador por um aviso do sistema. No emulador lento ele chegava depois deste pedido, e levava a hora nova junto.
  sh('timeout 60 cmd activity wait-for-broadcast-idle > /dev/null 2>&1 || true');
  await pedir('avisos', { lista: [{ id: 'l-x', quando: Date.now() + 25_000, titulo: 'Menoli', texto: 'Beber água agora' }, { id: 'r-y', quando: Date.now() + 24_000, titulo: 'Rotina', texto: 'Toque', repetir: 'diario' }] });
  sh('input keyevent 3');
  // Fechado de verdade, mas sem "forçar parada": esse botão desliga até o despertador do aplicativo.
  await dormir(1200);
  verdade(/l-x/.test(guardados()), `A lista de teste sumiu antes da hora: ${guardados()}`);
  verdade(achar('dumpsys alarm', new RegExp(APP)) !== 'nada', 'O despertador do sistema não foi marcado.');
  // O "am kill" não fecha quem acabou de sair da frente, e a página viva trocaria a lista de teste pela dela.
  for (let i = 0; i < 20 && sh(`pidof ${APP} || true`).trim(); i++) { sh(`run-as ${APP} kill -9 $(pidof ${APP}) || true`); await dormir(250); }
  igual(sh(`pidof ${APP} || true`).trim(), '');
  verdade(/l-x/.test(guardados()), `A lista de teste sumiu ao fechar: ${guardados()}`);
  try { await ate('a notificação', () => /Beber (?:á|\S+)gua agora/.test(sh('dumpsys notification --noredact')), 90_000); }
  catch (e) {
    console.log(`      Guardado: ${guardados()}\n      Agora: ${Date.now()}, no celular: ${sh('date +%s').trim()}\n      Despertador: ${achar('dumpsys alarm', new RegExp(APP))}\n      Sistema: ${achar('logcat -d -b main,system,events,crash', /(?:am_proc|am_kill|am_crash|am_anr|broadcast|Alarm|DEBUG|Zygote).*menoli\.menoli|menoli\.menoli.*(?:died|Killing|Start proc|crash)|libc.*Fatal/i)}`);
    throw e;
  } finally {
    // Sem isto, os testes seguintes falariam com um aplicativo fechado.
    const sobrou = guardados();
    sh(`am start -W -n ${APP}/.MainActivity`);
    await ligar();
    await pronta();
    sh('service call notification 1');
    verdade(/r-y/.test(sobrou), 'A rotina diária sumiu depois de avisar.');
  }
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

  /** Quanto cada pedido ao Android demora: aqui aparece o que deixa a mãozinha lenta. */
  await js(`(() => { const p = menoliTeste.ponte, de = p.pedir.bind(p); window.tempos = {}; p.pedir = async (f, a) => { const t = performance.now(); try { return await de(f, a); } finally { (tempos[f + (a?.fazer ? '.' + a.fazer : '')] ??= []).push(Math.round(performance.now() - t)); } }; })()`);
  await teste('com a IA: vê a tela, escreve, aperta a busca, marca, arrasta e rola', async () => {
    await arrumar();
    let vista;
    ia.roteiro = [
      ({ texto, imagem }) => { vista = imagem; return { fazer: [['escrever', { ...doTexto(texto, 'Pesquisar nome'), texto: 'Ana Souza' }]] }; },
      () => { foto('5-escrevendo'); return { fazer: [['tecla', { tecla: 'enter' }]] }; },
      ({ texto }) => ({ fazer: [['clicar', { ...doTexto(texto, 'Receber novidades'), o_que: 'a caixa de novidades' }]] }),
      ({ texto }) => ({ fazer: [['escrever', { ...doTexto(texto, 'Pesquisar nome'), texto: 'Bia', limpar: true }]] }),
      () => ({ fazer: [['rolar', { para: 'baixo', quanto: 10 }], ['rolar', { para: 'baixo', quanto: 10 }], ['rolar', { para: 'baixo', quanto: 10 }]] }),
      ({ texto }) => { foto('6-rolou'); return { fazer: [['clicar', { ...doTexto(texto, 'Fim da lista'), o_que: 'o fim da lista' }]] }; },
      () => ({ fazer: [['rolar', { para: 'cima', quanto: 10 }], ['rolar', { para: 'cima', quanto: 10 }], ['rolar', { para: 'cima', quanto: 10 }], ['rolar', { para: 'cima', quanto: 10 }]] }),
      ({ texto }) => ({ fazer: [['clicar', { ...doTexto(texto, 'Dizer olá'), jeito: 'direito', o_que: 'segurar o botão de olá' }]] }),
      () => ({ fazer: [['pronto', { resumo: 'Fiz tudo no Alvo.', conseguiu: true }]] }),
    ];
    await dizer('usa a tela: escreve Ana Souza no nome, pesquisa, marca as novidades e vai até o fim da lista');
    await respondeu(/Fiz tudo no Alvo/, 240_000);
    console.log(`      Tempos em ms: ${JSON.stringify(await js('tempos'))}`);
    igual(doAlvo(), ['enter Ana Souza', 'caixa true', 'tocou Fim da lista', 'segurou Dizer olá']);
    writeFileSync(join(fotos, '4-o-que-a-ia-ve.jpg'), Buffer.from(vista, 'base64'));
    await ate('voltar para o Menoli ou avisar', () => /Fiz tudo no Alvo/.test(sh('dumpsys notification --noredact')) || naFrente() === APP);
  });

  await teste('enviar pergunta antes, e sem o sim nada acontece', async () => {
    await arrumar();
    const passos = () => [({ texto }) => ({ fazer: [['clicar', { ...doTexto(texto, 'Enviar'), o_que: 'enviar o formulário' }]] }), () => ({ fazer: [['pronto', { resumo: 'Acabei aqui.', conseguiu: true }]] })];
    ia.roteiro = passos();
    await dizer('usa a tela e preenche esse formulário pra mim');
    const p = await cartao(false);
    verdade(/Enviar/.test(p.detalhe), `O cartão não diz o que vai tocar: ${p.detalhe}`);
    await respondeu(/Acabei aqui/);
    igual(doAlvo().filter((l) => l.startsWith('enviou')), []);
    await arrumar();
    ia.roteiro = passos();
    await dizer('usa a tela e preenche esse formulário pra mim de novo');
    await ate('o Menoli voltar com o cartão', async () => naFrente() === APP && await js('Boolean(menoliTeste.estado().confirmacao)'));
    await dormir(500);
    foto('7-cartao');
    await cartao(true);
    await ate('o envio', () => doAlvo().some((l) => l.startsWith('enviou')));
    // Sem isto, o próximo teste começa com a mãozinha ainda ocupada com este.
    await respondeu(/Acabei aqui/);
  });

  await teste('nunca escreve em um campo de senha', async () => {
    await arrumar();
    const ditos = [];
    ia.roteiro = [
      ({ texto }) => ({ fazer: [['escrever', { ...doTexto(texto, 'Sua senha'), texto: 'abc123' }]] }),
      ({ p }) => { ditos.push(JSON.stringify(p.messages.slice(-3))); return { fazer: [['pronto', { resumo: 'Não deu.', conseguiu: false }]] }; },
    ];
    await dizer('usa a tela e preenche a senha com abc123');
    await respondeu(/Não deu/);
    verdade(/só a pessoa preenche/.test(ditos.join()), `A IA não soube por quê: ${ditos.join().slice(0, 400)}`);
  });

  await teste('não fotografa um aplicativo que proíbe', async () => {
    const ja = ia.pedidos.length;
    sh(`am start -W -n ${ALVO}/.Secreto`);
    await dormir(700);
    await abrirMenoli();
    // Se uma foto escapar, ela vai para o registro: mostra o que a IA veria.
    ia.roteiro = [({ texto, imagem }) => { if (imagem) writeFileSync(join(fotos, 'falha-escapou.png'), Buffer.from(imagem, 'base64')); console.log(`      Chegou na IA: ${texto.slice(0, 300)}`); return { fazer: [['pronto', { resumo: 'Vi a tela.', conseguiu: true }]] }; }];
    await dizer('usa a tela e me diz o saldo');
    await respondeu(/não deixa ninguém ver a tela|Vi a tela/);
    ia.roteiro = [];
    igual(ia.pedidos.slice(ja).filter((p) => p.corpo.includes('images')).length, 0, 'Uma foto saiu do celular.');
  });

  const trabalhando = async () => {
    await arrumar();
    ia.roteiro = Array.from({ length: 80 }, (_, i) => () => ({ fazer: [['rolar', { para: i % 2 ? 'cima' : 'baixo', quanto: 3 }]] }));
    await dizer('usa a tela e fica rolando essa lista sem parar');
    await ate('a faixa de parar', () => /Parar o Menoli/.test(sh('dumpsys window windows')));
    await dormir(2500);
  };
  const parou = async () => {
    await respondeu(/Parei/);
    await dormir(400);
    verdade(!/Parar o Menoli/.test(sh('dumpsys window windows')), 'A faixa ficou na tela.');
    const restam = ia.roteiro.length;
    await dormir(2500);
    igual(ia.roteiro.length, restam, 'Ele continuou pedindo ações.');
    ia.roteiro = [];
  };
  // Pela entrada de verdade: o que vem do comando `input` não passa pelos serviços de acessibilidade, e um dedo passa.
  const aparelhos = () => sh('getevent -pl 2>/dev/null').split(/^add device \d+: /m).slice(1).map((d) => ({ onde: d.split('\n')[0].trim(), d }));
  const eventos = (onde, ...lista) => sh(`su 0 sh -c '${lista.map((e) => `sendevent ${onde} ${e}`).join('; ')}'`);
  const apertarVolume = () => {
    const teclados = aparelhos().filter((a) => a.d.includes('KEY_VOLUMEDOWN'));
    verdade(teclados.length > 0, 'Este celular simulado não tem tecla de volume.');
    for (const a of teclados) for (const v of [1, 0]) eventos(a.onde, `1 114 ${v}`, '0 0 0');
  };
  const tocar = (x, y) => {
    const tela = aparelhos().filter((a) => a.d.includes('ABS_MT_POSITION_X')).sort((a, b) => a.onde.localeCompare(b.onde, 'en', { numeric: true })).find((a) => /multi_touch_1"|touch/i.test(a.d));
    verdade(tela, 'Este celular simulado não tem tela de toque.');
    const maximo = (eixo) => Number(new RegExp(`${eixo}\\s*:.*?max (\\d+)`).exec(tela.d)[1]);
    const [, l, a] = /(\d+)x(\d+)/.exec(sh('wm size').split('\n').at(-1)).map(Number);
    const tem = (e) => tela.d.includes(e);
    eventos(tela.onde, '3 47 0', '3 57 77', `3 53 ${Math.round(x / l * maximo('ABS_MT_POSITION_X'))}`, `3 54 ${Math.round(y / a * maximo('ABS_MT_POSITION_Y'))}`, ...(tem('ABS_MT_PRESSURE') ? ['3 58 50'] : []), ...(tem('BTN_TOUCH') ? ['1 330 1'] : []), '0 0 0', '3 57 -1', ...(tem('BTN_TOUCH') ? ['1 330 0'] : []), '0 0 0');
    return tela.onde;
  };
  await teste('o botão Parar para na hora', async () => {
    await trabalhando();
    foto('8-faixa');
    const [l] = sh('wm size').match(/(\d+)x\d+/)?.slice(1).map(Number) ?? [1080];
    const dp = Number(/(\d+)/.exec(sh('wm density').split('\n').at(-1))[1]) / 160;
    console.log(`      Toque em ${tocar(l - 45 * dp, 27 * dp)}`);
    await parou();
  });
  await teste('a tecla de volume também para', async () => {
    await trabalhando();
    apertarVolume();
    await parou();
  });
  await teste('desligar a Acessibilidade no meio também para', async () => {
    await trabalhando();
    sh('settings delete secure enabled_accessibility_services');
    await respondeu(/sumiu da tela|Parei|parou/);
  });
}

// O teste de antes termina em outro aplicativo, e o Android segura a página de quem não está na frente.
await abrirMenoli();
await teste('conecta no PC e manda nele', () => mandarNoPc(js, conversa(js), '10.0.2.2', foto));

await teste('nenhum erro na página até aqui', async () => { igual(erros, []); });
await teste('nenhuma queda do aplicativo', async () => { const q = adb('logcat', '-d', '-b', 'crash'); verdade(!q.includes(APP), q.slice(0, 1500)); });

ws.close();
ia.fechar();
sair();
