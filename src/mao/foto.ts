import '@fontsource-variable/space-grotesk';
import { abrirCamera, motivo } from './webcam';

/** A webcam abre escura e clareia aos poucos: espera a luz parar de mudar, sem passar disto. */
const ESPERA = { minima: 700, maxima: 2500 };
const LADO = 1280;

const espera = (ms: number) => new Promise((ok) => setTimeout(ok, ms));

/** A claridade média da imagem, de 0 a 255, medida em uma cópia pequena. */
function claridade(video: HTMLVideoElement, c: CanvasRenderingContext2D): number {
  c.drawImage(video, 0, 0, 32, 24);
  const { data } = c.getImageData(0, 0, 32, 24);
  let s = 0;
  for (let i = 0; i < data.length; i += 4) s += data[i]! + data[i + 1]! + data[i + 2]!;
  return s / (data.length / 4) / 3;
}

export function tirarFoto(app: NonNullable<Window['menoliMao']>): void {
  const caixa = document.getElementById('foto')!;
  const video = document.getElementById('ao-vivo') as HTMLVideoElement;
  const texto = document.getElementById('foto-estado')!;
  document.getElementById('foto-fechar')!.addEventListener('click', () => app.desligar());
  caixa.hidden = false;
  app.aoMudar((m) => {
    if (m.tipo !== 'foto') return;
    void (async () => {
      const fluxo = await abrirCamera(m.camera, { width: 1280, height: 720 });
      try {
        video.srcObject = fluxo;
        await video.play();
        caixa.classList.add('ligada');
        texto.textContent = 'Olhando';
        const pequeno = document.createElement('canvas');
        [pequeno.width, pequeno.height] = [32, 24];
        const c = pequeno.getContext('2d', { willReadFrequently: true })!;
        const inicio = performance.now();
        let antes = -99;
        let parada = 0;
        while (performance.now() - inicio < ESPERA.maxima) {
          await espera(120);
          const luz = claridade(video, c);
          parada = Math.abs(luz - antes) < 2.5 ? parada + 1 : 0;
          antes = luz;
          if (parada >= 2 && luz > 6 && performance.now() - inicio >= ESPERA.minima) break;
        }
        const e = Math.min(1, LADO / Math.max(video.videoWidth, video.videoHeight));
        const foto = document.createElement('canvas');
        [foto.width, foto.height] = [Math.round(video.videoWidth * e), Math.round(video.videoHeight * e)];
        // A prévia é espelhada, como em um espelho. A foto não: senão a IA leria tudo ao contrário.
        foto.getContext('2d')!.drawImage(video, 0, 0, foto.width, foto.height);
        const dados = foto.toDataURL('image/jpeg', 0.85).split(',')[1]!;
        caixa.classList.add('clique');
        texto.textContent = 'Pronto';
        await espera(260);
        app.foto(dados);
      } finally { fluxo.getTracks().forEach((t) => t.stop()); }
    })().catch((e: unknown) => app.falhou(motivo(e)));
  });
  app.pronta();
}
