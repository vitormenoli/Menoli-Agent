import { AVISA_ANTES, falarQuando, proximaVez } from '../../nucleo/datas';
import type { Deposito } from '../../nucleo/deposito';
import type { Dados, Lembrete } from '../../nucleo/tipos';
import type { Ponte } from './ponte';

/** Uma notificação marcada no sistema: chega mesmo com o Menoli fechado. */
export interface Aviso {
  id: string;
  quando: number;
  titulo: string;
  texto: string;
  repetir?: 'diario' | 'semanal';
  /** Aparece mesmo com ele aberto. Lembretes e compromissos não precisam: ele fala. */
  sempre?: true;
}
/** O iPhone guarda no máximo 64. */
const MAXIMO = 60;
/** "De hora em hora" e "todo dia 10" o sistema não sabe repetir: vão as próximas vezes, uma a uma, e a lista se renova quando ele abre. */
const VEZES = { cada: 24, mensal: 3 };
const MARCA = '~';

function avisosDoLembrete(l: Lembrete, titulo: string, agora: Date): Aviso[] {
  const um = { id: `l-${l.id}`, quando: new Date(l.quando).getTime(), titulo, texto: l.texto };
  if (!l.cada && l.repetir !== 'mensal') return [{ ...um, ...(l.repetir ? { repetir: l.repetir } : {}) }];
  const lista: Aviso[] = [];
  let quando: Date | null = new Date(l.quando);
  if (quando <= agora) quando = proximaVez(l, agora);
  for (let i = 0; quando && i < (l.cada ? VEZES.cada : VEZES.mensal); i++) {
    lista.push({ ...um, id: `${um.id}${MARCA}${quando.getTime()}`, quando: quando.getTime() });
    quando = proximaVez({ ...l, quando: quando.toISOString() }, quando);
  }
  return lista;
}

export function montarAvisos(d: Readonly<Dados>, agora: Date): Aviso[] {
  const t = agora.getTime();
  const lista: Aviso[] = d.lembretes.filter((l) => !l.avisado).flatMap((l) => avisosDoLembrete(l, d.config.nome, agora));
  for (const c of d.compromissos.filter((x) => !x.avisado)) {
    const inicio = new Date(c.inicio).getTime();
    // Marcado para daqui a pouco: avisa na hora, e não no passado.
    const min = c.avisar ?? AVISA_ANTES;
    const antes = inicio - min * 60_000;
    const quando = antes > t ? antes : inicio;
    const falta = min < 60 ? `Daqui a ${min === 1 ? '1 minuto' : `${min} minutos`}` : falarQuando(new Date(inicio), new Date(quando)).replace(/^./, (x) => x.toUpperCase());
    lista.push({ id: `c-${c.id}`, quando, titulo: quando < inicio ? falta : 'Agora', texto: c.titulo });
  }
  for (const r of d.rotinas) {
    if (!r.ligada || !r.hora) continue;
    const [h, m] = r.hora.split(':').map(Number) as [number, number];
    const dias = r.dias?.length ? r.dias : [0, 1, 2, 3, 4, 5, 6];
    for (const dia of dias.length === 7 ? [null] : dias) {
      const q = new Date(agora);
      q.setHours(h, m, 0, 0);
      if (dia !== null) q.setDate(q.getDate() + ((dia - q.getDay() + 7) % 7));
      if (q <= agora) q.setDate(q.getDate() + (dia === null ? 1 : 7));
      lista.push({ id: `r-${r.id}${dia === null ? '' : `-${dia}`}`, quando: q.getTime(), titulo: r.nome, texto: 'Toque para eu rodar esta rotina.', repetir: dia === null ? 'diario' : 'semanal' });
    }
  }
  return lista.filter((a) => a.quando > t || a.repetir).sort((a, b) => a.quando - b.quando).slice(0, MAXIMO);
}

/** Um lembrete que o sistema já mostrou não é dito de novo quando a pessoa volta horas depois. */
export function esquecerMostrados(deposito: Deposito, ids: readonly string[], agora: Date): void {
  const vistos = new Set(ids.map((id) => id.split(MARCA)[0]!));
  const velho = (l: Dados['lembretes'][number]) => !l.avisado && vistos.has(`l-${l.id}`) && agora.getTime() - new Date(l.quando).getTime() > 60_000;
  const visto = (c: Dados['compromissos'][number]) => !c.avisado && vistos.has(`c-${c.id}`) && agora.getTime() >= new Date(c.inicio).getTime() - (c.avisar ?? AVISA_ANTES) * 60_000;
  if (!deposito.ler().lembretes.some(velho) && !deposito.ler().compromissos.some(visto)) return;
  deposito.mudar((d) => {
    for (const c of d.compromissos.filter(visto)) c.avisado = true;
    for (const l of d.lembretes.filter(velho)) {
      const q = proximaVez(l, agora);
      if (q) l.quando = q.toISOString(); else l.avisado = true;
    }
  });
}

/** Manda a lista de novo só quando ela muda. */
export function cuidarDosAvisos(ponte: Ponte, deposito: Deposito): () => void {
  let ultima = '';
  let relogio: ReturnType<typeof setTimeout> | null = null;
  const mandar = () => {
    relogio = null;
    const lista = montarAvisos(deposito.ler(), new Date());
    const texto = JSON.stringify(lista);
    if (texto === ultima) return;
    ultima = texto;
    ponte.pedir('avisos', { lista }).catch(() => { ultima = ''; });
  };
  const mudou = () => { relogio ??= setTimeout(mandar, 300); };
  deposito.eventos.em('mudou', mudou);
  mudou();
  return mudou;
}
