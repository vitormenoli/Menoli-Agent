import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { WebSocket } from 'ws';
import { MAX_ANEXO, MAX_ANEXOS } from '../nucleo/anexos';
import { emLinhas } from '../nucleo/etapas';
import { AJUDA, disseSim, lerArgumentos, semComandos, type AgenteNoTerminal, type DoTerminal, type ParaTerminal } from '../nucleo/linhaDeComando';
import { pedidoNoProjeto } from '../nucleo/noProjeto';
import { pedidoDePlano } from '../nucleo/plano';
import type { PedidoConfirmacao } from '../nucleo/protocolo';

/**
 * O comando `menoli`. Só conversa com o aplicativo aberto, pelo mesmo endereço local da tela.
 * No Windows quem fala com o console é o script de servidor/comandoNoPc.ts, porque o Menoli.exe é programa de janela. Ele
 * avisa em MENOLI_TTY se há uma pessoa no teclado.
 */
const args = process.argv.slice(2);
const comPessoa = process.env.MENOLI_TTY ? process.env.MENOLI_TTY === '1' : Boolean(process.stdin.isTTY && process.stdout.isTTY);
const pinta = (codigo: string, t: string): string => (comPessoa && !process.env.NO_COLOR ? `\u001b[${codigo}m${t}\u001b[0m` : t);
const fraco = (t: string): string => pinta('2', t);
const escrever = (t: string): void => { process.stdout.write(t); };
const linha = (t = ''): void => escrever(`${t}\n`);
/** Fora da resposta, para `menoli "..." > arquivo` guardar só ela. */
const aviso = (t: string): void => { if (comPessoa) linha(t); else process.stderr.write(`${t}\n`); };
let saindo = false;
/** Espera a saída chegar inteira antes de fechar. */
const sair = (codigo: number): void => {
  if (saindo) return;
  saindo = true;
  process.stdout.write('', () => process.stderr.write('', () => process.exit(codigo)));
};
const desistir = (porque: string): void => { if (saindo) return; process.stderr.write(`${porque}\n`); sair(1); };

/** O script do Windows só lê o teclado quando este lado pede, para nunca ficar preso esperando uma linha na hora de sair. */
let pediu = false;
function pedirLinha(): void {
  if (process.env.MENOLI_TTY !== '1' || pediu) return;
  pediu = true;
  process.stderr.write('?\n');
}
const linhas: Array<(l: string | null) => void> = [];
let fechou = false;
function ouvirTeclado(): void {
  const r = createInterface({ input: process.stdin, terminal: false });
  r.on('line', (l) => { pediu = false; linhas.at(-1)?.(l); });
  // O terminal foi fechado, ou a pessoa apertou Ctrl+C.
  r.on('close', () => { fechou = true; if (linhas.length) linhas.at(-1)!(null); else sair(130); });
}
const proximaLinha = (): Promise<string | null> => (fechou ? Promise.resolve(null) : new Promise((ok) => { linhas.push((l) => { linhas.pop(); ok(l); }); pedirLinha(); }));

const ESTADOS: Record<AgenteNoTerminal['estado'], string> = { rodando: 'trabalhando', esperando: 'esperando a sua permissão na janela do Menoli', pronto: 'terminou', erro: 'parou com erro', parado: 'parado', '': 'parado' };
function mostrarAgentes(agentes: AgenteNoTerminal[]): void {
  if (!agentes.length) return linha('Você ainda não tem agentes. Diga, por exemplo: menoli "cria um agente que revisa código"');
  for (const a of agentes) linha(semComandos(`${a.nome}: ${ESTADOS[a.estado]}${a.andamento ? ` (${a.andamento.toLowerCase()})` : ''}${a.pedido ? `, no pedido "${a.pedido.slice(0, 100).replace(/\s+/g, ' ')}"` : `. ${a.faz}`}`));
}

