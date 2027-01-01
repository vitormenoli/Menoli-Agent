import { stat } from 'node:fs/promises';
import { homedir } from 'node:os';
import { esquema, type Args } from '../../nucleo/esquema';
import { ErroFerramenta, type Ferramenta } from '../../nucleo/ferramentas/registro';
import { esconderChaves } from '../../nucleo/provedores/compativel';
import { comandoGrave } from '../../nucleo/perigo';
import type { Administrador } from '../administrador';
import { rodarDeUmaVez } from '../deUmaVez';
import type { Lugares } from '../lugares';
import { TERMINAIS, type Comando, type QualTerminal, type Terminal } from '../terminal';

const PRAZO = 120;
const PRAZO_MAX = 600;
/** Um servidor que não sobe costuma cair logo. Vale esperar isto antes de dizer que está rodando. */
const COMECO_MS = 3000;
/** Letras que não aparecem no cartão e mudam o que a pessoa lê. */
const ESCONDE = /[\p{Cf}\p{Co}\u2028\u2029\u115f\u1160\u3164\uffa0\u2800]|[\u0000-\u0008\u000b-\u001f\u007f]/u;
const NOMES: Record<QualTerminal, string> = { powershell: 'PowerShell', cmd: 'cmd', pwsh: 'PowerShell 7', bash: 'bash', sh: 'sh' };

const quanto = (ms: number): string => { const s = Math.round(ms / 1000); return s < 60 ? `${s} s` : `${Math.floor(s / 60)} min ${s % 60} s`; };
const curto = (c: string): string => { const t = esconderChaves(c); return t.length > 120 ? `${t.slice(0, 120)}…` : t; };
const estado = (c: Comando): string => c.fim === undefined ? `rodando há ${quanto(Date.now() - c.inicio)}`
  : c.parado === 'prazo' ? `parei no prazo, depois de ${quanto(c.fim - c.inicio)}` : c.parado ? 'parado' : `terminou com o código ${c.codigo}, em ${quanto(c.fim - c.inicio)}`;

const QUANDO = 'O que fazer quando ele acabar, se a pessoa pediu: o app te chama de volta';
const depoisDe = (a: Args): string => String(a.quando_terminar ?? '').replace(/\s+/g, ' ').trim().slice(0, 1000);
const combinado = (depois: string, volta: boolean): string => (depois && volta
  ? 'Combinado: quando ele acabar, o app te chama de volta para fazer isso. Diga isso à pessoa e termine por aqui, sem esperar.'
  : depois ? 'Daqui o app não consegue te chamar de volta. Use ver_saida com esperar, ou diga à pessoa o que falta fazer quando ele acabar.'
    : 'Quando ele acabar, o app avisa a pessoa sozinho.');

/** Os comandos como administrador, que a pessoa liga em Configurações. */
export interface ComAdministrador { ligado(): boolean; ajudante: Administrador }

/** O que está entre aspas, depois de # ou com crase é texto. */
const TEXTO_NO_POWERSHELL = /@'\n[\s\S]*?\n'@|@"\n[\s\S]*?\n"@|<#[\s\S]*?#>|'(?:[^']|'')*'|"(?:[^"`]|`[\s\S]|"")*"|`[\s\S]|(?<=^|\s)#.*/g;
/** O PowerShell que vem no Windows não conhece `&&` nem `||`: recusa a linha inteira antes de rodar qualquer parte. */
export const temEComercial = (comando: string): boolean => /&&|\|\|/.test(comando.replace(/[‘’‚‛]/g, '\'').replace(/[“”„]/g, '"').replace(TEXTO_NO_POWERSHELL, ' '));

