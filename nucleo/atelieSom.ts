import { HF, hf, type ArquivoDeModelo, type ModeloDeSomId, type ModeloDoEstudio } from './atelieBase';
import { normalizar } from './texto';

/** Os modelos que fazem música e efeito sonoro na própria máquina, e como cada um recebe o pedido. */
export interface ModeloDeSom extends ModeloDoEstudio {
  id: ModeloDeSomId;
  faz: 'musica' | 'efeito';
  /** O nome que o programa dá a esta família de modelos. */
  familia: string;
  /** Lê uma letra e canta. Os outros só fazem instrumental. */
  canta: boolean;
  /** O mais longo que ele faz, em segundos. */
  maximo: number;
  /** Leva o mesmo tempo para qualquer duração. */
  fixo?: true;
  /** Com a placa de vídeo, solta cada parte do modelo assim que ela acaba. */
  aperto?: string;
}

/** O endereço leva a versão exata. Cada modelo é um arquivo só, com tudo dentro. */
const PACOTES = ['audio-cpp/audio.cpp-gguf', '680397a54fcb7164b8bbcbb6c124b15f225f0806'] as const;
const inteiro = (caminho: string, bytes: number, sha256: string): readonly ArquivoDeModelo[] => [hf('inteiro', ...PACOTES, caminho, bytes, sha256)];
const STABILITY = { licenca: 'Stability AI Community License', link: `${HF}/stabilityai/stable-audio-3-small-sfx/blob/main/LICENSE.md`, uso: 'limite', tetoMi: 1, credito: { texto: 'Powered by Stability AI', link: 'https://stability.ai' } } as const;

/** Do mais simples ao melhor. Os dois primeiros de música só fazem instrumental, e a ordem deles é a da votação da Artificial Analysis de 31/12/2026. O último é o mais bem votado dos abertos em música cantada. */
export const MODELOS_DE_SOM: readonly ModeloDeSom[] = [
  {
    ...STABILITY, id: 'sfx3', nome: 'Stable Audio 3 Small SFX', dica: 'O mais leve para efeitos. Roda até sem placa de vídeo.', faz: 'efeito', familia: 'stable_audio', canta: false, maximo: 30, aperto: 'stable_audio.mem_saver=true', placaMb: 3000,
    arquivos: inteiro('Stable-Audio-3-Small-SFX-GGUF/stable-audio-3-small-sfx-q8_0.gguf', 1_683_576_512, 'bfe435d2c5841868a7025433929ee250e51e491be369a279f341221539c71841'),
  },
  {
    id: 'moss2', nome: 'MOSS-SoundEffect v2', dica: 'Efeitos e ambientes mais fiéis ao pedido, sem limite de uso. Leva o mesmo tempo para qualquer duração.', licenca: 'Apache 2.0', link: `${HF}/OpenMOSS-Team/MOSS-SoundEffect-v2.0`, uso: 'livre',
    faz: 'efeito', familia: 'moss_soundeffect', canta: false, maximo: 30, fixo: true, placaMb: 6000,
    arquivos: inteiro('MOSS-SoundEffect-v2-GGUF/moss-soundeffect-v2-q8_0.gguf', 4_001_175_520, '99feab80176e5fdd178aa005fa5e4079f8f6a8c45e576b8c4b48f26981ce63a1'),
  },
  {
    ...STABILITY, id: 'musica3p', nome: 'Stable Audio 3 Small', dica: 'O mais leve para trilha instrumental. Roda até sem placa de vídeo.', faz: 'musica', familia: 'stable_audio', canta: false, maximo: 120, aperto: 'stable_audio.mem_saver=true', placaMb: 3000,
    arquivos: inteiro('Stable-Audio-3-Small-Music-GGUF/stable-audio-3-small-music-q8_0.gguf', 1_683_576_608, 'a6d9176e11b857409b28cf5a69f4fefd8f3e61907b3b10d867f1f4c0a7eb9418'),
  },
  {
    ...STABILITY, id: 'musica3m', nome: 'Stable Audio 3 Medium', dica: 'Trilha instrumental mais rica, para fundo de vídeo. Não canta.', faz: 'musica', familia: 'stable_audio', canta: false, maximo: 180, aperto: 'stable_audio.mem_saver=true', placaMb: 5000,
    arquivos: inteiro('Stable-Audio-3-Medium-GGUF/stable-audio-3-medium-q8_0.gguf', 3_582_601_408, 'd239eba564bd049b6fc0b103ee51cf179dc1a836ac7904c0d50088c6d45018a3'),
  },
  {
    id: 'acestep', nome: 'ACE-Step 1.5', dica: 'Música cantada com a sua letra, em português, ou só instrumental. Sem limite de uso.', licenca: 'MIT', link: `${HF}/ACE-Step/Ace-Step1.5`, uso: 'livre',
    faz: 'musica', familia: 'ace_step', canta: true, maximo: 180, aperto: 'ace_step.mem_saver=true', placaMb: 8000,
    arquivos: inteiro('ACE-Step1.5-GGUF/turbo/ace-step-1.5-turbo-q8_0.gguf', 6_185_468_096, '1f0015f81c10a1182531e6207c7aeaa060b8cad3470a2f88daa3cb74ed636e63'),
  },
  {
    id: 'acemusic', nome: 'ACE Music V1 Flash', dica: 'O melhor da lista para música cantada. É o mais novo e o mais pesado.', licenca: 'ACE Music v1 Flash Community License', link: `${HF}/ACE-Music/ACE-Music-V1-Flash/blob/main/LICENSE`, uso: 'limite', tetoMi: 0.5, credito: { texto: 'ACE Music', link: 'https://acemusic.ai' },
    faz: 'musica', familia: 'ace_music', canta: true, maximo: 180, aperto: 'ace_music.mem_saver_level=2', placaMb: 8000,
    arquivos: [hf('inteiro', 'audio-cpp/ACE-Music-V1-Flash-GGUF', '61ee69f3f79198fad2618a53cb94059f6c5697f7', 'ace-music-v1-flash-q8_0.gguf', 6_772_984_800, '3331d5e461c145a51485c94c44be982471baca5c672ef4914790d75a405b06ee')],
  },
];
export const modeloDeSom = (id: string): ModeloDeSom | undefined => MODELOS_DE_SOM.find((m) => m.id === id);