async function main(): Promise<void> {
  const uso = lerArgumentos(args);
  if (uso.fazer === 'ajuda') return linha(AJUDA);
  if (uso.fazer === 'versao') return linha((JSON.parse(readFileSync(join(__dirname, '..', 'package.json'), 'utf8')) as { version: string }).version);
  if (uso.fazer === 'erro') return desistir(uso.porque);
  if (process.env.MENOLI_DENTRO) return desistir('Este comando já está rodando dentro do Menoli.');
  if (uso.fazer === 'conversa' && !comPessoa) return desistir('Para conversar, use um terminal de verdade. Para um pedido só: menoli "o que fazer"');

  let sessao: { porta: number; token: string };
  try { sessao = JSON.parse(readFileSync(join(resolve(process.env.MENOLI_DADOS || join(homedir(), '.menoli')), 'sessao.json'), 'utf8')) as typeof sessao; } catch { return desistir('O Menoli não está aberto. Abra o aplicativo e tente de novo.'); }

  const anexos: string[] = [];
  if (uso.fazer === 'pedido' && uso.entrada) {
    if (comPessoa) return desistir('Não veio nada por |. Exemplo: git diff | menoli "explica" -');
    process.stdin.setEncoding('utf8');
    let tudo = '';
    for await (const t of process.stdin) { tudo += t as string; if (tudo.length > MAX_ANEXO * MAX_ANEXOS) return desistir('O que veio por | é grande demais.'); }
    for (let i = 0; i < tudo.length; i += MAX_ANEXO) anexos.push(tudo.slice(i, i + MAX_ANEXO));
  } else if (comPessoa) ouvirTeclado();

  const origem = `127.0.0.1:${sessao.porta}`;
  const s = new WebSocket(`ws://${origem}/terminal`, { origin: `http://${origem}`, handshakeTimeout: 4000 });
  const mandar = (m: DoTerminal): void => s.send(JSON.stringify(m));
  let pronto = false;
  let negou = false;
  let saiu = '';
  let acabou: ((erro: boolean) => void) | null = null;
  let listou: (() => void) | null = null;
  let cartao = '';
  let etapas: string[] = [];
  s.on('error', () => { if (!pronto) desistir('O Menoli não está aberto. Abra o aplicativo e tente de novo.'); });
  s.on('close', () => desistir(pronto ? '\nO Menoli foi fechado.' : 'O Menoli não aceitou a conexão. Feche e abra o aplicativo.'));

  const perguntar = async (p: PedidoConfirmacao): Promise<void> => {
    if (saiu && !saiu.endsWith('\n')) linha();
    aviso(`\n${pinta('1', semComandos(`${p.titulo}?`))}${p.motivo ? `\n${pinta('33', semComandos(p.motivo))}` : ''}\n${semComandos(p.detalhe).split('\n').map((l) => `  ${l}`).join('\n')}`);
    if (!comPessoa) { negou = true; aviso('Não fiz: sem uma pessoa no terminal, a resposta é não.'); return mandar({ tipo: 'confirmar', id: p.id, aceita: false }); }
    cartao = p.id;
    const desde = Date.now();
    if (p.sempre) linha(fraco(semComandos(`${p.sempre.botao}: responda t. ${p.sempre.dica}`)));
    escrever(`${semComandos(p.botao ?? 'Autorizar uma vez')}? ${p.sempre ? '(s/t/N)' : '(s/N)'} `);
    let resposta = await proximaLinha();
    // O que já estava sendo digitado quando a pergunta apareceu não é resposta para ela.
    while (cartao === p.id && resposta !== null && Date.now() - desde < 400) { escrever('(s/N) '); resposta = await proximaLinha(); }
    if (cartao !== p.id) return;
    cartao = '';
    const sempre = p.sempre !== undefined && /^\s*t(?:udo)?\s*$/i.test(resposta ?? '');
    const aceita = sempre || (resposta !== null && disseSim(resposta));
    if (!aceita) { negou = true; linha(fraco('Não autorizado.')); }
    mandar({ tipo: 'confirmar', id: p.id, aceita, ...(sempre ? { sempre: true as const } : {}) });
  };

  s.on('message', (cru) => {
    const m = JSON.parse(String(cru)) as ParaTerminal;
    switch (m.tipo) {
      case 'recusado': return desistir(m.porque);
      case 'pronto': pronto = true; return void conversar(m);
      case 'projeto': linha(semComandos(m.texto)); return listou?.();
      case 'agentes': mostrarAgentes(m.agentes); return listou?.();
      case 'passo': return aviso(fraco(`· ${semComandos(m.titulo)}`));
      case 'etapas': {
        // A primeira vez mostra a lista toda. Depois, só o que mudou.
        const linhas = emLinhas(m.etapas).split('\n');
        const novas = linhas.filter((l) => !etapas.includes(l));
        etapas = linhas;
        if (!novas.length) return;
        if (saiu && !saiu.endsWith('\n')) { linha(); saiu += '\n'; }
        return aviso(novas.map((l) => (l.startsWith('[>]') ? semComandos(l) : fraco(semComandos(l)))).join('\n'));
      }
      case 'trecho': if (comPessoa) { const t = semComandos(m.texto); saiu += t; escrever(t); } return;
      case 'confirmacao': return void perguntar(m.pedido);
      case 'confirmacao_fim': if (cartao === m.id) { cartao = ''; negou = true; linha(fraco('\nO tempo acabou, então não fiz.')); linhas.pop(); } return;
      case 'aviso': return aviso(fraco(semComandos(`${m.titulo}: ${m.texto}`)));
      case 'relatorio': return aviso(`\n${pinta('1', semComandos(`Relatório do agente ${m.nome}`))}\n${semComandos(m.texto)}\n`);
      case 'resposta': {
        const texto = semComandos(m.texto).trimEnd();
        if (m.erro && !comPessoa) process.stderr.write(`${texto}\n`);
        else if (!saiu.trimEnd().endsWith(texto)) linha(`${saiu && !saiu.endsWith('\n') ? '\n' : ''}${texto}`);
        else if (!saiu.endsWith('\n')) linha();
        saiu = '';
        if (m.plano && comPessoa) linha(fraco(`\nNão mexi em nada. ${m.plano === 'revisao' ? 'Para eu arrumar, escreva: corrige' : 'Para eu começar, escreva: pode fazer'}`));
        return acabou?.(m.erro === true);
      }
      case 'calado': return acabou?.(false);
    }
  });
  const pedir = (texto: string): Promise<boolean> => new Promise((ok) => {
    negou = false;
    acabou = (erro) => { acabou = null; ok(!erro && !negou); };
    mandar({ tipo: 'falar', id: randomUUID(), texto, ...(anexos.length ? { anexos: anexos.splice(0) } : {}) });
  });
  const listar = (tipo: 'agentes' | 'projeto' = 'agentes'): Promise<void> => new Promise((ok) => { listou = () => { listou = null; ok(); }; mandar({ tipo }); });

  const conversar = async ({ nome, ia, projeto, guia, continua }: Extract<ParaTerminal, { tipo: 'pronto' }>): Promise<void> => {
    if (uso.fazer === 'agentes') { await listar(); return sair(0); }
    if (uso.fazer === 'pedido' && uso.continuar && !continua) return desistir('Não achei uma conversa desta pasta para continuar.');
    if (uso.fazer === 'pedido') return sair(await pedir(uso.texto) ? 0 : 1);
    linha(`${pinta('1', semComandos(nome))} ${fraco(`com ${semComandos(ia)}, em ${process.cwd()}${projeto ? `, no projeto ${semComandos(projeto)}` : ''}`)}`);
    linha(fraco('Escreva o pedido. /nova recomeça, /planejar só planeja, /pensar pensa com calma, /revisar revisa o código que mudou, /desfazer volta o último pedido, /agentes mostra os seus agentes, /sair fecha.'));
    if (guia) linha(fraco(`Esta pasta tem um ${semComandos(guia)}. Para eu seguir as instruções dele, escreva /projeto.`));
    if (continua) linha(`\n${fraco(`Continuando "${semComandos(continua.titulo)}". O último trecho:`)}\n${semComandos(continua.ultima).trim()}`);
    else if (continua === null) linha(fraco('Não achei uma conversa desta pasta, então esta é nova.'));
    for (;;) {
      escrever(`\n${pinta('32', '>')} `);
      const l = (await proximaLinha())?.trim();
      if (l === undefined || /^\/?(?:sair|exit|quit)$/i.test(l)) return sair(0);
      if (!l) continue;
      if (/^\/nova$/i.test(l)) { mandar({ tipo: 'nova' }); linha(fraco('Conversa nova.')); continue; }
      if (/^\/tempor[aá]ria$/i.test(l)) { mandar({ tipo: 'nova', temporaria: true }); linha(fraco('Conversa temporária: não entra no histórico nem usa a memória. /nova volta ao normal.')); continue; }
      if (/^\/agentes$/i.test(l)) { await listar(); continue; }
      if (/^\/projeto$/i.test(l)) { await listar('projeto'); continue; }
      if (/^\/desfazer$/i.test(l)) { await pedir('desfaz tudo'); continue; }
      if (/^\/(?:ajuda|help)$/i.test(l)) { linha(AJUDA); continue; }
      if (/^\/\S*$/.test(l) && pedidoDePlano(l) === null && pedidoNoProjeto(l) === null) { linha(`Não conheço ${semComandos(l)}. Use /ajuda.`); continue; }
      await pedir(l);
    }
  };
  s.on('open', () => mandar({ tipo: 'entrar', token: sessao.token, pasta: process.cwd(), ...('continuar' in uso && uso.continuar ? { continuar: true } : {}) }));
}

main().catch(() => desistir('Algo deu errado aqui. Tente de novo.'));
