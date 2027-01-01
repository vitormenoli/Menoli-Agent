/** As imagens do navegador dele chegam várias por segundo: vão direto para quem desenha, sem passar pelo estado da tela. */
let desenhar: ((dados: string) => void) | null = null;
export const definirQuadro = (f: ((dados: string) => void) | null): void => { desenhar = f; };
export const chegouQuadro = (dados: string): void => desenhar?.(dados);
