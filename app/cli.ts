import { randomUUID } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { extname, join, parse, resolve } from 'node:path';
import { WebSocket } from 'ws';
import { MAX_ANEXO, MAX_ANEXOS } from '../nucleo/anexos';
import type { RecursoAchado } from '../nucleo/conectores/recursos';
import type { ResumoDeConversa } from '../nucleo/conversas';
import { contarComparacao } from '../nucleo/comparar';
import { emLinhas } from '../nucleo/etapas';
import { contarFechamento } from '../nucleo/fechamento';
import { quandoFoiDita } from '../nucleo/ferramentas/conversas';
import { PintorDeResposta, type Cor } from '../nucleo/cores';
import { contaDaDiferenca, diferencaEmTexto, type Diferenca } from '../nucleo/diferenca';
import { AJUDA, buscaDeConversas, comArquivos, disseSim, emJson, lerArgumentos, pedidoDeQuadro, semComandos, type AgenteNoTerminal, type ArquivoMudado, type Continua, type DoTerminal, type EmJson, type ParaTerminal, type PedidoFeito } from '../nucleo/linhaDeComando';
import type { IaPronta } from '../nucleo/qualIa';
import { pedidoNoProjeto } from '../nucleo/noProjeto';
import { pedidoDeMeta } from '../nucleo/meta';
import { FALTOU_A_PERGUNTA, pedidoRapido, SEM_ANEXO } from '../nucleo/rapida';
import { lerRecado } from '../nucleo/recados';
import { pedidoDePensar } from '../nucleo/pensar';
import { pedidoDeUso } from '../nucleo/usoDaConversa';
import { pedidoDePlano } from '../nucleo/plano';
import type { PedidoConfirmacao } from '../nucleo/protocolo';
import { rodarNaMao } from '../servidor/comandoNaMao';
import { caminhoDito, completar, completarDoConector } from './completar';
import { Teclado } from './teclado';

/**
 * O comando `menoli`. Só conversa com o aplicativo aberto, pelo mesmo endereço local da tela.
 * No Windows quem fala com o console é o script de servidor/comandoNoPc.ts, porque o Menoli.exe é programa de janela. Ele
 * avisa em MENOLI_TTY se há uma pessoa no teclado, e manda cada tecla do jeito que um terminal do Mac ou do Linux mandaria.
 */
const uso = lerArgumentos(process.argv.slice(2));
const noTeclado = process.env.MENOLI_TTY ? process.env.MENOLI_TTY === '1' : Boolean(process.stdin.isTTY && process.stdout.isTTY);
/** Em JSON, quem lê é outro programa: nada é perguntado e só sai a linha do fim. */
const comPessoa = noTeclado && !uso.json;
const pinta = (codigo: string, t: string): string => (comPessoa && !process.env.NO_COLOR ? `\u001b[${codigo}m${t}\u001b[0m` : t);
const fraco = (t: string): string => pinta('2', t);
const CORES: Record<Cor, string> = { '': '0', comentario: '2', texto: '32', numero: '33', palavra: '35', nome: '36', entra: '32', sai: '31' };
/** Carrega enquanto a IA pensa. Até ficar pronto, um diagrama sai como texto. */
let desenhista: ((codigo: string, colunas: number) => string | null) | null = null;
const chamarDesenhista = (): void => { if (comPessoa && !desenhista) void import('../dist-servidor/diagrama.js' as string).then(async (d: typeof import('../servidor/diagrama')) => { desenhista = await d.desenhistaDeTexto(); }).catch(() => undefined); };
const desenharNoTerminal = (codigo: string): string | null => desenhista?.(codigo, Math.min(teclado?.colunas ?? process.stdout.columns ?? 100, 120) - 1) ?? null;
/** As cores do código de uma resposta. Sem cor no terminal, tudo passa direto. */
const pintor = new PintorDeResposta((cor, t) => pinta(CORES[cor], t), desenharNoTerminal);
const escrever = (t: string): void => { if (teclado) teclado.escrever(t); else process.stdout.write(t); };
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
const desistir = (porque: string): void => { if (saindo) return; if (uso.json) linha(emJson({ ok: false, resposta: '', erro: porque.trim() } satisfies EmJson)); else process.stderr.write(`${porque}\n`); sair(1); };

let teclado: Teclado | null = null;
const NUMERO = `${pinta('32', 'Número:')} `;
const perguntarLinha = (marca: string, surpresa = false): Promise<string | null> => teclado?.pergunta(marca, surpresa) ?? Promise.resolve(null);

const mostrarContinua = (c: Continua): void => linha(`\n${fraco(`Continuando "${semComandos(c.titulo)}". O último trecho:`)}\n${semComandos(c.ultima).trim()}`);

