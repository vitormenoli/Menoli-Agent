// Abre o aplicativo em um iPhone simulado, em um Mac, e confere pedidos inteiros.
// Uso: node celular/ios/testar.mjs <pasta das fotos>. Antes: montar.sh simulador. A IA é de mentira e roda neste computador.
import { execFileSync } from 'node:child_process';
import { createServer } from 'node:http';
import { existsSync, mkdirSync, readFileSync, readdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { ate, contagem, conversa, dormir, iaDeMentira, igual, mandarNoPc, verdade } from '../apoio.mjs';

const APP = 'com.vitormenoli.menoli';
const fotos = resolve(process.argv[2] ?? 'fotos-iphone');
mkdirSync(fotos, { recursive: true });
const simctl = (...a) => execFileSync('xcrun', ['simctl', ...a], { encoding: 'utf8', maxBuffer: 64e6, timeout: 300_000, stdio: ['ignore', 'pipe', 'pipe'] }).trim();

const aparelhos = Object.entries(JSON.parse(simctl('list', 'devices', 'available', '-j')).devices).filter(([s]) => s.includes('iOS'))
  .flatMap(([s, l]) => l.map((d) => ({ ...d, sistema: Number(/iOS-(\d+)/.exec(s)?.[1] ?? 0) }))).filter((d) => d.name.startsWith('iPhone')).sort((a, b) => b.sistema - a.sistema);
const eu = aparelhos.find((d) => d.state === 'Booted') ?? aparelhos[0];
if (!eu) throw new Error('Nenhum iPhone simulado neste Mac.');
console.log(`${eu.name}, iOS ${eu.sistema}`);
if (eu.state !== 'Booted') simctl('boot', eu.udid);
simctl('bootstatus', eu.udid, '-b');
const foto = (nome) => simctl('io', eu.udid, 'screenshot', join(fotos, `${nome}.png`));

const ia = await iaDeMentira();
const IA = `http://127.0.0.1:${ia.porta}`;

// ------------------------------------------------------------ a página por dentro

/** O aplicativo de teste vem buscar cada expressão aqui e traz o valor de volta. */
const fila = [];
const esperando = new Map();
let livre = null;
let numero = 0;
/** Quantas vezes o aplicativo foi aberto. Cada vez tem o próprio endereço. */
let abertura = 0;
const mandar = () => { if (livre && fila.length) { livre.end(JSON.stringify(fila.shift())); livre = null; } };
const posto = createServer((req, res) => {
  // O último pedido do aplicativo que acabou de ser fechado pode chegar depois do novo já estar aberto, e o que fosse para ele se perderia.
  if (!req.url.startsWith(`/${abertura}/`)) { res.destroy(); return; }
  if (req.url.endsWith('/proximo')) { livre?.end(); livre = res; res.on('close', () => { if (livre === res) livre = null; }); mandar(); return; }
  let corpo = '';
  req.on('data', (d) => { corpo += d; });
  req.on('end', () => { res.end(); const r = JSON.parse(corpo); esperando.get(r.id)?.(r); esperando.delete(r.id); });
});
await new Promise((ok) => posto.listen(0, '127.0.0.1', ok));
/** Na primeira vez que abre, o iPhone simulado demora. Depois disso, um minuto calado é um pedido perdido. */
let prazoDaPagina = 300_000;
const js = (expressao) => new Promise((ok, nao) => {
  const id = ++numero;
  const prazo = setTimeout(() => { esperando.delete(id); const i = fila.findIndex((p) => p.id === id); if (i >= 0) fila.splice(i, 1); nao(new Error('A página não respondeu.')); }, prazoDaPagina);
  esperando.set(id, (r) => { clearTimeout(prazo); if ('erro' in r) nao(new Error(r.erro)); else ok(JSON.parse(r.valor)); });
  fila.push({ id, js: expressao });
  mandar();
});
const { pedir, enviar, dizer, respostas, respondeu, pronta, abrirConfiguracoes } = conversa(js);

/** O número do processo diz se é o mesmo Menoli de antes ou se ele abriu do zero. */
let processo = '';
const chamar = (...opcoes) => {
  const saiu = execFileSync('xcrun', ['simctl', 'launch', ...opcoes, eu.udid, APP], { encoding: 'utf8', env: { ...process.env, SIMCTL_CHILD_MENOLI_SEM_3D: '1', SIMCTL_CHILD_MENOLI_TESTE: `http://127.0.0.1:${posto.address().port}/${abertura}` }, timeout: 300_000 });
  return /: (\d+)/.exec(saiu)?.[1] ?? '';
};
const abrir = async () => {
  livre?.destroy(); livre = null;
  abertura++;
  processo = chamar('--terminate-running-process');
  await pronta();
};
/** O iPhone pode fechar um aplicativo que está atrás de outro. Aí ele abre do zero, e precisa saber de novo que está em teste. */
const voltar = async () => {
  const novo = chamar();
  if (novo !== processo) {
    console.log(`      O iPhone tinha fechado o Menoli atrás do outro aplicativo (${processo} virou ${novo}).`);
    try { console.log(simctl('spawn', eu.udid, 'log', 'show', '--last', '3m', '--style', 'compact', '--predicate', `(process == "runningboardd" OR process == "SpringBoard") AND eventMessage CONTAINS "${processo}" AND (eventMessage CONTAINS[c] "terminat" OR eventMessage CONTAINS[c] "exit")`).split('\n').slice(-12).map((l) => `      ${l.slice(0, 300)}`).join('\n')); } catch { /* sem o registro, fica só o aviso */ }
    processo = novo;
  }
  await pronta();
};
/** Fechar para liberar memória é do iPhone. Um relatório de queda quer dizer que o erro é do Menoli. */
const quedas = () => { const p = join(homedir(), 'Library/Logs/DiagnosticReports'); return existsSync(p) ? readdirSync(p).filter((n) => /^Menoli.*\.ips$/.test(n)) : []; };
const jaCaiu = quedas();
const pasta = () => join(simctl('get_app_container', eu.udid, APP, 'data'), 'Library/Application Support/menoli');

// ------------------------------------------------------------ os testes

/** A biblioteca do desenho 3D reclama antes de o Menoli trocar para o desenho simples. */
const ERROS = 'errosDoTeste.filter((e) => !e.includes("THREE.WebGLRenderer"))';
const { teste, sair } = contagem(async (n) => {
  foto(`falha-${n}`);
  console.log(`      Respostas: ${JSON.stringify((await respostas()).slice(-2))}. Erros: ${JSON.stringify(await js(ERROS))}`);
  ia.roteiro = [];
  await enviar({ tipo: 'cancelar' });
});
const semErros = async () => igual(await js(ERROS), []);

try { simctl('uninstall', eu.udid, APP); } catch { /* não estava lá */ }
simctl('install', eu.udid, resolve('celular/ios/saida/simulador/Menoli.app'));
await abrir();
// Sem isto, a pergunta de localização do Mapas aparece por cima do Menoli no meio dos outros testes.
try { simctl('privacy', eu.udid, 'grant', 'location', 'com.apple.Maps'); } catch (e) { console.log(`Sem liberar a localização do Mapas: ${e.message.split('\n')[0]}`); }

await teste('abre, mostra as boas-vindas e não tem erro na página', async () => {
  await ate('as boas-vindas', () => js('Boolean(document.querySelector(".veu"))'));
  await dormir(1500);
  foto('1-boas-vindas');
  const s = (await pedir('sobre')).ok;
  igual([s.sistema, s.mao, s.app, s.microfone, s.avisos], ['iphone', 'nao_existe', JSON.parse(readFileSync('package.json', 'utf8')).version, false, false]);
  igual(await js('[isSecureContext, innerWidth > 300, location.href]'), [true, true, 'menoli://localhost/celular.html']);
  await semErros();
});
// O iPhone simulado que acabou de ligar ainda trava por mais de um minuto enquanto arruma a casa dele.
prazoDaPagina = 60_000;
await enviar({ tipo: 'configurar', config: { primeiraVez: false, cerebro: 'ollama', provedores: { ollama: { url: `${IA}/v1`, modelo: 'teste' } }, voz: { falar: 'desligado' } } });

await teste('conversa com a IA da rede de casa', async () => {
  ia.roteiro = [() => ({ texto: 'Oi! Aqui é o Menoli do iPhone.' })];
  await dizer('oi, tudo bem com você?');
  await respondeu(/Menoli do iPhone/);
  await dormir(600);
  foto('2-conversa');
  await semErros();
});

await teste('guarda tudo e abre de novo com a conversa e as escolhas', async () => {
  await dizer('anota aí: comprar pilha');
  const arquivo = join(pasta(), 'dados.json');
  await ate('a nota ficar guardada', () => existsSync(arquivo) && JSON.parse(readFileSync(arquivo, 'utf8')).notas.length === 1);
  await abrir();
  igual(await js('[menoliTeste.estado().retrato.notas.length, menoliTeste.estado().retrato.config.cerebro]'), [1, 'ollama']);
  igual((await pedir('ler', { nome: '../../segredo' })).erro, 'nome');
  igual((await pedir('ler', { nome: 'nao-tem.json' })).ok, null);
});

await teste('a chave só vai para o endereço dela, e a página não a recebe', async () => {
  igual(await pedir('chave', { id: 'teste', origem: IA, valor: 'segredo-123' }), { ok: null });
  igual((await pedir('chaves')).ok, [{ id: 'teste', origem: IA }]);
  igual((await pedir('buscar', { n: 9001, url: `${IA}/eco`, metodo: 'GET', cabecalhos: { authorization: 'Bearer {{chave teste}}' } })).ok?.status, 200);
  const eco = ia.pedidos.findLast((p) => p.url === '/eco');
  igual([eco.cabecalhos.authorization, eco.cabecalhos['user-agent'].startsWith('Menoli/'), eco.cabecalhos.cookie], ['Bearer segredo-123', true, undefined]);
  igual((await pedir('buscar', { n: 9002, url: 'https://example.com/', metodo: 'GET', cabecalhos: { authorization: 'Bearer {{chave teste}}' } })).erro, 'chave');
  igual((await pedir('buscar', { n: 9003, url: `${IA}/desvio`, metodo: 'GET', cabecalhos: {} })).ok?.status, 302);
  igual((await pedir('buscar', { n: 9004, url: `${IA}/eco`, metodo: 'GET', cabecalhos: {} })).ok?.cabecalhos['set-cookie'], undefined);
  igual(ia.pedidos.findLast((p) => p.url === '/eco').cabecalhos.cookie, undefined, 'O biscoito voltou.');
  await pedir('chave', { id: 'teste', origem: IA, valor: '' });
  igual((await pedir('chaves')).ok, []);
});

await teste('uma página pública não leva à rede de casa, e sem criptografia só a rede de casa', async () => {
  igual((await pedir('buscar', { n: 9101, url: `${IA}/eco`, metodo: 'GET', cabecalhos: {}, publico: true })).erro, 'rede_particular');
  igual((await pedir('buscar', { n: 9102, url: 'http://[::1]:1/', metodo: 'GET', cabecalhos: {}, publico: true })).erro, 'rede_particular');
  igual((await pedir('buscar', { n: 9103, url: 'http://example.com/', metodo: 'GET', cabecalhos: {} })).erro, 'rede_particular');
  igual((await pedir('buscar', { n: 9104, url: 'file:///etc/hosts', metodo: 'GET', cabecalhos: {} })).erro, 'endereco');
  igual((await pedir('buscar', { n: 9105, url: 'https://example.com/', metodo: 'GET', cabecalhos: {}, publico: true })).ok?.status, 200, 'Página pública de verdade.');
});

await teste('a página sozinha não fala com a internet nem roda código de fora', async () => {
  igual(await js(`fetch('${IA}/eco').then(() => 'passou', () => 'barrado')`), 'barrado');
  igual(await js(`(() => { try { return new Function('return 1')(); } catch { return 'barrado'; } })()`), 'barrado');
  await js('void (errosDoTeste.length = 0)');
});

await teste('abre um aplicativo pelo nome e conta o estado do iPhone', async () => {
  await dizer('como está a bateria?');
  await respondeu(/bateria/i);
  const e = (await pedir('estado')).ok;
  verdade(e.ramTotal > 1e9 && e.ramUsada > 0 && e.discoTotal > e.discoLivre && e.discoLivre > 0 && e.ligadoHa > 0 && ['wifi', 'outra'].includes(e.rede), `Estado estranho: ${JSON.stringify(e)}`);
  igual((await pedir('abrir_app', { pacote: 'nao-existe-mesmo://' })).erro, 'nao_existe');
  igual((await pedir('abrir', { url: 'javascript:alert(1)' })).erro, 'endereco');
  await dizer('abre o Mapas');
  await respondeu(/Mapas/);
  await dormir(1500);
  foto('4-abriu-mapas');
  try { simctl('terminate', eu.udid, 'com.apple.Maps'); } catch { /* já fechou */ }
  await voltar();
  await dormir(800);
  await semErros();
});

await teste('as configurações cabem na tela', async () => {
  await abrirConfiguracoes();
  foto('3-configuracoes');
  verdade(await js('document.documentElement.scrollWidth <= innerWidth'), 'A página passa da largura da tela.');
  await js('document.querySelector("dialog[open]").dispatchEvent(new Event("cancel", { cancelable: true }))');
  await ate('a janela fechar', () => js('!document.querySelector("dialog[open]")'));
});

await teste('um lembrete chega com o Menoli fechado', async () => {
  igual((await pedir('teste_avisos_mudos')).ok, true);
  // Em uma máquina ocupada, fechar o aplicativo já levou mais de meio minuto. Aí o aviso toca com ele aberto, e a tentativa não vale: vai outra, com mais folga.
  for (const folga of [20_000, 90_000]) {
    const agora = Date.now(), texto = `Beber água em ${folga / 1000} segundos`;
    igual(await pedir('avisos', { lista: [{ id: 'l-x', quando: agora + folga, titulo: 'Menoli', texto }] }), { ok: null });
    simctl('terminate', eu.udid, APP);
    const aTempo = Date.now() < agora + folga - 2_000;
    if (aTempo) await dormir(Math.max(0, agora + folga + 3_000 - Date.now()));
    // Aberto de novo em qualquer caso: sem ele, todos os testes seguintes falhariam juntos.
    await abrir();
    if (aTempo) return ate('a notificação aparecer', async () => (await pedir('teste_mostrados')).ok.includes(texto), 20_000);
  }
  throw new Error('O Menoli demorou demais para fechar nas duas vezes, e este teste não valeu.');
});

await teste('os lembretes que repetem ficam marcados na hora certa', async () => {
  const agora = Date.now();
  const daqui = (dias) => { const d = new Date(agora); d.setDate(d.getDate() + dias); return d.getTime() + 60_000; };
  igual(await pedir('avisos', { lista: [
    { id: 'l-x', quando: agora + 3_600_000, titulo: 'Menoli', texto: 'Beber água agora' }, { id: 'r-hoje', quando: daqui(0), titulo: 'Rotina', texto: 'Toque', repetir: 'diario' },
    { id: 'r-semana', quando: daqui(3), titulo: 'Rotina', texto: 'Toque', repetir: 'semanal' }, { id: 'r-depois', quando: daqui(5), titulo: 'Rotina', texto: 'Toque', repetir: 'diario' },
  ] }), { ok: null });
  const marcados = Object.fromEntries((await pedir('teste_marcados')).ok.map((m) => [m.id, m]));
  igual(Object.keys(marcados).sort(), ['l-x', 'r-depois', 'r-hoje', 'r-semana']);
  igual([marcados['r-hoje'].repete, marcados['r-semana'].repete, marcados['r-depois'].repete], [true, true, false]);
  verdade(Math.abs(marcados['r-semana'].quando - daqui(3)) < 61_000 && Math.abs(marcados['r-depois'].quando - daqui(5)) < 61_000, `Hora errada: ${JSON.stringify(marcados)}`);
});

await teste('fala com a voz do iPhone', async () => {
  const vozes = (await pedir('vozes')).ok;
  console.log(`      vozes: ${vozes.map((v) => `${v.nome} ${v.lang}`).join(', ')}`);
  verdade(vozes.length && vozes[0].lang === 'pt-BR', 'Nenhuma voz do Brasil.');
  await js(`void (window.ditas = [], menoliTeste.ponte.em('fala', (e) => ditas.push(e.ev)))`);
  igual((await pedir('falar', { id: 500, texto: 'Oi, eu sou o Menoli.', voz: vozes[0].id, lang: 'pt-BR', ritmo: 1, tom: 1, volume: 1 })).erro, undefined);
  // Na primeira vez, o simulador de uma máquina ocupada leva mais de 40 segundos só para carregar a voz.
  try { await ate('a fala acabar', () => js('ditas.includes("acabou") || ditas.includes("erro")'), 120_000); } catch (e) { throw new Error(`${e.message} Chegou: ${await js('ditas.join(", ") || "nada"')}`, { cause: e }); }
  igual(await js('[ditas[0], ditas.at(-1)]'), ['comecou', 'acabou']);
});

await teste('sem a permissão do microfone ele diz por quê, e não cai', async () => {
  igual((await pedir('ouvir', { n: 1, lang: 'pt-BR', local: false })).erro, 'negado');
  igual((await pedir('nao_existe_mesmo')).erro, 'nao_existe');
});

await teste('conecta no PC e manda nele', () => mandarNoPc(js, conversa(js), '127.0.0.1', foto));

await teste('nenhum erro na página até aqui', semErros);

await teste('o aplicativo não caiu nenhuma vez', async () => {
  const novas = quedas().filter((n) => !jaCaiu.includes(n));
  for (const n of novas) console.log(readFileSync(join(homedir(), 'Library/Logs/DiagnosticReports', n), 'utf8').split('\n').slice(0, 120).join('\n'));
  igual(novas, []);
});

try { simctl('terminate', eu.udid, APP); } catch { /* já fechou */ }
posto.close();
ia.fechar();
sair();
