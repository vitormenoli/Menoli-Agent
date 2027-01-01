import { extrairQuando } from '../datas';
import { esquema } from '../esquema';
import { SITES, type Pedido } from '../intencoes';
import { normalizar } from '../texto';
import { ferramentasDoPc, foiDito, gb, PEDE_SITE } from './pc';
import { ErroFerramenta, type Ferramenta } from './registro';

/** O celular em que ele está rodando. */
export type SistemaDoAparelho = 'android' | 'iphone';
export interface EstadoDoAparelho { bateria: number; carregando: boolean; rede: 'wifi' | 'movel' | 'sem' | 'outra'; ramUsada: number; ramTotal: number; discoLivre: number; discoTotal: number; ligadoHa: number }
export type Painel = keyof typeof PAINEIS;
export type Repeticao = 'nunca' | 'todo dia' | 'segunda a sexta' | 'fim de semana';

export interface Aparelho {
  sistema: SistemaDoAparelho;
  /** Devolve o nome do aplicativo aberto. */
  abrirAplicativo(nome: string): Promise<string>;
  abrirEndereco(url: string): Promise<void>;
  estado(): Promise<EstadoDoAparelho>;
  lanterna(ligar: boolean): Promise<void>;
  /** De 0 a 100, o volume das músicas e vídeos. */
  volume(valor: number): Promise<void>;
  midia(fazer: 'tocar' | 'pausar' | 'proxima' | 'anterior'): Promise<void>;
  /** `dias`: de 0, domingo, a 6, sábado. Vazio toca uma vez. */
  alarme(a: { hora: number; minuto: number; texto: string; dias: number[] }): Promise<void>;
  cronometro(segundos: number, texto: string): Promise<void>;
  painel(qual: Painel): Promise<void>;
  /** Só no iPhone: roda um atalho que a pessoa montou no aplicativo Atalhos. */
  atalho(nome: string, texto: string): Promise<void>;
  /** A lista de aplicativos do sistema, com o texto pronto. */
  compartilhar(texto: string): Promise<void>;
}

const PAINEIS = { wifi: 'Wi-Fi', bluetooth: 'Bluetooth', dados: 'dados móveis', aviao: 'modo avião', localizacao: 'localização', som: 'som', bateria: 'bateria', nfc: 'NFC' } as const;
const DIAS: Record<Repeticao, number[]> = { nunca: [], 'todo dia': [0, 1, 2, 3, 4, 5, 6], 'segunda a sexta': [1, 2, 3, 4, 5], 'fim de semana': [0, 6] };
const dois = (n: number) => String(n).padStart(2, '0');

export function falarAparelho(e: EstadoDoAparelho): string {
  const rede = { wifi: 'no Wi-Fi', movel: 'nos dados móveis', sem: 'sem internet', outra: 'conectado' }[e.rede];
  return `Bateria em ${Math.round(e.bateria)}%${e.carregando ? ', carregando' : ''}, ${rede}, com ${gb(e.discoLivre)} livres de ${gb(e.discoTotal)} e ${gb(Math.max(0, e.ramTotal - e.ramUsada))} de memória livre.${!e.carregando && e.bateria <= 15 ? ' Está na hora de carregar.' : ''}`;
}

/** "10 minutos" ou "1 hora e meia", em segundos. */
const duracao = (texto: string, agora: Date): number | null => {
  const q = extrairQuando(`daqui a ${texto}`, agora);
  return q?.comHora && !q.resto.trim() ? Math.round((q.quando.getTime() - agora.getTime()) / 1000) : null;
};
const falarDuracao = (s: number): string => {
  const partes = [[Math.floor(s / 3600), 'hora'], [Math.floor((s % 3600) / 60), 'minuto'], [s % 60, 'segundo']] as const;
  return partes.filter(([n]) => n > 0).map(([n, u]) => `${n} ${u}${n > 1 ? 's' : ''}`).join(' e ');
};

const CELULAR = '(?:celular|telefone|aparelho|iphone|smartphone)';

