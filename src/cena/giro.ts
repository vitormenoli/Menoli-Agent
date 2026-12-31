/** O empurrão da mão no núcleo. Quem escreve é o controle com a mão, e a cena lê a cada quadro. */
export const giro = { segura: false, dx: 0, dy: 0, f: 1 };

/** Quanto ele vira por ponto que a mão anda: atravessar o núcleo dá meia volta. */
const POR_PONTO = 0.0075;

/** Vira junto com a mão, continua no embalo quando ela solta e volta devagar para a posição de sempre. */
export class Embalo {
  x = 0;
  y = 0;
  escala = 1;
  private vx = 0;
  private vy = 0;

  passar(dt: number): void {
    const { dx, dy } = giro;
    giro.dx = giro.dy = 0;
    if (giro.segura) {
      this.x += dy * POR_PONTO;
      this.y += dx * POR_PONTO;
      const k = 1 - Math.exp(-dt * 12);
      this.vx += ((dy * POR_PONTO) / Math.max(dt, 0.008) - this.vx) * k;
      this.vy += ((dx * POR_PONTO) / Math.max(dt, 0.008) - this.vy) * k;
      this.escala += (Math.max(0.5, Math.min(2.2, giro.f)) - this.escala) * (1 - Math.exp(-dt * 14));
      return;
    }
    const solto = Math.exp(-dt * 1.1);
    this.x += this.vx * dt;
    this.y += this.vy * dt;
    this.vx *= solto;
    this.vy *= solto;
    // Sem pressa, e pelo caminho mais curto: quem deu três voltas não desfaz as três.
    const volta = (1 - Math.exp(-dt * 1.4)) * Math.max(0, 1 - Math.hypot(this.vx, this.vy) / 1.2);
    const inteira = (v: number) => Math.round(v / (Math.PI * 2)) * Math.PI * 2;
    this.x += (inteira(this.x) - this.x) * volta;
    this.y += (inteira(this.y) - this.y) * volta;
    this.escala += (1 - this.escala) * (1 - Math.exp(-dt * 3));
  }
}