const ESTADOS: Record<AgenteNoTerminal['estado'], string> = { rodando: 'trabalhando', esperando: 'esperando a sua permissão na janela do Menoli', pronto: 'terminou', erro: 'parou com erro', parado: 'parado', '': 'parado' };
function mostrarAgentes(agentes: AgenteNoTerminal[]): void {
  if (!agentes.length) return linha('Você ainda não tem agentes. Diga, por exemplo: menoli "cria um agente que revisa código"');
  for (const a of agentes) linha(semComandos(`${a.nome}: ${ESTADOS[a.estado]}${a.andamento ? ` (${a.andamento.toLowerCase()})` : ''}${a.pedido ? `, no pedido "${a.pedido.slice(0, 100).replace(/\s+/g, ' ')}"` : `. ${a.faz}`}`));
}

/** Verde entrou, vermelho saiu, com o sinal na frente para quem não vê a cor. */
const emCores = (d: Diferenca): string => diferencaEmTexto(d).map((l) => {
  const t = semComandos(l);
  return `  ${l[0] === '+' ? pinta('32', t) : l[0] === '-' ? pinta('31', t) : l[0] === ' ' ? t : fraco(t)}`;
}).join('\n');
const nomeEConta = (a: ArquivoMudado, nome: string): string => `${semComandos(nome)}${a.novo ? ' (novo)' : ''} ${contaDaDiferenca(a)}`;
const soONome = (caminho: string): string => caminho.split(/[\\/]/).at(-1)!;

function mostrarConversas(conversas: ResumoDeConversa[], todas: boolean): void {
  if (!conversas.length) return linha('Não achei nenhuma conversa.');
  linha(fraco(todas ? 'Conversas:' : 'Conversas desta pasta:'));
  conversas.forEach((c, i) => {
    linha(`${String(i + 1).padStart(2)}. ${semComandos(c.titulo)} ${fraco(`(${quandoFoiDita(c.mudadaEm, new Date())}${todas && c.pasta ? `, em ${semComandos(c.pasta)}` : ''})`)}`);
    if (c.trecho) linha(fraco(`    ${semComandos(c.trecho)}`));
  });
}

