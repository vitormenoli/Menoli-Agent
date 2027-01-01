import { nomeDasTeclas, type ConfigTeclas, type EstadoDasTeclas } from './teclas';

/** O que uma tecla faz com a janela do Menoli na frente. */
export type FazTecla = 'parar' | 'escrever' | 'falar' | 'mutar' | 'nova' | 'conversas' | 'ajustes' | 'atras' | 'copiar' | 'teclado' | 'achar' | 'maior' | 'menor' | 'normal';
export interface Tecla { key: string; code: string; ctrlKey: boolean; shiftKey: boolean; altKey: boolean; metaKey: boolean }

/** `digitando`: o cursor está em um campo. No Mac, Ctrl com uma letra já move o cursor, então vale o Command. */
export function fazDaTecla(e: Tecla, { mac, digitando }: { mac: boolean; digitando: boolean }): FazTecla | null {
  if (e.altKey) return null;
  const solta = !e.ctrlKey && !e.metaKey;
  if (solta) return e.key === 'Escape' ? 'parar' : e.key === '/' && !digitando ? 'escrever' : null;
  if (e.ctrlKey && !e.metaKey && !e.shiftKey && e.code === 'Space') return 'falar';
  if (e.ctrlKey && !e.metaKey && e.shiftKey && e.code === 'KeyM') return 'mutar';
  if (mac ? !e.metaKey || e.ctrlKey : !e.ctrlKey || e.metaKey) return null;
  // No teclado brasileiro e no americano a barra fica em teclas diferentes, e em alguns ela pede Shift.
  if (e.key === '/') return 'teclado';
  // O + pede Shift em quase todo teclado.
  if (e.key === '+' || e.key === '=') return 'maior';
  if (e.key === '-') return 'menor';
  if (e.key === '0' && !e.shiftKey) return 'normal';
  if (e.shiftKey) return e.code === 'KeyC' ? 'copiar' : null;
  return ({ n: 'nova', k: 'conversas', ',': 'ajustes', b: 'atras', f: 'achar' } as const)[e.key.toLowerCase()] ?? null;
}

export interface LinhaDoTeclado { teclas: string; faz: string }
export interface GrupoDoTeclado { nome: string; linhas: LinhaDoTeclado[] }

/** A lista que a pessoa vê. `app`: no programa instalado, que tem os atalhos do computador inteiro. */
export function listaDoTeclado(o: { mac: boolean; nome: string; /** No navegador, quem muda a letra é ele. */ letra?: boolean; config?: ConfigTeclas | undefined; valem?: EstadoDasTeclas | null | undefined }): GrupoDoTeclado[] {
  const c = o.mac ? 'Command' : 'Ctrl';
  const geral = (['barra', 'falar'] as const).flatMap((q) => (o.valem?.[q] && o.config?.[q] ? [{ teclas: nomeDasTeclas(o.config[q], o.mac), faz: q === 'barra' ? 'Abre a barra rápida' : 'Abre o microfone' }] : []));
  return [
    ...(geral.length ? [{ nome: 'Com qualquer programa na frente', linhas: geral }] : []),
    { nome: `Na janela do ${o.nome}`, linhas: [
      { teclas: `${c}+N`, faz: 'Conversa nova' }, { teclas: `${c}+K`, faz: 'Procura nas conversas' }, { teclas: `${c}+F`, faz: 'Procura nesta conversa' }, { teclas: `${c}+B`, faz: 'Continua este pedido em segundo plano' },
      { teclas: 'Esc', faz: 'Para o que eu estou fazendo ou falando' }, { teclas: 'Ctrl+Espaço', faz: 'Abre ou fecha o microfone' }, { teclas: 'Ctrl+Shift+M', faz: 'Muta o microfone' },
      { teclas: `${c}+Shift+C`, faz: 'Copia a última resposta' }, { teclas: `${c}+,`, faz: 'Configurações' }, ...(o.letra ? [{ teclas: `${c}+ +`, faz: 'Letra maior' }, { teclas: `${c}+-`, faz: 'Letra menor' }, { teclas: `${c}+0`, faz: 'Letra no tamanho normal' }] : []), { teclas: `${c}+/`, faz: 'Mostra esta lista' },
    ] },
    { nome: 'No campo de escrever', linhas: [
      { teclas: '/', faz: 'Vai para o campo. No começo dele, abre a lista de comandos' }, { teclas: '@', faz: 'Acha um arquivo ou um agente pelo nome' },
      { teclas: 'Enter', faz: 'Manda. Com um pedido andando, entra na fila' }, { teclas: 'Shift+Enter', faz: 'Pula uma linha' },
      { teclas: 'Seta para cima', faz: 'Com o campo vazio, traz os seus pedidos de antes' },
    ] },
  ];
}

/** A seta para cima em um campo vazio, e as próximas enquanto o texto ainda é o que ela trouxe. Nulo: a seta só move o cursor. */
export function pedidoDeAntes(pedidos: readonly string[], texto: string, onde: number | null, para: 'cima' | 'baixo'): { texto: string; onde: number | null } | null {
  const valendo = onde !== null && pedidos[onde] === texto;
  if (!valendo && (texto !== '' || para === 'baixo')) return null;
  const novo = valendo ? onde + (para === 'cima' ? -1 : 1) : pedidos.length - 1;
  if (novo < 0) return pedidos.length ? { texto, onde } : null;
  return novo >= pedidos.length ? { texto: '', onde: null } : { texto: pedidos[novo]!, onde: novo };
}
