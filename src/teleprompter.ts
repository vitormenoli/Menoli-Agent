import { novoNumero } from '../nucleo/ajustes';
import { acharNoRoteiro, estaNoRoteiro, LETRA, ordemDoTeleprompter, palavraLimpa, paragrafosDoRoteiro, RITMO, TELEPROMPTER, type ConfigTeleprompter, type OrdemDoTeleprompter } from '../nucleo/teleprompter';
import { configurar, useEstado } from './estado';

/** Muda a cada quadro, então fica fora do React. `ouvida` é a próxima palavra depois do que a pessoa falou. */
export const leitor = { palavra: 0, ouvida: 0, ouvidaEm: 0 };
let roteiro: string[] = [];

const { getState: ler, setState: mudar } = useEstado;
export const comoEsta = (): ConfigTeleprompter => ler().retrato?.config.teleprompter ?? TELEPROMPTER;
const trocar = (t: Partial<ConfigTeleprompter>): void => configurar({ teleprompter: t });

/** Só com o reconhecedor do próprio PC, e com o microfone aberto. */
export function podeSeguir(): boolean {
  const v = ler().retrato?.config.voz;
  return v !== undefined && (v.ouvir === 'embutido' || v.ouvir === 'aparelho') && v.sempreOuvindo && !v.mutado;
}

export function abrirTeleprompter(titulo: string, texto: string): void {
  const paragrafos = paragrafosDoRoteiro(texto);
  roteiro = paragrafos.flat().map(palavraLimpa);
  Object.assign(leitor, { palavra: 0, ouvida: 0, ouvidaEm: performance.now() });
  // Começa parado: a pessoa ainda vai se ajeitar na frente da câmera.
  mudar((s) => ({ teleprompter: { titulo, paragrafos, rolando: false, salto: (s.teleprompter?.salto ?? 0) + 1 }, janela: 'nenhuma' }));
}
export const fecharTeleprompter = (): void => { roteiro = []; mudar({ teleprompter: null }); };

function irPara(palavra: number): void {
  leitor.palavra = leitor.ouvida = Math.max(0, Math.min(roteiro.length, palavra));
  leitor.ouvidaEm = performance.now();
  mudar((s) => ({ teleprompter: s.teleprompter && { ...s.teleprompter, salto: s.teleprompter.salto + 1 } }));
}

export function mandarNoTeleprompter(ordem: OrdemDoTeleprompter): void {
  const t = ler().teleprompter;
  if (!t) return;
  const c = comoEsta();
  const rolar = (rolando: boolean) => { leitor.ouvida = leitor.palavra; leitor.ouvidaEm = performance.now(); mudar({ teleprompter: { ...t, rolando } }); };
  switch (ordem) {
    case 'fechar': return fecharTeleprompter();
    case 'pausar': return rolar(false);
    case 'continuar': if (t.paragrafos.length) { if (leitor.palavra >= roteiro.length - 1) irPara(0); mudar((s) => ({ teleprompter: s.teleprompter && { ...s.teleprompter, rolando: true } })); leitor.ouvidaEm = performance.now(); } return;
    case 'inicio': return irPara(0);
    case 'voltar': return irPara(leitor.palavra - 15);
    case 'avancar': return irPara(leitor.palavra + 15);
    case 'rapido': return trocar({ velocidade: novoNumero('mais rápido', c.velocidade, RITMO)! });
    case 'devagar': return trocar({ velocidade: novoNumero('mais devagar', c.velocidade, RITMO)! });
    case 'maior': return trocar({ tamanho: novoNumero('maior', c.tamanho, LETRA)! });
    case 'menor': return trocar({ tamanho: novoNumero('menor', c.tamanho, LETRA)! });
    case 'espelhar': return trocar({ espelhar: true });
    case 'desespelhar': return trocar({ espelhar: false });
    case 'seguir': return trocar({ seguirVoz: true });
    case 'nao_seguir': return trocar({ seguirVoz: false });
  }
}

/** Com o teleprompter aberto, o que se ouve é uma ordem ou é o roteiro. Verdadeiro: já foi resolvido aqui. */
export function ouvirNoTeleprompter(texto: string, chamou: boolean): boolean {
  const ordem = ordemDoTeleprompter(texto);
  if (ordem && (chamou || !estaNoRoteiro(roteiro, leitor.palavra, texto))) { mandarNoTeleprompter(ordem); return true; }
  if (chamou) return false;
  if (ler().teleprompter?.rolando && comoEsta().seguirVoz) {
    const achou = acharNoRoteiro(roteiro, leitor.ouvida, texto);
    if (achou !== null) { leitor.ouvida = achou; leitor.ouvidaEm = performance.now(); }
  }
  return false;
}