async function main(): Promise<void> {
  if (uso.fazer === 'ajuda') return linha(AJUDA);
  if (uso.fazer === 'versao') return linha((JSON.parse(readFileSync(join(__dirname, '..', 'package.json'), 'utf8')) as { version: string }).version);
  if (uso.fazer === 'erro') return desistir(uso.porque);
  if (process.env.MENOLI_DENTRO) return desistir('Este comando já está rodando dentro do Menoli.');
  if (uso.fazer === 'conversa' && !comPessoa) return desistir('Para conversar, use um terminal de verdade. Para um pedido só: menoli "o que fazer"');

  let sessao: { porta: number; token: string };
  try { sessao = JSON.parse(readFileSync(join(resolve(process.env.MENOLI_DADOS || join(homedir(), '.menoli')), 'sessao.json'), 'utf8')) as typeof sessao; } catch { return desistir('O Menoli não está aberto. Abra o aplicativo e tente de novo.'); }

  const anexos: string[] = [];
  /** Os números das imagens que vão no próximo pedido. */
  let imagens: number[] = [];
  if (uso.fazer === 'pedido' && uso.entrada) {
    if (noTeclado) return desistir('Não veio nada por |. Exemplo: git diff | menoli "explica" -');
    process.stdin.setEncoding('utf8');
    let tudo = '';
    for await (const t of process.stdin) { tudo += t as string; if (tudo.length > MAX_ANEXO * MAX_ANEXOS) return desistir('O que veio por | é grande demais.'); }
    for (let i = 0; i < tudo.length; i += MAX_ANEXO) anexos.push(tudo.slice(i, i + MAX_ANEXO));
  }

  const origem = `127.0.0.1:${sessao.porta}`;
  const s = new WebSocket(`ws://${origem}/terminal`, { origin: `http://${origem}`, handshakeTimeout: 4000 });
  const mandar = (m: DoTerminal): void => s.send(JSON.stringify(m));
  let pronto = false;
  let negou = false;
  let saiu = '';
  let acabou: ((erro: boolean) => void) | null = null;
  let listou: (() => void) | null = null;
  let chegaram: ((r: RecursoAchado[]) => void) | null = null;
  let cartao = '';
  let escolhendo = false;
  let etapas: string[] = [];
  let achadas: ResumoDeConversa[] = [];
  let feitos: PedidoFeito[] = [];
  let ias: IaPronta[] = [];
  let modelos: string[] = [];
  let inteira = { arquivo: '', texto: '' };
  const passos: string[] = [], cartoes: string[] = [];
  let mudou: { id: string; arquivos: ArquivoMudado[] } | null = null;
  const negados: string[] = [];
  /** O pedido em andamento. O que ainda chegar de um que eu parei não aparece. */
  let atual = '';
  /** O que começou sem a pessoa pedir agora: um comando acabou, e ficou algo combinado para depois dele. */
  let sozinho = '';
  let liberar: (() => void) | null = null;
  /** As respostas rápidas que esperam a linha da outra resposta acabar. */
  const rapidas: string[] = [];
  let rapida: { id: string; pergunta: string; acabou(): void } | null = null;
  const mostrarRapidas = (): void => { if (!saiu || saiu.endsWith('\n')) for (const t of rapidas.splice(0)) linha(t); };
  const perguntarRapido = (pergunta: string): Promise<void> => new Promise((ok) => {
    if (!pergunta) { rapidas.push(FALTOU_A_PERGUNTA); mostrarRapidas(); return ok(); }
    rapida?.acabou();
    rapida = { id: randomUUID(), pergunta, acabou: ok };
    chamarDesenhista();
    mandar({ tipo: 'rapida', id: rapida.id, texto: pergunta });
  });
  const acabouSozinho = (): void => { sozinho = ''; liberar?.(); liberar = null; };
  s.on('error', () => { if (!pronto) desistir('O Menoli não está aberto. Abra o aplicativo e tente de novo.'); });
  s.on('close', () => desistir(pronto ? '\nO Menoli foi fechado.' : 'O Menoli não aceitou a conexão. Feche e abra o aplicativo.'));

  /** Um número, mais de um, ou as próprias palavras. Enter deixa para ele. */
  const escolherOpcao = async (p: PedidoConfirmacao, e: NonNullable<PedidoConfirmacao['escolha']>): Promise<void> => {
    if (!comPessoa) return mandar({ tipo: 'confirmar', id: p.id, aceita: false });
    if (saiu && !saiu.endsWith('\n')) linha();
    linha(`\n${pinta('1', semComandos(`${p.titulo}?`))}`);
    e.opcoes.forEach((o, i) => linha(`${String(i + 1).padStart(3)}. ${semComandos(o.nome)}${o.detalhe ? fraco(`  ${semComandos(o.detalhe)}`) : ''}`));
    linha(fraco(e.varias ? 'Escreva os números, como "1 e 3", ou responda com as suas palavras. Enter deixa comigo.' : 'Escreva o número, ou responda com as suas palavras. Enter deixa comigo.'));
    cartao = p.id;
    escolhendo = true;
    const desde = Date.now();
    let resposta = await perguntarLinha('> ', true);
    while (cartao === p.id && resposta !== null && Date.now() - desde < 400) resposta = await perguntarLinha('> ');
    if (cartao !== p.id) return;
    cartao = '';
    escolhendo = false;
    const dita = (resposta ?? '').trim();
    mandar({ tipo: 'confirmar', id: p.id, aceita: dita !== '', ...(dita ? { resposta: dita } : {}) });
  };
  const perguntar = async (p: PedidoConfirmacao): Promise<void> => {
    if (p.escolha) return escolherOpcao(p, p.escolha);
    negados.push(semComandos(p.titulo));
    if (saiu && !saiu.endsWith('\n')) linha();
    aviso(`\n${pinta('1', semComandos(`${p.titulo}?`))}${p.motivo ? `\n${pinta('33', semComandos(p.motivo))}` : ''}\n${p.diferenca ? `  ${semComandos(p.diferenca.caminho)}\n${emCores(p.diferenca)}` : semComandos(p.detalhe).split('\n').map((l) => `  ${l}`).join('\n')}`);
    if (!comPessoa) { negou = true; aviso('Não fiz: sem uma pessoa no terminal, a resposta é não.'); return mandar({ tipo: 'confirmar', id: p.id, aceita: false }); }
    cartao = p.id;
    const desde = Date.now();
    if (p.sempre) linha(fraco(semComandos(`${p.sempre.botao}: responda t. ${p.sempre.dica}`)));
    const opcoes = p.sempre ? '(s/t/N) ' : '(s/N) ';
    let resposta = await perguntarLinha(`${semComandos(p.botao ?? 'Autorizar uma vez').replace(/\s+/g, ' ')}? ${opcoes}`, true);
    // Um Enter que já vinha quando a pergunta apareceu não é resposta para ela.
    while (cartao === p.id && resposta !== null && Date.now() - desde < 400) resposta = await perguntarLinha(opcoes);
    if (cartao !== p.id) return;
    cartao = '';
    const sempre = p.sempre !== undefined && /^\s*t(?:udo)?\s*$/i.test(resposta ?? '');
    const aceita = sempre || (resposta !== null && disseSim(resposta));
    if (!aceita) { negou = true; linha(fraco('Não autorizado.')); }
    mandar({ tipo: 'confirmar', id: p.id, aceita, ...(sempre ? { sempre: true as const } : {}) });
  };

  s.on('message', (cru) => {
    const m = JSON.parse(String(cru)) as ParaTerminal;
    if ((m.tipo === 'trecho' || m.tipo === 'passo' || m.tipo === 'etapas' || m.tipo === 'resposta' || m.tipo === 'calado') && m.id !== atual) return;
    if (m.tipo === 'rapida') {
      if (!m.fim || m.id !== rapida?.id) return;
      const { pergunta, acabou: fim } = rapida, cores = new PintorDeResposta((cor, t) => pinta(CORES[cor], t), desenharNoTerminal);
      rapida = null;
      rapidas.push(`\n${fraco(`Pergunta rápida: ${semComandos(pergunta).replace(/\s+/g, ' ').slice(0, 100)}`)}\n${cores.juntar(semComandos(m.texto).trim())}${cores.acabar()}\n${fraco('Fim da resposta rápida. Ela não entra na conversa.')}\n`);
      mostrarRapidas();
      return fim();
    }
    // O que vai aparecer não pode passar na frente do pedaço que esperava a linha acabar.
    const resto = m.tipo === 'resposta' || m.tipo === 'calado' || m.tipo === 'rotina' ? pintor.acabar() : m.tipo === 'trecho' || m.tipo === 'estado' || m.tipo === 'juntou' || m.tipo === 'juntar_fim' ? '' : pintor.soltar();
    if (resto) escrever(resto);
    switch (m.tipo) {
      case 'recusado': return desistir(m.porque);
      case 'pronto': pronto = true; return void conversar(m);
      case 'projeto': linha(semComandos(m.texto)); return listou?.();
      case 'agentes': if (uso.json) linha(emJson(m.agentes)); else mostrarAgentes(m.agentes); return listou?.();
      case 'achadas': achadas = m.conversas; if (uso.json) linha(emJson(achadas)); else mostrarConversas(achadas, m.todas === true); return listou?.();
      case 'aberta': if (m.continua) mostrarContinua(m.continua); else linha('Não consegui abrir essa conversa.'); return listou?.();
      case 'pedidos': feitos = m.pedidos; return listou?.();
      case 'voltou': linha(semComandos(m.texto)); if (m.pedido) linha(`${fraco('O pedido que saiu, para você mudar:')}\n${semComandos(m.pedido)}`); return listou?.();
      case 'ias': ias = m.ias; linha(`Agora: ${semComandos(m.agora)}.`); return listou?.();
      case 'modelos_da_ia': modelos = m.modelos; return listou?.();
      case 'trocou_ia': linha(semComandos(m.texto)); return listou?.();
      case 'mostrou': linha(semComandos(m.texto)); return listou?.();
      case 'inteira': inteira = m; return listou?.();
      case 'citaveis': chegaram?.(m.recursos); return;
      case 'imagem': if (m.porque) { teclado?.tirarImagem(m.n); linha(semComandos(m.porque)); } return;
      case 'mudou': mudou = m; return;
      case 'diferencas':
        for (const d of m.arquivos) linha(`\n${pinta('1', nomeEConta(d, d.caminho))}\n${emCores(d)}`);
        if (!m.arquivos.length) linha('Nada mudou nos arquivos, ou eu já desfiz.');
        return listou?.();
      case 'passo': passos.push(semComandos(m.titulo)); return aviso(fraco(`· ${semComandos(m.titulo)}`));
      case 'etapas': {
        // A primeira vez mostra a lista toda. Depois, só o que mudou.
        const linhas = emLinhas(m.etapas).split('\n');
        const novas = linhas.filter((l) => !etapas.includes(l));
        etapas = linhas;
        if (!novas.length) return;
        if (saiu && !saiu.endsWith('\n')) { linha(); saiu += '\n'; }
        return aviso(novas.map((l) => (l.startsWith('[>]') ? semComandos(l) : fraco(semComandos(l)))).join('\n'));
      }
      case 'trecho': if (comPessoa) { const t = semComandos(m.texto); saiu += t; escrever(pintor.juntar(t)); mostrarRapidas(); } return;
      case 'confirmacao': return void perguntar(m.pedido);
      case 'confirmacao_fim': if (cartao === m.id) { cartao = ''; if (escolhendo) { escolhendo = false; linha(fraco('\nO tempo acabou, então eu decido.')); } else { negou = true; linha(fraco('\nO tempo acabou, então não fiz.')); } teclado?.largar(); } return;
      // O cartão que a janela mostraria, em texto.
      case 'comparacao': if (m.id === atual) { cartoes.push(semComandos(contarComparacao(m.comparacao, true).texto)); if (!uso.json) aviso(cartoes.at(-1)!); } return;
      case 'fechamento': if (m.id === atual) { cartoes.push(semComandos(contarFechamento(m.fechamento, new Date()).cheio)); if (uso.json) return; const resto = semComandos(contarFechamento(m.fechamento, new Date()).cheio).split('\n').slice(1); aviso(`${pinta('1', semComandos(m.fechamento.nome))}\n${resto.map((l) => l.replace(/^\*\*(.+)\*\*$/, (_x, t: string) => pinta('1', t))).join('\n')}\n`); } return;
      case 'rotina': {
        if (acabou || !comPessoa) return;
        atual = sozinho = m.id;
        etapas = [];
        saiu = '';
        const [titulo = '', ...resto] = semComandos(m.texto ?? m.nome).split('\n');
        return aviso(`\n${pinta('1', titulo)}${resto.length ? `\n${fraco(resto.join('\n'))}` : ''}`);
      }
      case 'estado': if (sozinho && m.estado === 'dormindo') acabouSozinho(); return;
      case 'aviso': return aviso(fraco(semComandos(`${m.titulo}: ${m.texto}`)));
      case 'relatorio': return aviso(`\n${pinta('1', semComandos(`Relatório do agente ${m.nome}`))}\n${semComandos(m.texto)}\n`);
      case 'resposta': {
        const texto = semComandos(m.texto).trimEnd();
        if (uso.json) {
          linha(emJson({ ok: !m.erro && !negou, resposta: [...cartoes, texto].join('\n\n'), ...(m.por ? { por: m.por } : {}), passos, ...(mudou ? { mudou: mudou.arquivos } : {}), negados, ...(m.uso ? { uso: m.uso } : {}) } satisfies EmJson));
          return acabou?.(m.erro === true);
        }
        if (m.erro && !comPessoa) process.stderr.write(`${texto}\n`);
        else if (!saiu.trimEnd().endsWith(texto)) linha(`${saiu && !saiu.endsWith('\n') ? '\n' : ''}${pintor.juntar(texto)}${pintor.acabar()}`);
        else if (!saiu.endsWith('\n')) linha();
        saiu = '';
        mostrarRapidas();
        if (mudou?.id === m.id && comPessoa) {
          const { arquivos } = mudou, resto = arquivos.length - 4;
          linha(fraco(`\nMudei ${arquivos.slice(0, 4).map((a) => nomeEConta(a, soONome(a.caminho))).join(', ')}${resto > 0 ? ` e mais ${resto}` : ''}. Para ver: /mudancas`));
        }
        if (m.plano && comPessoa) linha(fraco(`\nNão mexi em nada. ${m.plano === 'revisao' ? 'Para eu arrumar, escreva: corrige' : 'Para eu começar, escreva: pode fazer'}`));
        return acabou?.(m.erro === true);
      }
      case 'juntar_fim': {
        const l = juntando.get(m.vez);
        juntando.delete(m.vez);
        if (l === undefined) return;
        // O pedido acabou antes de chegar: vira o próximo.
        if (!m.deu) return teclado?.enfileirar(l);
        // No meio de uma frase da resposta, espera a linha acabar.
        rapidas.push(fraco(`· Juntei ao pedido: ${semComandos(m.texto).replace(/\s+/g, ' ').slice(0, 100)}`));
        return mostrarRapidas();
      }
      case 'calado': if (uso.json) linha(emJson({ ok: true, resposta: '' } satisfies EmJson)); return acabou?.(false);
    }
  });
  /** O que a pessoa quis juntar ao pedido em andamento, até saber se deu. */
  const juntando = new Map<number, string>();
  let vez = 0;
  const pedir = async (texto: string): Promise<boolean> => {
    if (sozinho) await new Promise<void>((ok) => { liberar = ok; });
    return mandarPedido(texto);
  };
  const mandarPedido = (texto: string): Promise<boolean> => new Promise((ok) => {
    negou = false;
    acabou = (erro) => { acabou = null; ok(!erro && !negou); };
    atual = randomUUID();
    chamarDesenhista();
    mandar({ tipo: 'falar', id: atual, texto: comArquivos(texto, (n) => { const c = caminhoDito(n, process.cwd()); return existsSync(c) ? c : null; }), ...(anexos.length ? { anexos: anexos.splice(0) } : {}), ...(imagens.length ? { imagens: imagens.splice(0) } : {}) });
  });
  const verImagem = (n: number, caminho?: string): void => mandar({ tipo: 'ver_imagem', n, ...(caminho ? { caminho } : {}) });
  /** Um servidor mais antigo não conhece esta pergunta: depois de um tempo, o Tab desiste. */
  const citaveis = (busca: string): Promise<RecursoAchado[]> => new Promise((ok) => {
    const acabar = (r: RecursoAchado[]): void => { clearTimeout(prazo); chegaram = null; ok(r); };
    const prazo = setTimeout(() => acabar([]), 5000);
    chegaram = acabar;
    mandar({ tipo: 'citaveis', busca });
  });
  const listar = (m: DoTerminal): Promise<void> => new Promise((ok) => { listou = () => { listou = null; ok(); }; mandar(m); });
  /** O número só vale logo depois da lista. */
  const escolher = async (): Promise<void> => {
    if (!achadas.length) return;
    linha(fraco('Escreva o número para abrir, ou Enter para seguir.'));
    const c = achadas[Number((await perguntarLinha(NUMERO))?.trim() || 0) - 1];
    if (c) await listar({ tipo: 'abrir', id: c.id });
  };

  const voltar = async (): Promise<void> => {
    await listar({ tipo: 'voltar' });
    if (!feitos.length) return linha('Esta conversa ainda não tem pedidos.');
    linha(fraco('Seus pedidos, do mais novo para o mais antigo:'));
    feitos.forEach((f, i) => linha(`${String(i + 1).padStart(2)}. ${semComandos(f.texto).replace(/\s+/g, ' ').slice(0, 100)}`));
    linha(fraco('Escreva o número do pedido que você quer fazer de outro jeito, ou Enter para seguir.'));
    const onde = Number((await perguntarLinha(NUMERO))?.trim() || 0) - 1;
    const f = feitos[onde];
    if (!f) return;
    let desfazer = false;
    if (feitos.slice(0, onde + 1).some((x) => x.desfaz)) desfazer = disseSim(await perguntarLinha('Desfazer também o que eu fiz dali em diante? (s/N) ') ?? '');
    await listar({ tipo: 'voltar', id: f.id, ...(desfazer ? { desfazer: true as const } : {}) });
    mudou = null;
  };

  const salvar = async (dito: string): Promise<void> => {
    await listar({ tipo: 'inteira' });
    if (!inteira.texto) return linha('Esta conversa ainda está vazia.');
    const nome = dito.replace(/^"(.*)"$/, '$1') || inteira.arquivo;
    const pedido = resolve(process.cwd(), extname(nome) ? nome : `${nome}.md`);
    const { dir, name, ext } = parse(pedido);
    // Nunca por cima de um arquivo que já existe.
    for (let i = 1; i <= 100; i++) {
      const onde = i === 1 ? pedido : join(dir, `${name} (${i})${ext}`);
      try { writeFileSync(onde, inteira.texto, { flag: 'wx' }); return linha(`Salvei a conversa em ${semComandos(onde)}`); } catch (e) {
        if ((e as NodeJS.ErrnoException).code !== 'EEXIST') return linha('Não consegui salvar nesse lugar. Confira se a pasta existe e se você pode escrever nela.');
      }
    }
    linha('Já tem muitos arquivos com esse nome. Escolha outro, como em: /salvar reunião.md');
  };

  const MOSTRA = 20;
  /** Um número da lista, um nome escrito, ou Enter para deixar como está. */
  const escolherIa = async (): Promise<void> => {
    await listar({ tipo: 'modelo' });
    if (!ias.length) return linha('Nenhuma IA está pronta. Ligue uma em Configurações, na janela do Menoli.');
    ias.forEach((x, i) => linha(`${String(i + 1).padStart(2)}. ${semComandos(x.nome)}`));
    linha(fraco('Escreva o número da IA ou o nome de um modelo, ou Enter para deixar como está.'));
    const dito = (await perguntarLinha(`${pinta('32', 'Qual:')} `))?.trim();
    if (!dito) return;
    const ia = ias[Number(dito) - 1];
    if (!ia) return listar({ tipo: 'modelo', dito });
    await listar({ tipo: 'modelo', ia: ia.id });
    if (!modelos.length) return listar({ tipo: 'modelo', ia: ia.id, modelo: '' });
    linha(fraco(`Modelos de ${semComandos(ia.nome)}:`));
    modelos.slice(0, MOSTRA).forEach((x, i) => linha(`${String(i + 1).padStart(2)}. ${semComandos(x)}`));
    if (modelos.length > MOSTRA) linha(fraco(`E mais ${modelos.length - MOSTRA}. Escreva um pedaço do nome para achar.`));
    linha(fraco('Escreva o número ou um pedaço do nome, ou Enter para o que já está nas configurações.'));
    const qual = await perguntarLinha(`${pinta('32', 'Modelo:')} `);
    if (qual === null) return;
    const numero = modelos[Number(qual.trim() || 0) - 1];
    return listar(!qual.trim() || numero ? { tipo: 'modelo', ia: ia.id, modelo: numero ?? '' } : { tipo: 'modelo', ia: ia.id, dito: qual.trim() });
  };

  let pararComando: (() => void) | null = null;
  let barrasDosConectores: string[] = [];
  let querSair = 0;
  const interromper = (onde: 'pedido' | 'pergunta' | 'trabalho', escrevia: boolean): void => {
    if (pararComando) return pararComando();
    if (acabou) {
      const tirei = teclado!.esvaziarFila();
      cartao = '';
      atual = '';
      etapas = [];
      saiu = '';
      mandar({ tipo: 'parar' });
      linha(fraco(`\nParei.${tirei ? ` Também tirei ${tirei > 1 ? `os ${tirei} pedidos` : 'o pedido'} da fila.` : ''}`));
      mostrarRapidas();
      if (uso.fazer === 'pedido') return sair(130);
      return acabou(true);
    }
    if (rapida && (onde !== 'pedido' || !escrevia)) {
      const r = rapida;
      rapida = null;
      mandar({ tipo: 'parar_rapida' });
      linha(fraco('\nParei.'));
      return r.acabou();
    }
    if (sozinho && (onde !== 'pedido' || !escrevia)) {
      cartao = '';
      atual = '';
      saiu = '';
      mandar({ tipo: 'parar' });
      linha(fraco('\nParei.'));
      return acabouSozinho();
    }
    if (onde === 'pergunta' || escrevia) return;
    if (Date.now() - querSair < 2000) return sair(130);
    querSair = Date.now();
    linha(fraco('Para sair, aperte Ctrl+C de novo.'));
  };
  if (comPessoa) {
    teclado = new Teclado({
      entrada: process.stdin, saida: process.stdout, marcaDaFila: (fila) => fraco(`${fila.length ? `Na fila: ${semComandos(fila.at(-1)!).replace(/\s+/g, ' ').slice(0, 40)}${fila.length > 1 ? ` e mais ${fila.length - 1}` : ''} ` : ''}> `), interromper,
      naHora: (l) => {
        const { texto, anexos: juntos, imagens: fotos } = teclado!.abrirColados(l), pergunta = pedidoRapido(texto);
        if (pergunta === null) {
          // "+ faz em azul" e "aliás, faz em azul" entram no que eu já estou fazendo.
          const recado = acabou && !juntos.length && !fotos.length && (!teclado!.temFila || /^\s*\+/.test(texto)) ? lerRecado(texto) : null;
          if (!recado) return false;
          juntando.set(++vez, l.replace(/^\s*\+\s*/, ''));
          mandar({ tipo: 'juntar', vez, texto: recado });
          return true;
        }
        if (juntos.length || fotos.length) { rapidas.push(SEM_ANEXO); mostrarRapidas(); } else void perguntarRapido(pergunta);
        return true;
      },
      fechar: () => sair(130), imagem: (n) => verImagem(n),
      completar: async (l) => {
        let mostrou = false;
        const mostrar = (nomes: string[]): void => { mostrou = true; linha(fraco(`${nomes.slice(0, 12).map(semComandos).join('\n')}${nomes.length > 12 ? `\ne mais ${nomes.length - 12}` : ''}`)); };
        const daqui = completar(l, process.cwd(), barrasDosConectores, mostrar);
        return daqui[0].length || mostrou ? daqui : completarDoConector(l, citaveis, mostrar);
      },
    });
  }

  const conversar = async ({ nome, ia, projeto, guia, continua, barras = [] }: Extract<ParaTerminal, { tipo: 'pronto' }>): Promise<void> => {
    if (uso.fazer === 'agentes') { await listar({ tipo: 'agentes' }); return sair(0); }
    if (uso.fazer === 'conversas' && !comPessoa) { await listar({ tipo: 'conversas' }); return sair(0); }
    if (uso.fazer === 'pedido' && uso.continuar && !continua) return desistir('Não achei uma conversa desta pasta para continuar.');
    if (uso.fazer === 'pedido') return sair(await pedir(uso.texto) ? 0 : 1);
    barrasDosConectores = barras.map((b) => b.barra);
    linha(`${pinta('1', semComandos(nome))} ${fraco(`com ${semComandos(ia)}, em ${process.cwd()}${projeto ? `, no projeto ${semComandos(projeto)}` : ''}`)}`);
    linha(fraco('Escreva o pedido. !comando roda aqui mesmo, /voltar recomeça de um pedido antigo, /conversas abre outra conversa, /ajuda mostra tudo e /sair fecha.'));
    if (guia) linha(fraco(`Esta pasta tem um ${semComandos(guia)}. Para eu seguir as instruções dele, escreva /projeto.`));
    if (uso.fazer === 'conversas') { linha(); await listar({ tipo: 'conversas' }); await escolher(); }
    if (continua) mostrarContinua(continua);
    else if (continua === null) linha(fraco('Não achei uma conversa desta pasta, então esta é nova.'));
    for (;;) {
      linha();
      const escrito = await teclado!.pedido(`${pinta('32', '>')} `);
      const aberto = teclado!.abrirColados(escrito ?? '');
      const l = escrito === null ? undefined : aberto.texto.trim();
      if (l === undefined || /^\/?(?:sair|exit|quit)$/i.test(l)) return sair(0);
      if (!l) continue;
      if (l.startsWith('!')) {
        const comando = l.slice(1).trim();
        if (!comando) { linha('Escreva o comando junto, como em: !npm test'); continue; }
        if (/^cd(?:\s|$)/i.test(comando)) { linha('A pasta desta conversa não muda. Saia, entre na outra pasta e abra o menoli lá.'); continue; }
        anexos.push(await teclado!.emprestar(() => rodarNaMao(comando, escrever, (parar) => { pararComando = parar; })));
        pararComando = null;
        if (anexos.length > MAX_ANEXOS) anexos.shift();
        linha(fraco('Eu leio isso no seu próximo pedido.'));
        continue;
      }
      const pergunta = pedidoRapido(l);
      if (pergunta !== null) { if (aberto.anexos.length || aberto.imagens.length) linha(SEM_ANEXO); else await perguntarRapido(pergunta); continue; }
      if (/^\/voltar$/i.test(l)) { await voltar(); continue; }
      const qual = /^\/model[oe]?s?(?:\s+(.+))?$/i.exec(l);
      if (qual) { await (qual[1] ? listar({ tipo: 'modelo', dito: qual[1] }) : escolherIa()); continue; }
      const quadro = barras.some((b) => `/${b.barra}` === l.toLowerCase()) ? null : pedidoDeQuadro(l);
      if (quadro) { await listar({ tipo: 'mostrar', ...quadro }); continue; }
      const figura = /^\/imagem(?:\s+(.+))?$/i.exec(l);
      if (figura) { const nome = figura[1]?.trim().replace(/^@?"(.*)"$|^@/, '$1'); verImagem(teclado!.porImagem(), nome ? caminhoDito(nome, process.cwd()) : undefined); continue; }
      if (/^\/copiar$/i.test(l)) { await listar({ tipo: 'copiar' }); continue; }
      const nome = /^\/salvar(?:\s+(.+))?$/i.exec(l);
      if (nome) { await salvar(nome[1]?.trim() ?? ''); continue; }
      if (/^\/nova$/i.test(l)) { mandar({ tipo: 'nova' }); linha(fraco('Conversa nova.')); continue; }
      if (/^\/tempor[aá]ria$/i.test(l)) { mandar({ tipo: 'nova', temporaria: true }); linha(fraco('Conversa temporária: não entra no histórico nem usa a memória. /nova volta ao normal.')); continue; }
      const busca = buscaDeConversas(l);
      if (busca) { await listar({ tipo: 'conversas', ...busca }); await escolher(); continue; }
      if (/^\/agentes$/i.test(l)) { await listar({ tipo: 'agentes' }); continue; }
      if (/^\/projeto$/i.test(l)) { await listar({ tipo: 'projeto' }); continue; }
      if (/^\/mudan[cç]as$/i.test(l)) {
        if (mudou) await listar({ tipo: 'mudancas', id: mudou.id }); else linha('Ainda não mudei nenhum arquivo de texto nesta conversa.');
        continue;
      }
      if (/^\/desfazer$/i.test(l)) { await pedir('desfaz tudo'); continue; }
      if (/^\/pesquisar?$/i.test(l)) { linha('Escreva o assunto junto, como em: /pesquisar baterias de sódio'); continue; }
      if (/^\/(?:ajuda|help)$/i.test(l)) { linha(AJUDA); if (barras.length) linha(`\nDos seus conectores e desta pasta:\n${barras.map((b) => `  /${semComandos(b.barra)}${b.falta ? ' …' : ''}  ${fraco(semComandos(b.faz).slice(0, 90))}`).join('\n')}`); continue; }
      if (/^\/\S*$/.test(l) && pedidoDePlano(l) === null && pedidoNoProjeto(l) === null && pedidoDePensar(l) === null && pedidoDeMeta(l) === null && pedidoDeUso(l) === null && !barras.some((b) => `/${b.barra}` === l.toLowerCase())) { linha(`Não conheço ${semComandos(l)}. Use /ajuda.`); continue; }
      if (aberto.anexos.length) anexos.push(...aberto.anexos.flatMap((t) => Array.from({ length: Math.ceil(t.length / MAX_ANEXO) }, (_, i) => t.slice(i * MAX_ANEXO, (i + 1) * MAX_ANEXO))).slice(0, MAX_ANEXOS));
      while (anexos.length > MAX_ANEXOS) anexos.shift();
      imagens = aberto.imagens;
      await pedir(l);
    }
  };
  s.on('open', () => mandar({ tipo: 'entrar', token: sessao.token, pasta: process.cwd(), ...('continuar' in uso && uso.continuar ? { continuar: true } : {}), ...(uso.modelo ? { modelo: uso.modelo } : {}) }));
}

main().catch(() => desistir('Algo deu errado aqui. Tente de novo.'));