/** O que só faz sentido no celular. O resto das frases é o mesmo do PC. */
export function interpretarAparelho(entrada: string, agora: Date, sistema: SistemaDoAparelho): Pedido | null {
  const texto = entrada.normalize('NFC').trim().replace(/[.!?]+$/, '').replace(/^por favor,? |,? por favor$/gi, '');
  const n = normalizar(texto);
  const luz = /^(liga|ligue|ligar|acende|acenda|acender|desliga|desligue|desligar|apaga|apague|apagar) (?:a |o )?(?:lanterna|flash)(?: do celular)?$/.exec(n);
  if (luz) return { acao: 'lanterna', args: { ligar: !/^(?:des|apag)/.test(luz[1]!) } };

  if (new RegExp(`^(?:como (?:esta|ta|anda|vai) (?:o |a )?(?:meu |minha )?(?:${CELULAR}|bateria)|(?:quanto|quanta|qual)\\b.*\\bbateria\\b.*|(?:estado|status) d[aeo] (?:${CELULAR}|bateria)|bateria)$`).test(n)) return { acao: 'estado_do_celular', args: {} };

  if (sistema === 'android') {
    const volume = new RegExp(`\\bvolume d[eoa] (?:${CELULAR}|musica|midia|video)\\b.*?(?:\\b(\\d{1,3})\\b|\\b(maximo|talo|minimo|zero|metade|mudo)\\b)`).exec(n);
    if (volume) return { acao: 'volume_do_celular', args: { valor: volume[1] ? Math.min(100, Number(volume[1])) : { maximo: 100, talo: 100, metade: 50 }[volume[2]!] ?? 0 } };
    const musica = /^(?:(pausa|pause|pausar|para|pare)|(toca|toque|tocar|continua|continue|despausa|volta a tocar)|(pula|pule|passa|passe|proxima)|(volta|volte|anterior)) ?(?:a |o |essa |esse |de )?(?:musica|som|faixa|podcast)(?: (anterior))?$/.exec(n);
    if (musica) return { acao: 'controlar_musica', args: { fazer: musica[4] || musica[5] ? 'anterior' : musica[1] ? 'pausar' : musica[2] ? 'tocar' : 'proxima' } };
    const tempo = /^(?:(?:coloca|coloque|cria|crie|poe|ponha|bota|bote|liga|inicia|faz|marca|conta) )?(?:um |o )?(?:cronometro|timer|temporizador|contagem(?: regressiva)?)(?: (?:de|para|pra|com|em))? (.+)$/.exec(n) ?? /^cont[ae] (\d+ (?:segundos?|minutos?|horas?)(?: e meia)?)$/.exec(n);
    const segundos = tempo && duracao(tempo[1]!, agora);
    if (segundos) return { acao: 'cronometro', args: { segundos } };
  }

  if (/^(?:me acord[ae]|(?:(?:coloca|coloque|cria|crie|poe|ponha|bota|bote|liga|ativa|marca|define|programa)r? )?(?:um |o |meu )?(?:alarme|despertador))\b/.test(n)) {
    const q = extrairQuando(texto, agora);
    if (!q?.comHora) return null;
    const uteis = /\b(?:segunda (?:a|ate) sexta|dias? (?:de semana|uteis?))\b/.test(n);
    const fim = /\bfins? de semana\b/.test(n);
    const repetir: Repeticao = uteis ? 'segunda a sexta' : fim ? 'fim de semana' : q.repetir === 'diario' ? 'todo dia' : 'nunca';
    // O relógio do celular só entende a próxima vez daquela hora. Mais longe que isso, ou no iPhone, vira lembrete.
    const longe = q.quando.getTime() - agora.getTime() > 86_400_000;
    if (sistema === 'iphone' || q.repetir === 'semanal' && !uteis || repetir === 'nunca' && longe) return { acao: 'criar_lembrete', args: { texto: n.startsWith('me acord') ? 'Acordar' : 'Alarme', quando: q.quando.toISOString(), ...(q.repetir ? { repetir: q.repetir } : {}) } };
    return { acao: 'criar_alarme', args: { hora: `${dois(q.quando.getHours())}:${dois(q.quando.getMinutes())}`, repetir } };
  }

  const atalho = sistema === 'iphone' && /^(?:roda|rode|rodar|executa|execute|executar|usa|use|usar|abre|abra|faz|chama) (?:o |a |meu )?atalho (?:d[eao] |chamado )?["“']?(.{1,80}?)["”']?$/i.exec(texto);
  if (atalho) return { acao: 'rodar_atalho', args: { nome: atalho[1]!.trim() } };

  const numero = /^(?:liga|ligue|ligar|telefona|disca|disque)(?: (?:pra|para|pro))?(?: o)?(?: numero)? (\+?[\d\s().-]{3,20})$/.exec(n);
  if (numero) return { acao: 'ligar_para', args: { numero: numero[1]!.trim() } };

  const zap = /^(?:manda|mande|mandar|envia|envie|escreve|escreva)(?: (?:uma )?mensagem)? (?:no|pelo) (?:whats ?app|zap|whats)(?::| que| dizendo(?: que)?| falando(?: que)?| assim)? (\S.*)$/i.exec(texto);
  // "Manda no WhatsApp pro João que..." precisa achar o contato: isso é com a IA.
  if (zap && !/^(?:pr[oa]s?|para|pra)\s/i.test(zap[1]!)) return { acao: 'mandar_mensagem', args: { onde: 'whatsapp', texto: zap[1]!.replace(/^:\s*/, '') } };

  const rota = /^(?:como (?:e que )?(?:eu )?(?:chego|chegar|faco (?:pra|para) chegar)|me lev[ae]|(?:traca |faz |abre )?(?:a |uma )?rota|naveg[ae]) (?:em|no|na|nos|nas|ao|a|ate|para|pra|pro)(?: (?:o|a|os|as))? (.{3,120})$/.exec(n);
  const mapa = rota ?? /^(?:mostr[ae]|abr[ae]|procur[ae]|ach[ae]) (?:o |a )?(.{3,120}) (?:no|n[oa]s) mapas?$/.exec(n);
  if (mapa) return { acao: 'abrir_mapa', args: { lugar: texto.slice(n.indexOf(mapa[1]!), n.indexOf(mapa[1]!) + mapa[1]!.length), ...(rota ? { rota: true } : {}) } };

  const painel = /^(?:abr[ae]|liga|ligue|desliga|desligue|ativa|ative|desativa|desative|coloca|tira)(?: (?:as? |os? )?(?:configurac\w+|ajustes?|opc\w+|painel) d[eoa]s?)? (?:o |a |os |as |em |no |do )?(wi-?fi|bluetooth|dados moveis|internet movel|modo aviao|localizacao|gps|nfc)(?: do celular)?$/.exec(n);
  if (painel) return { acao: 'abrir_painel', args: { qual: ({ bluetooth: 'bluetooth', nfc: 'nfc', localizacao: 'localizacao', gps: 'localizacao', 'modo aviao': 'aviao', 'dados moveis': 'dados', 'internet movel': 'dados' } as Record<string, Painel>)[painel[1]!] ?? 'wifi' } };
  return null;
}

export function ferramentasDoAparelho(a: Aparelho): Ferramenta[] {
  const android = a.sistema === 'android';
  const base = ferramentasDoPc({ abrirEndereco: (u) => a.abrirEndereco(u), abrirPrograma: (n) => a.abrirAplicativo(n), estado: () => Promise.reject(new ErroFerramenta('Isso é do PC.')) })
    .filter((f) => f.nome !== 'estado_pc')
    .map((f): Ferramenta => {
      if (f.nome === 'abrir_programa') return { ...f, titulo: 'Abrir aplicativo', descricao: 'Abre um aplicativo instalado no celular, pelo nome.', parametros: esquema({ nome: { type: 'string', description: 'Nome do aplicativo', maxLength: 100 } }, ['nome']) };
      if (f.nome !== 'abrir_site') return f;
      return {
        ...f, titulo: 'Abrir aplicativo ou site conhecido', descricao: `Abre um destes, no aplicativo se ele estiver instalado: ${Object.keys(SITES).join(', ')}.`,
        executar: async (args, ctx) => {
          if (PEDE_SITE.test(normalizar(ctx.pedido ?? ''))) return f.executar(args, ctx);
          try { return { texto: `Abrindo ${await a.abrirAplicativo(String(args.site))}.` }; } catch (e) {
            if (!(e instanceof ErroFerramenta)) throw e;
            return f.executar(args, ctx);
          }
        },
      };
    });
  const numero = { type: 'string' as const, description: 'Número com DDD, se a pessoa disse', maxLength: 30 };
  const soNumero = (n: unknown): string => String(n ?? '').replace(/[^\d+*#]/g, '');
  return [
    ...base,
    {
      nome: 'estado_do_celular', titulo: 'Estado do celular', grupo: 'pc', nivel: 'livre', soLeitura: true, descricao: 'Bateria, internet, espaço e memória do celular.', parametros: esquema(),
      executar: async () => ({ texto: falarAparelho(await a.estado()) }),
    },
    {
      nome: 'lanterna', titulo: 'Lanterna', grupo: 'pc', nivel: 'livre', descricao: 'Liga ou desliga a lanterna do celular.', parametros: esquema({ ligar: { type: 'boolean', description: 'true para ligar' } }, ['ligar']),
      executar: async ({ ligar }) => { await a.lanterna(ligar === true); return { texto: ligar ? 'Lanterna ligada.' : 'Lanterna desligada.', desfazer: async () => { await a.lanterna(ligar !== true); return ligar ? 'Desliguei a lanterna.' : 'Liguei a lanterna.'; } }; },
    },
    {
      nome: 'ligar_para', titulo: 'Abrir o discador', grupo: 'pc', nivel: 'livre', sai: true, descricao: 'Deixa um número pronto no discador. Quem aperta o botão de ligar é a pessoa.',
      parametros: esquema({ numero: { ...numero, description: 'O número' } }, ['numero']),
      executar: async (x) => {
        const n = soNumero(x.numero).replace(/[*#]/g, '');
        if (n.replace(/\D/g, '').length < 3) throw new ErroFerramenta('Faltou o número.');
        await a.abrirEndereco(`tel:${n}`);
        return { texto: 'O número está no discador. É só tocar para ligar.' };
      },
    },
    {
      nome: 'mandar_mensagem', titulo: 'Deixar uma mensagem pronta', grupo: 'pc', nivel: 'confirmar', autonoma: 'sem-externo', sai: true,
      descricao: 'Abre o WhatsApp, o SMS, o e-mail ou outro aplicativo com a mensagem escrita. A pessoa escolhe para quem vai, se faltar o número, e é ela que toca em enviar.',
      parametros: esquema({
        texto: { type: 'string', description: 'A mensagem, como deve ser enviada', maxLength: 4000 }, onde: { type: 'string', description: 'Por onde. Padrão: whatsapp', enum: ['whatsapp', 'sms', 'email', 'outro'] },
        numero, email: { type: 'string', description: 'Só para e-mail: o endereço, se a pessoa disse', maxLength: 200 }, assunto: { type: 'string', description: 'Só para e-mail', maxLength: 200 },
      }, ['texto']),
      liberada: (x, _c, { pedido }) => foiDito(`${String(x.texto)} ${String(x.numero ?? '')} ${String(x.email ?? '')}`, pedido),
      detalhe: (x) => `${String(x.texto)}\n${x.numero || x.email ? `Para: ${String(x.numero ?? x.email)}\n` : ''}Eu só deixo pronto: quem toca em enviar é você.`,
      executar: async (x) => {
        const texto = encodeURIComponent(String(x.texto));
        const n = soNumero(x.numero).replace(/[*#]/g, '');
        // O WhatsApp quer o país na frente, e quem fala daqui diz só o DDD.
        const comPais = n.startsWith('+') ? n.slice(1) : /^\d{10,11}$/.test(n) ? `55${n}` : n;
        if (x.onde === 'outro') await a.compartilhar(String(x.texto));
        else if (x.onde === 'sms') await a.abrirEndereco(`sms:${n}${android ? '?' : '&'}body=${texto}`);
        else if (x.onde === 'email') await a.abrirEndereco(`mailto:${encodeURIComponent(String(x.email ?? '')).replace(/%40/g, '@')}?subject=${encodeURIComponent(String(x.assunto ?? ''))}&body=${texto}`);
        else await a.abrirEndereco(`https://wa.me/${comPais}?text=${texto}`);
        return { texto: x.numero || x.email ? 'A mensagem está pronta. É só tocar em enviar.' : 'A mensagem está pronta. Escolha para quem vai e toque em enviar.' };
      },
    },
    {
      nome: 'abrir_mapa', titulo: 'Abrir o mapa', grupo: 'pc', nivel: 'livre', sai: true, descricao: 'Mostra um lugar no mapa ou abre a rota até ele.',
      parametros: esquema({ lugar: { type: 'string', description: 'Nome ou endereço', maxLength: 200 }, rota: { type: 'boolean', description: 'true para traçar a rota até lá' } }, ['lugar']),
      liberada: (x, _c, { pedido }) => foiDito(String(x.lugar), pedido),
      executar: async (x) => {
        const q = encodeURIComponent(String(x.lugar));
        await a.abrirEndereco(x.rota ? `https://www.google.com/maps/dir/?api=1&destination=${q}` : `https://www.google.com/maps/search/?api=1&query=${q}`);
        return { texto: x.rota ? `Abrindo a rota até ${String(x.lugar)}.` : `Abrindo ${String(x.lugar)} no mapa.` };
      },
    },
    ...(android ? [
      {
        nome: 'volume_do_celular', titulo: 'Volume do celular', grupo: 'pc', nivel: 'livre', descricao: 'Muda o volume de músicas e vídeos do celular. Para a sua própria voz, use ajustar.',
        parametros: esquema({ valor: { type: 'number', description: 'De 0 a 100' } }, ['valor']),
        executar: async (x) => { const v = Math.round(Math.min(100, Math.max(0, Number(x.valor)))); await a.volume(v); return { texto: v ? `Volume do celular em ${v}%.` : 'Deixei o celular sem som.' }; },
      },
      {
        nome: 'controlar_musica', titulo: 'Controlar a música', grupo: 'pc', nivel: 'livre', descricao: 'Toca, pausa ou troca a música ou o vídeo que está tocando, em qualquer aplicativo.',
        parametros: esquema({ fazer: { type: 'string', description: 'O que fazer', enum: ['tocar', 'pausar', 'proxima', 'anterior'] } }, ['fazer']),
        executar: async (x) => { await a.midia(x.fazer as 'tocar'); return { texto: { tocar: 'Tocando.', pausar: 'Pausei.', proxima: 'Passei para a próxima.', anterior: 'Voltei para a anterior.' }[String(x.fazer)]! }; },
      },
      {
        nome: 'criar_alarme', titulo: 'Criar alarme', grupo: 'dia', nivel: 'livre', descricao: 'Cria um alarme no relógio do celular, que toca mesmo no silencioso. Vale para a próxima vez daquela hora. Para um dia mais longe, use criar_lembrete.',
        parametros: esquema({ hora: { type: 'string', description: 'Como 07:30', maxLength: 5 }, texto: { type: 'string', description: 'Nome do alarme', maxLength: 80 }, repetir: { type: 'string', description: 'Padrão: nunca', enum: Object.keys(DIAS) } }, ['hora']),
        executar: async (x) => {
          const m = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(String(x.hora));
          if (!m) throw new ErroFerramenta('A hora precisa ser como 07:30.');
          const repetir = (x.repetir ?? 'nunca') as Repeticao;
          await a.alarme({ hora: Number(m[1]), minuto: Number(m[2]), texto: String(x.texto ?? ''), dias: DIAS[repetir] });
          return { texto: `Alarme marcado para ${Number(m[1])}h${m[2] === '00' ? '' : m[2]}${repetir === 'nunca' ? '' : `, ${repetir === 'segunda a sexta' ? 'de segunda a sexta' : repetir === 'fim de semana' ? 'no fim de semana' : repetir}`}. Para mudar ou apagar, abra o relógio.` };
        },
      },
      {
        nome: 'cronometro', titulo: 'Contagem regressiva', grupo: 'dia', nivel: 'livre', descricao: 'Começa uma contagem regressiva no relógio do celular.',
        parametros: esquema({ segundos: { type: 'number', description: 'Quanto tempo, em segundos' }, texto: { type: 'string', description: 'Para que é', maxLength: 80 } }, ['segundos']),
        executar: async (x) => {
          const s = Math.round(Number(x.segundos));
          if (!(s >= 1 && s <= 86_400)) throw new ErroFerramenta('Escolha entre 1 segundo e 24 horas.');
          await a.cronometro(s, String(x.texto ?? ''));
          return { texto: `Contando ${falarDuracao(s)}.` };
        },
      },
      {
        nome: 'abrir_painel', titulo: 'Abrir um painel do celular', grupo: 'pc', nivel: 'livre', descricao: 'Abre o painel de Wi-Fi, Bluetooth, dados móveis e outros. O Android não deixa um aplicativo ligar ou desligar isso sozinho: a pessoa toca.',
        parametros: esquema({ qual: { type: 'string', description: 'Qual', enum: Object.keys(PAINEIS) } }, ['qual']),
        executar: async (x) => { await a.painel(x.qual as Painel); return { texto: `Abri o painel de ${PAINEIS[x.qual as Painel]}. É só tocar.` }; },
      },
    ] satisfies Ferramenta[] : [
      {
        nome: 'rodar_atalho', titulo: 'Rodar um atalho do iPhone', grupo: 'pc', nivel: 'confirmar', autonoma: 'sem-externo', sai: true,
        descricao: 'Roda um atalho que a pessoa já montou no aplicativo Atalhos, pelo nome exato. É assim que o iPhone deixa mudar volume, música, alarme, luzes da casa e outras coisas. Só use um nome que ela disse ou que está na memória.',
        parametros: esquema({ nome: { type: 'string', description: 'O nome do atalho, como a pessoa disse', maxLength: 100 }, texto: { type: 'string', description: 'Um texto para o atalho receber, se ele pedir um', maxLength: 2000 } }, ['nome']),
        liberada: (x, _c, { pedido }) => foiDito(`${String(x.nome)} ${String(x.texto ?? '')}`, pedido),
        detalhe: (x) => `Atalho "${String(x.nome)}"${x.texto ? `, com o texto: ${String(x.texto)}` : ''}`,
        executar: async (x) => { await a.atalho(String(x.nome).trim(), String(x.texto ?? '')); return { texto: `Rodando o atalho ${String(x.nome).trim()}.` }; },
      },
    ] satisfies Ferramenta[]),
  ];
}

/** O aplicativo com aquele nome. Prefere o nome inteiro, depois o começo, depois a palavra. */
export function acharAplicativo<T extends { nome: string }>(pedido: string, apps: readonly T[]): T | null {
  const juntar = (t: string) => normalizar(t).replace(/[^a-z0-9]+/g, '');
  const quer = normalizar(pedido).replace(/^(?:(?:o|a|os|as|meu|minha) )+/, '').replace(/^(?:app|aplicativo)(?: d[eoa])? /, '').trim();
  const junto = juntar(quer);
  if (!junto) return null;
  const com = apps.map((a) => ({ a, n: normalizar(a.nome), j: juntar(a.nome) }));
  const apelido = APELIDOS[junto];
  for (const serve of [(x: typeof com[number]) => x.j === junto, (x: typeof com[number]) => apelido !== undefined && apelido.includes(x.j), (x: typeof com[number]) => x.n.startsWith(`${quer} `), (x: typeof com[number]) => junto.length > 3 && x.j.startsWith(junto), (x: typeof com[number]) => ` ${x.n} `.includes(` ${quer} `)]) {
    const achado = com.filter(serve).sort((x, y) => x.j.length - y.j.length)[0];
    if (achado) return achado.a;
  }
  return null;
}
/** O mesmo aplicativo tem outro nome em cada marca e em cada idioma. */
const APELIDOS: Record<string, string[]> = {
  zap: ['whatsapp'], whats: ['whatsapp'], insta: ['instagram'], face: ['facebook'], twitter: ['x'], navegador: ['chrome', 'samsunginternet', 'firefox', 'browser'], internet: ['chrome', 'samsunginternet'],
  camera: ['camera'], fotos: ['googlefotos', 'fotos', 'photos', 'galeria', 'gallery'], galeria: ['galeria', 'gallery', 'fotos', 'photos', 'googlefotos'], configuracoes: ['configuracoes', 'config', 'settings', 'ajustes'], ajustes: ['ajustes', 'configuracoes', 'config', 'settings'],
  mapa: ['maps', 'googlemaps', 'mapas'], mapas: ['maps', 'googlemaps', 'mapas'], calculadora: ['calculadora', 'calculator'], relogio: ['relogio', 'clock'], calendario: ['agenda', 'googleagenda', 'calendar', 'calendario'], agenda: ['agenda', 'googleagenda', 'calendario', 'calendar'],
  mensagens: ['mensagens', 'messages', 'mensagem'], sms: ['mensagens', 'messages'], telefone: ['telefone', 'phone'], contatos: ['contatos', 'contacts', 'pessoas'], arquivos: ['arquivos', 'files', 'meusarquivos', 'gerenciadordearquivos'], email: ['gmail', 'email', 'outlook'], loja: ['playstore', 'googleplaystore', 'appstore'], playstore: ['playstore', 'googleplaystore'],
};
