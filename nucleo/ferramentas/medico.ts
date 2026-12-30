import { esquema } from '../esquema';
import type { EstadoPc } from '../tipos';
import { gb, type Computador } from './pc';
import type { Ferramenta } from './registro';

/** Um processo como o sistema contou, ainda sem juntar os repetidos. */
export interface Processo { nome: string; /** Nome que o fabricante deu, quando existe. */ apelido?: string; /** Parte do processador inteiro, em %. */ cpu: number; memoria: number }
export interface Programa { nome: string; cpu: number; memoria: number; processos: number; /** O processo dele que mais ocupa, em % do processador inteiro. */ pico: number; trabalho: boolean }
export interface Exame {
  processos: Processo[];
  /** Quanto cada disco está ocupado trabalhando, em %. Vazio quando o sistema não conta. */
  discos: Array<{ nome: string; uso: number }>;
  /** O que abre junto com o sistema. Nulo quando não dá para saber. */
  inicio: string[] | null;
  /** Nulo quando só um administrador pode ver. */
  temperatura: number | null;
  nucleos: number;
}
export interface Medico { examinar(): Promise<Exame> }

/** Programas que pesam porque estão fazendo o que a pessoa mandou. */
const TRABALHO = /^(?:obs|obs64|obs32|adobe premiere pro|adobe media encoder|afterfx|resolve|capcut|blender|kdenlive|shotcut|handbrake|final cut pro|compressor|ffmpeg|ollama|llama-server)$/i;
const NOMES: Record<string, string> = {
  svchost: 'Serviços do Windows', system: 'Windows', dwm: 'Janelas do Windows', explorer: 'Explorador de Arquivos', msmpeng: 'Antivírus do Windows', searchindexer: 'Busca do Windows', 'memory compression': 'Memória comprimida do Windows',
  vmmem: 'Máquina virtual (WSL)', vmmemwsl: 'Máquina virtual (WSL)', tiworker: 'Windows Update', chrome: 'Google Chrome', msedge: 'Microsoft Edge', obs64: 'OBS', resolve: 'DaVinci Resolve', kernel_task: 'macOS', mds_stores: 'Busca do Mac', windowserver: 'Janelas do Mac',
};
const limpo = (t: string) => t.replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2060-\u2069]+/g, ' ').trim().slice(0, 60);

/** Um navegador são dezenas de processos: para a pessoa, é um programa só. */
export function juntarProgramas(processos: Processo[]): Programa[] {
  const mapa = new Map<string, Programa>();
  for (const p of processos) {
    const cru = p.nome.replace(/\.exe$/i, '').trim();
    const chave = cru.toLowerCase();
    if (!chave || chave === 'idle' || chave === '_total') continue;
    const nome = NOMES[chave] ?? (limpo(p.apelido ?? '') || limpo(cru));
    const x = mapa.get(chave) ?? { nome, cpu: 0, memoria: 0, processos: 0, pico: 0, trabalho: TRABALHO.test(cru) };
    x.cpu += p.cpu; x.memoria += p.memoria; x.processos++; x.pico = Math.max(x.pico, p.cpu);
    mapa.set(chave, x);
  }
  return [...mapa.values()];
}

const maior = (l: Programa[], o: 'cpu' | 'memoria') => [...l].sort((a, b) => b[o] - a[o]);
const junta = (l: string[]) => (l.length < 2 ? l.join('') : `${l.slice(0, -1).join(', ')} e ${l.at(-1)!}`);
/** Abaixo de 1 GB, "0,0 GB" não diria nada. */
const tam = (b: number) => (b >= 1024 ** 3 ? gb(b) : `${Math.round(b / 1024 ** 2)} MB`);
const por = (n: number) => `${Math.round(n)}%`;

/** As causas, da mais provável para a menos. Cada uma já diz o que fazer. */
export function causas(e: EstadoPc, x: Exame, programas: Programa[]): string[] {
  const lista: string[] = [];
  const ram = (e.ramUsada / e.ramTotal) * 100;
  const [pesaRam, pesaCpu] = [maior(programas, 'memoria')[0], maior(programas, 'cpu')[0]];
  const memoria = () => `${pesaRam ? ` O que mais usa é ${pesaRam.nome}, com ${tam(pesaRam.memoria)}.` : ''} ${pesaRam?.trabalho ? 'Fechar os outros programas deve ajudar.' : 'Fechar o que você não está usando deve ajudar.'}`;
  if (ram >= 90) lista.push(`A memória está quase cheia, em ${por(ram)}.${memoria()}`);
  if (e.cpu >= 85) {
    const sozinho = pesaCpu && pesaCpu.cpu >= e.cpu / 2;
    lista.push(`O processador está no limite, em ${por(e.cpu)}. ${sozinho ? `A maior parte é ${pesaCpu.nome}${pesaCpu.trabalho ? ', que está trabalhando: deve aliviar quando terminar.' : '. Se você não está usando, feche.'}` : `Está dividido entre ${junta(maior(programas, 'cpu').slice(0, 3).map((p) => p.nome))}.`}`);
  }
  const sistema = e.discos.find((d) => /^(?:c:|\/)$/i.test(d.nome));
  if (sistema && (sistema.livre < 10 * 1024 ** 3 || sistema.livre / sistema.total < 0.05)) lista.push(`O disco do sistema está quase cheio, com ${gb(sistema.livre)} livres. Liberar espaço nele deve ajudar.`);
  const ocupado = [...x.discos].sort((a, b) => b.uso - a.uso)[0];
  if (ocupado && ocupado.uso >= 90) lista.push(`O disco ${limpo(ocupado.nome)} está trabalhando sem parar, em ${por(ocupado.uso)}. Pode ser cópia, download ou atualização: espere terminar.`);
  if (x.temperatura !== null && x.temperatura >= 90) lista.push(`O processador está a ${Math.round(x.temperatura)} graus e pode estar mais lento para esfriar. Veja se a ventilação está livre.`);
  if (e.gpu && e.gpu.temperatura >= 87) lista.push(`A placa de vídeo está a ${Math.round(e.gpu.temperatura)} graus e pode estar mais lenta para esfriar. Veja se a ventilação está livre.`);
  if (e.gpu && e.gpu.memoriaTotal && e.gpu.memoriaUsada / e.gpu.memoriaTotal >= 0.95) lista.push('A memória da placa de vídeo está cheia. Jogo, vídeo ou IA local aberta junto pode ser a causa.');
  else if (e.gpu && e.gpu.uso >= 95) lista.push(`A placa de vídeo está no limite, em ${por(e.gpu.uso)}. Jogo, render ou IA local pode ser a causa.`);
  // Só um processo sozinho conta: um navegador soma dezenas deles e isso é normal.
  const preso = programas.filter((p) => !p.trabalho).sort((a, b) => b.pico - a.pico)[0];
  if (e.cpu < 85 && x.nucleos > 1 && preso && preso.pico * x.nucleos >= 90) lista.push(`${preso.nome} está ocupando um núcleo inteiro do processador. Se ele não está respondendo, feche e abra de novo.`);
  if (ram >= 80 && ram < 90) lista.push(`A memória está em ${por(ram)}, perto do limite.${memoria()}`);
  const dias = Math.floor(e.ligadoHa / 86_400);
  if (dias >= 10) lista.push(`O computador está ligado há ${dias} dias sem reiniciar. Reiniciar costuma ajudar.`);
  return lista;
}