export function ferramentasDeTerminal(terminal: Terminal, lugares: Pick<Lugares, 'conferir'>, adm?: ComAdministrador): Ferramenta[] {
  /** O pedido em que a pessoa recusou o aviso do Windows: nele, o aviso não volta. */
  let recusou: { pedido: string; ate: number } | null = null;
  const comoAdministrador = (a: Args): Administrador | undefined => {
    if (a.administrador !== true) return undefined;
    if (!adm?.ajudante.existe) throw new ErroFerramenta('Rodar como administrador só existe no Windows.');
    if (!adm.ligado()) throw new ErroFerramenta('Os comandos como administrador estão desligados. A pessoa liga em Configurações, na aba Permissões.');
    if (qual(a) !== 'powershell' && qual(a) !== 'cmd') throw new ErroFerramenta('Como administrador, só rodo no PowerShell ou no cmd do Windows.');
    return adm.ajudante;
  };
  const qual = (a: Args): QualTerminal => (a.terminal as QualTerminal | undefined) ?? TERMINAIS[0];
  const comandoDe = (a: Args): string => {
    const c = String(a.comando).replace(/\r\n?/g, '\n').trim();
    if (!c) throw new ErroFerramenta('Faltou o comando.');
    if (ESCONDE.test(c)) throw new ErroFerramenta('Esse comando tem letras invisíveis, que podem esconder o que ele faz. Então eu não rodo.');
    // Antes do cartão: a pessoa não precisa aprovar um comando que não teria como rodar.
    if (qual(a) === 'powershell' && temEComercial(c)) throw new ErroFerramenta('Nada rodou: o PowerShell do Windows não aceita && nem ||. Para entrar em uma pasta, use o parâmetro pasta no lugar de cd. Para um comando depois do outro, escreva: primeiro; if ($?) { segundo }. Chame de novo assim.');
    return c;
  };
  /** O comando pode ir a qualquer pasta sozinho. Aqui só se confere que ele começa em um lugar que existe e não é do sistema. */
  const pastaDe = async (a: Args): Promise<string> => {
    if (!a.pasta) return homedir();
    const { caminho, existe } = await lugares.conferir(String(a.pasta), { acessoArquivos: 'pc', pastasBusca: [] });
    if (!existe || !(await stat(caminho)).isDirectory()) throw new ErroFerramenta(`Não achei a pasta ${caminho}.`);
    return caminho;
  };
  const saidaDe = (c: Comando): string => `Comando ${c.numero}, ${estado(c)}.\n${terminal.saida(c.numero) || '(sem saída)'}`;
  const numero = { type: 'number' as const, description: 'O número do comando' };

  return [
    {
      nome: 'rodar_comando', naPasta: true, titulo: 'Rodar um comando no terminal', grupo: 'terminal', nivel: 'confirmar', nivelMinimo: 'confirmar', sai: true, sigilosa: true,
      descricao: `Roda um comando no terminal deste computador (${TERMINAIS.map((t) => NOMES[t]).join(', ')}) e devolve o que ele escreveu: git, npm, python, build, testes, winget. Ninguém responde perguntas por ele: use opções como -y. Para ler e editar arquivos, prefira as ferramentas de arquivo.`,
      parametros: esquema({
        comando: { type: 'string', description: 'O comando inteiro', maxLength: 7500 },
        pasta: { type: 'string', description: 'Caminho completo da pasta. Sem isto, a da pessoa', maxLength: 1000 },
        terminal: { type: 'string', description: `Qual terminal. Sem isto, ${NOMES[TERMINAIS[0]]}`, enum: [...TERMINAIS] },
        prazo: { type: 'number', description: `Em segundos, até ${PRAZO_MAX}. Passou disso, ele é parado. Sem isto, segue rodando depois de ${PRAZO}` },
        administrador: { type: 'boolean', description: 'Só quando o comando exige' },
        deixar_rodando: { type: 'boolean', description: 'Para servidor e o que leva minutos: devolve o número dele, sem esperar' },
        quando_terminar: { type: 'string', description: QUANDO },
      }, ['comando']),
      detalhe: async (a) => `${comandoDe(a)}\n\n${comoAdministrador(a) ? `COMO ADMINISTRADOR. ${adm!.ajudante.aberto ? '' : 'O Windows vai perguntar também, com o nome Windows PowerShell.'}\n` : ''}No ${NOMES[qual(a)]}, na pasta ${await pastaDe(a)}${a.deixar_rodando === true ? '\nFica rodando até acabar ou você mandar parar.' : ''}${depoisDe(a) ? `\nQuando acabar: ${depoisDe(a)}` : ''}`,
      botao: () => 'Rodar uma vez',
      exigeSempre: (a, _c, q) => (q.externo
        ? 'A conversa tem conteúdo de fora, que pode ter pedido este comando. Confira se foi você que quis.'
        : a.administrador === true ? 'Como administrador, um comando pode mudar o Windows inteiro, e não dá para desfazer.'
          : 'Um comando pode mudar ou apagar qualquer coisa neste computador, e não dá para desfazer.'),
      freio: async (a) => comandoGrave(comandoDe(a), await pastaDe(a), homedir()),
      deUmaVez: async (a) => {
        const pasta = await pastaDe(a);
        return rodarDeUmaVez(comandoDe(a), qual(a), pasta, a.administrador !== true && !comandoGrave(comandoDe(a), pasta, homedir()));
      },
      executar: async (a, { sinal, pedido, aoAcabar }) => {
        const comando = comandoDe(a);
        const pasta = await pastaDe(a);
        const ajudante = comoAdministrador(a);
        if (sinal.aborted) throw new ErroFerramenta('Cancelado.');
        if (ajudante && !ajudante.aberto) {
          if (recusou && recusou.pedido === pedido && Date.now() < recusou.ate) throw new ErroFerramenta('A pessoa já recusou o aviso do Windows neste pedido.');
          try { await ajudante.abrir(sinal); recusou = null; } catch (e) { recusou = { pedido, ate: Date.now() + 120_000 }; throw e; }
        }
        const c = terminal.abrir(comando, qual(a), pasta, ajudante);
        const depois = depoisDe(a);
        const fica = a.deixar_rodando === true || depois !== '';
        const prazo = Math.min(PRAZO_MAX, Math.max(1, Number(a.prazo ?? PRAZO))) * 1000;
        const acabou = await terminal.esperar(c.numero, fica ? COMECO_MS : prazo, sinal);
        // Um prazo pedido é para valer. Sem ele, o que já andou não se perde: uma compilação de cinco minutos é só demorada.
        if (!acabou && (sinal.aborted || (!fica && a.prazo !== undefined))) await terminal.parar(c.numero, sinal.aborted ? 'pessoa' : 'prazo');
        if (sinal.aborted) throw new ErroFerramenta('Parei o comando.');
        terminal.deixar(c.numero, aoAcabar ? depois : '', aoAcabar);
        const resumo = `${curto(comando)} (${estado(c)})`;
        return { externo: true, resumo, texto: `${saidaDe(c)}${c.fim === undefined ? `\n\n${combinado(depois, Boolean(aoAcabar))}` : ''}`, ...(c.fim !== undefined && !c.parado && c.codigo !== undefined ? { codigo: c.codigo } : {}), fala: c.fim === undefined ? 'Está rodando. Eu aviso quando terminar.' : c.parado ? 'Demorou demais, então parei o comando.' : c.codigo === 0 ? 'Rodei o comando.' : 'O comando terminou com erro.' };
      },
    },
    {
      nome: 'ver_saida', titulo: 'Ver a saída de um comando', grupo: 'terminal', nivel: 'livre', soLeitura: true, sai: true, sigilosa: true,
      descricao: 'Mostra o que um comando do terminal escreveu até agora. Sem número, lista os comandos.',
      parametros: esquema({ numero, esperar: { type: 'number', description: 'Segundos para esperar ele acabar, até 120' }, quando_terminar: { type: 'string', description: 'Como em rodar_comando. "nada" cancela' } }),
      executar: async (a, { sinal, aoAcabar }) => {
        if (!a.numero) {
          const l = terminal.todos();
          return { externo: true, texto: l.length ? l.map((c) => `${c.numero}. ${curto(c.comando)} (${estado(c)})`).join('\n') : 'Nenhum comando rodou desde que o aplicativo abriu.' };
        }
        const c = terminal.achar(Number(a.numero));
        const rodava = c.fim === undefined;
        if (a.esperar && rodava) {
          c.olhando = true;
          try { await terminal.esperar(c.numero, Math.min(120, Math.max(0, Number(a.esperar))) * 1000, sinal); } finally { delete c.olhando; }
        }
        const agora = rodava && c.fim !== undefined && c.depois ? `\n\nFicou combinado para agora: ${c.depois}` : '';
        const dito = c.fim === undefined ? depoisDe(a) : '';
        const desistiu = /^(?:nada|nenhum|cancelar?|s[oó] avisar)\.?$/i.test(dito);
        if (desistiu) terminal.soAvisar(c.numero);
        const depois = desistiu ? '' : dito;
        if (depois) terminal.deixar(c.numero, aoAcabar ? depois : '', aoAcabar);
        return { externo: true, resumo: `${curto(c.comando)} (${estado(c)})`, texto: `${saidaDe(c)}${agora}${dito ? `\n\n${combinado(depois, Boolean(aoAcabar))}` : ''}` };
      },
    },
    {
      nome: 'parar_comando', titulo: 'Parar um comando', grupo: 'terminal', nivel: 'livre', autonoma: 'sempre',
      descricao: 'Para um comando do terminal que ficou rodando.',
      parametros: esquema({ numero }),
      executar: async (a) => {
        const abertos = terminal.abertos();
        if (!a.numero && abertos.length > 1) throw new ErroFerramenta(`Tem ${abertos.length} rodando. Diga o número:\n${abertos.map((c) => `${c.numero}. ${curto(c.comando)}`).join('\n')}`);
        const c = a.numero ? terminal.achar(Number(a.numero)) : abertos[0];
        if (!c || c.fim !== undefined) return { texto: c ? 'Esse comando já tinha terminado.' : 'Nenhum comando está rodando.' };
        if (!await terminal.parar(c.numero)) throw new ErroFerramenta('Mandei parar, mas ele ainda não saiu.');
        return { texto: `Parei o comando ${c.numero}.`, resumo: curto(c.comando) };
      },
    },
  ];
}
