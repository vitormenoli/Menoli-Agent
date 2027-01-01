import { useEstado } from './estado';

/** O aplicativo precisa saber o endereço para a bandeja e para a janela da nuvem. */
export function contarNuvem(contar: (endereco: string) => void): void {
  let antes: string | null = null;
  const olhar = (): void => {
    const r = useEstado.getState().retrato;
    if (!r || r.config.enderecoNuvem === antes) return;
    antes = r.config.enderecoNuvem;
    contar(antes);
  };
  useEstado.subscribe(olhar);
  olhar();
}