const linha = (p: Programa) => `- ${p.nome}${p.processos > 1 ? ` (${p.processos} processos)` : ''}: ${tam(p.memoria)} de memória, ${por(p.cpu)} do processador`;

export function diagnosticar(e: EstadoPc, x: Exame, foco?: string): { fala: string; texto: string } {
  const programas = juntarProgramas(x.processos);
  if (foco === 'inicio') {
    if (!x.inicio) { const t = 'Neste sistema eu não consigo ver o que abre junto com ele.'; return { fala: t, texto: t }; }
    const n = x.inicio.length;
    const fala = !n ? 'Não achei nenhum programa abrindo junto com o computador.' : n === 1 ? `Só um programa abre junto com o computador: ${limpo(x.inicio[0]!)}.` : `${n} programas abrem junto com o computador${n >= 10 ? ', e isso deixa a ligada mais lenta' : ''}. A lista está na tela.`;
    return { fala, texto: n > 1 ? `${fala}\n${x.inicio.map((i) => `- ${limpo(i)}`).join('\n')}` : fala };
  }
  if (foco === 'memoria' || foco === 'processador') {
    const o = foco === 'memoria' ? 'memoria' as const : 'cpu' as const;
    const topo = maior(programas, o).slice(0, 5);
    if (!topo.length) { const t = 'Não consegui ver os programas abertos.'; return { fala: t, texto: t }; }
    const valor = (p: Programa) => (o === 'memoria' ? tam(p.memoria) : por(p.cpu));
    const fala = `O que mais usa ${foco === 'memoria' ? 'a memória' : 'o processador'} é ${topo[0]!.nome}, com ${valor(topo[0]!)}${topo[1] ? `. Depois vem ${topo[1].nome}, com ${valor(topo[1])}` : ''}.`;
    return { fala, texto: `${fala}\n${topo.map(linha).join('\n')}` };
  }
  const achadas = causas(e, x, programas);
  const ram = (e.ramUsada / e.ramTotal) * 100;
  const fala = achadas[0] ?? `Agora não vejo nada pesando: processador em ${por(e.cpu)} e memória em ${por(ram)}. Se travar de novo, me pergunte na hora.`;
  // Quem pesa nos dois lados aparece uma vez só.
  const topo = [...new Set([...maior(programas, 'memoria').slice(0, 3), ...maior(programas, 'cpu').filter((p) => p.cpu >= 1).slice(0, 3)])];
  return { fala, texto: [
    fala,
    achadas.length > 1 ? `Também notei:\n${achadas.slice(1).map((c) => `- ${c}`).join('\n')}` : '',
    topo.length ? `O que mais pesa agora:\n${topo.map(linha).join('\n')}` : '',
    x.inicio && x.inicio.length >= 10 ? `${x.inicio.length} programas abrem junto com o computador, e isso deixa a ligada mais lenta.` : '',
    x.temperatura === null ? 'A temperatura do processador eu não consigo ver sem ser administrador.' : `Processador a ${Math.round(x.temperatura)} graus.`,
  ].filter(Boolean).join('\n\n') };
}

export function ferramentasDoMedico(medico: Medico, pc: Pick<Computador, 'estado'>): Ferramenta[] {
  return [{
    nome: 'medico_pc', titulo: 'Médico do PC', grupo: 'pc', nivel: 'livre', soLeitura: true,
    descricao: 'Descobre por que o computador está lento ou travando, quais programas mais pesam e o que abre junto com o sistema. Só olha, não muda nada. Conte a causa em uma ou duas frases.',
    parametros: esquema({ foco: { type: 'string', description: 'Só quando a pessoa perguntar de uma coisa específica', enum: ['memoria', 'processador', 'inicio'] } }),
    executar: async ({ foco }) => {
      const [e, x] = await Promise.all([pc.estado(), medico.examinar()]);
      return diagnosticar(e, x, foco === undefined ? undefined : String(foco));
    },
  }];
}
