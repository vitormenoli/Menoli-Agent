import { adiantarDoDisco, extrasDaTarefa } from './adiantar';
import { sozinhoDoDisco } from './sozinho';
import { agentesDoDisco } from './agentes';
import { configPadrao, juntarConfig } from './config';
import { presencaDoDisco } from './fora';
import { jaSugeridosDoDisco } from './repete';
import { focoDoDisco } from './foco';
import { habilidadesDoDisco } from './habilidades';
import { objetivosDoDisco } from './objetivos';
import { baralhosDoDisco } from './cartoes';
import { pessoasDoDisco } from './pessoas';
import { projetosDoDisco } from './projetos';
import { regrasDoDisco } from './regras';
import { rondaDoDisco } from './ronda';
import { cadernosDoDisco } from './cadernos';
import { paineisDoDisco } from './paineis';
import { miniappsDoDisco } from './miniapps';
import { lerRotinas } from './rotinas';
import type { Dados } from './tipos';

/** Lê o que foi guardado, aceitando só o que tem a forma certa. Um texto que não é JSON lança erro: quem guarda decide o que fazer com ele. */
export function lerDados(cru: string): Dados {
  const j = JSON.parse(cru) as Partial<Dados>;
  const lista = <T>(v: T[] | undefined): T[] => (Array.isArray(v) ? v : []);
  const g = j.gravacao;
  return {
    config: juntarConfig(configPadrao(), j.config),
    desenhos: lista(j.desenhos).filter((d) => typeof d?.id === 'string' && typeof d.nome === 'string' && typeof d.pecas === 'string'),
    tarefas: lista(j.tarefas).map(({ adianto: _a, deFora: _d, ...t }, i) => ({ ...t, ...extrasDaTarefa(j.tarefas![i]!) })), lembretes: lista(j.lembretes), compromissos: lista(j.compromissos),
    notas: lista(j.notas), fatos: lista(j.fatos), rotinas: lerRotinas(j.rotinas), regras: regrasDoDisco(j.regras), pessoas: pessoasDoDisco(j.pessoas), baralhos: baralhosDoDisco(j.baralhos), miniapps: miniappsDoDisco(j.miniapps), habilidades: habilidadesDoDisco(j.habilidades), agentes: agentesDoDisco(j.agentes), projetos: projetosDoDisco(j.projetos), objetivos: objetivosDoDisco(j.objetivos), ronda: rondaDoDisco(j.ronda), adiantar: adiantarDoDisco(j.adiantar), sozinho: sozinhoDoDisco(j.sozinho), presenca: presencaDoDisco(j.presenca), repete: jaSugeridosDoDisco(j.repete), foco: focoDoDisco(j.foco), cadernos: cadernosDoDisco(j.cadernos), paineis: paineisDoDisco(j.paineis), atividades: lista(j.atividades),
    ...(typeof j.criadorCitadoEm === 'string' ? { criadorCitadoEm: j.criadorCitadoEm.slice(0, 10) } : {}),
    ...(typeof j.versaoDispensada === 'string' ? { versaoDispensada: j.versaoDispensada.slice(0, 20) } : {}),
    ...(typeof j.versaoUsada === 'string' ? { versaoUsada: j.versaoUsada.slice(0, 20) } : {}),
    ...(typeof j.aoVivo?.dia === 'string' && Number.isFinite(j.aoVivo.segundos) ? { aoVivo: { dia: j.aoVivo.dia.slice(0, 10), segundos: Math.max(0, j.aoVivo.segundos) } } : {}),
    ...(g && !Number.isNaN(Date.parse(g.inicio)) && (g.fim === undefined || !Number.isNaN(Date.parse(g.fim))) ? { gravacao: {
      inicio: g.inicio, ...(g.fim ? { fim: g.fim } : {}),
      marcas: lista(g.marcas).filter((m) => Number.isFinite(m?.em) && typeof m.nota === 'string'), avisos: lista(g.avisos).filter((a) => typeof a === 'string'),
    } } : {}),
  };
}
