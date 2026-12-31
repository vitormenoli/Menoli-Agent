import '@fontsource-variable/space-grotesk';
import { arrastavel } from '../mini/arrastar';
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

/** A prévia é espelhada, como em um espelho. A foto não: senão a IA leria tudo ao contrário. */
function fotografar(imagem: CanvasImageSource, largura: number, altura: number): string {
  const e = Math.min(1, LADO / Math.max(largura, altura));
  const foto = document.createElement('canvas');
  [foto.width, foto.height] = [Math.round(largura * e), Math.round(altura * e)];
  foto.getContext('2d')!.drawImage(imagem, 0, 0, foto.width, foto.height);
  return foto.toDataURL('image/jpeg', 0.85).split(',')[1]!;
}

/** Sem o espelho na tela, a câmera trabalha menos. */
const QUADROS = { naTela: 30, escondida: 15 };

/** Segura a câmera aberta, sem guardar nada, e entrega uma foto de agora quando pedem. Com `naTela`, a pessoa se vê no canto, como em um espelho. */
export function ficarLigada(app: NonNullable<Window['menoliMao']>): void {
  const caixa = document.getElementById('espelho')!;
  const video = document.getElementById('eu') as HTMLVideoElement;
  let faixa: MediaStreamTrack | null = null;
  let naTela = false;
  const mostrar = (): void => {
    caixa.hidden = !naTela;
    if (!faixa) return;
    video.srcObject = naTela ? new MediaStream([faixa]) : null;
    if (naTela) video.play().catch(() => undefined);
  };
  document.getElementById('espelho-esconder')!.addEventListener('click', () => app.esconder());
  document.getElementById('espelho-desligar')!.addEventListener('click', () => app.desligar());
  arrastavel(caixa, (fase) => app.arrastar(fase));
  const parou = 'A câmera parou de mandar imagem.';
  app.aoMudar((m) => {
    if (m.tipo === 'mostrar') {
      naTela = m.naTela;
      mostrar();
      // Nem toda câmera sabe mudar de ritmo já aberta. Sem isso, a imagem só fica menos lisa.
      faixa?.applyConstraints({ width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: naTela ? QUADROS.naTela : QUADROS.escondida } }).catch(() => undefined);
    }
    if (m.tipo === 'ligar') void abrirCamera(m.camera, { width: 1280, height: 720 }, naTela ? QUADROS.naTela : QUADROS.escondida).then((fluxo) => {
      faixa = fluxo.getVideoTracks()[0]!;
      faixa.addEventListener('ended', () => app.falhou('A câmera foi desconectada.'));
      mostrar();
      const { width, height } = faixa.getSettings();
      app.abriu(width && height ? width / height : undefined);
    }).catch((e: unknown) => app.falhou(motivo(e)));
    if (m.tipo === 'foto') {
      if (!faixa || faixa.readyState !== 'live' || faixa.muted) return app.falhou(parou);
      // O quadro vem direto da câmera: esta página fica escondida, e um vídeo nela pode parar no tempo.
      void Promise.race([new ImageCapture(faixa).grabFrame(), espera(3000)]).then((q) => { if (q instanceof ImageBitmap) app.foto(fotografar(q, q.width, q.height)); else app.falhou(parou); }).catch(() => app.falhou(parou));
    }
  });
  app.pronta();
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
        const dados = fotografar(video, video.videoWidth, video.videoHeight);
        caixa.classList.add('clique');
        texto.textContent = 'Pronto';
        await espera(260);
        app.foto(dados);
      } finally { fluxo.getTracks().forEach((t) => t.stop()); }
    })().catch((e: unknown) => app.falhou(motivo(e)));
  });
  app.pronta();
}