export const DURACOES_DO_SOM: Readonly<Record<ModeloDeSom['faz'], readonly number[]>> = { musica: [30, 60, 120, 180], efeito: [3, 5, 10, 20, 30] };
/** "30 segundos", "2 minutos". */
export const duracaoDita = (s: number): string => (s < 60 ? `${s} segundo${s === 1 ? '' : 's'}` : s % 60 ? `${Math.floor(s / 60)} min ${s % 60} s` : `${s / 60} minuto${s === 60 ? '' : 's'}`);
export function segundosDoSom(m: ModeloDeSom, pedido: unknown): number {
  const n = Math.round(Number(pedido));
  return Math.min(m.maximo, n >= 1 ? n : m.faz === 'musica' ? 60 : 5);
}

export const MAX_LETRA = 4000;
const PALAVRAS: ReadonlyArray<readonly [string, ReadonlySet<string>]> = [
  ['pt', new Set('nao voce que com uma meu minha eu pra para mais quando voz coracao sou ta esse essa dele dela vai sem do da no na os as'.split(' '))],
  ['es', new Set('el los las una con mi yo para mas cuando corazon soy este esta del sin y en tu como porque quiero'.split(' '))],
  ['en', new Set('the and you my with for when heart this that is are on in of to we me your be night love'.split(' '))],
];
/** Em que língua está a letra. O modelo precisa saber para cantar com o som certo. */
export function linguaDaLetra(letra: string): string {
  const dela = normalizar(letra.replace(/\[[^\]]*\]/g, ' ')).split(/[^a-z]+/);
  const [melhor] = PALAVRAS.map(([id, p]) => [id, dela.filter((x) => p.has(x)).length] as const).sort((a, b) => b[1] - a[1]);
  return melhor![1] ? melhor![0] : 'pt';
}

/** O pedido vai em um arquivo que o programa lê: assim o texto não aparece na lista de processos nem quebra com aspas ou linhas. */
export function pedidoDoSom(m: ModeloDeSom, p: { descricao: string; segundos: number; letra?: string }, o: { modelo: string; saida: string; /** Com o que ele fala com a placa de vídeo. Vazio: usa o processador. */ placa: string; nucleos: number }, semente: number): Record<string, unknown> {
  const letra = m.canta ? p.letra?.trim() : '', passoAPasso = m.familia === 'ace_step';
  return {
    task: 'gen', family: m.familia, model: o.modelo, backend: o.placa || 'cpu', text: p.descricao.trim().replace(/^-+\s*/, ''), out: o.saida, log: true,
    'request-option': [
      `duration_sec=${p.segundos}`, `seed=${semente}`,
      // Sem letra, este escreveria uma por conta própria. Com letra, trocaria a descrição e às vezes perdia a voz.
      ...(passoAPasso ? [`lyrics=${letra || '[Instrumental]'}`, ...(letra ? [`language=${linguaDaLetra(letra)}`, 'use_cot_caption=false'] : [])] : letra ? [`lyrics=${letra}`] : []),
    ],
    ...(o.placa ? (m.aperto ? { 'session-option': [m.aperto] } : {}) : { threads: o.nucleos }),
  };
}

/** O programa não conta quanto falta. Pelo registro dele, só dá para saber quando o modelo abriu e o trabalho começou. */
export class LeitorDoSom {
  private resto = '';
  private comecou = false;
  /** Devolve verdadeiro quando a etapa mudou. */
  ler(pedaco: string): boolean {
    if (this.comecou) return false;
    const t = this.resto + pedaco;
    this.resto = t.slice(-200);
    this.comecou = /\b(?:ace_step\.(?:planner|diffusion|pre_dit)\.|ace_music\.lm\.|stable_audio\.rf_dit|moss_soundeffect\.dit)/.test(t);
    return this.comecou;
  }
  get etapa(): string { return this.comecou ? 'Criando o som' : 'Abrindo o modelo'; }
}

/** "ace step", "o stable audio médio", "moss". */
export function acharModeloDeSom(nome: string, faz?: ModeloDeSom['faz']): ModeloDeSom | undefined {
  const junto = (t: string): string => normalizar(t).replace(/[^a-z0-9]/g, '');
  const n = junto(nome);
  if (!n) return undefined;
  const exato = MODELOS_DE_SOM.find((m) => m.id === n || junto(m.nome) === n);
  if (exato) return exato;
  const pistas: Array<[RegExp, ModeloDeSomId]> = [[/acestep/, 'acestep'], [/ace/, 'acemusic'], [/moss/, 'moss2'], [/(?:stableaudio|sa3).*medi/, 'musica3m'], [/sfx/, 'sfx3'], [/stableaudio/, faz === 'efeito' ? 'sfx3' : 'musica3p']];
  const p = pistas.find(([r]) => r.test(n));
  return p && modeloDeSom(p[1]);
}
