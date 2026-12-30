/** Junta o microfone em blocos e manda para a página, que decide o que é fala. */
class Gravador extends AudioWorkletProcessor {
  constructor() {
    super();
    this.bloco = new Float32Array(2048);
    this.i = 0;
  }
  process([entrada]) {
    const canal = entrada[0];
    if (canal) {
      for (const amostra of canal) {
        this.bloco[this.i++] = amostra;
        if (this.i === this.bloco.length) {
          this.port.postMessage(this.bloco);
          this.bloco = new Float32Array(2048);
          this.i = 0;
        }
      }
    }
    return true;
  }
}
registerProcessor('gravador', Gravador);
