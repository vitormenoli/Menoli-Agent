import '@fontsource-variable/space-grotesk';
import { HandLandmarker } from '@mediapipe/tasks-vision';
import programa from '@mediapipe/tasks-vision/vision_wasm_internal.js?url';
import binario from '@mediapipe/tasks-vision/vision_wasm_internal.wasm?url';
import { LeitorDeMaos, MAO, type ConfigMao, type MaoVista } from '../../nucleo/mao';
import { abrirCamera, motivo } from './webcam';

/** Sem mão na imagem, olha menos vezes e quase não gasta processador. */
const DESCANSO = 120;
const LIGACOES: ReadonlyArray<readonly [number, number]> = [[0, 1], [1, 2], [2, 3], [3, 4], [0, 5], [5, 6], [6, 7], [7, 8], [5, 9], [9, 10], [10, 11], [11, 12], [9, 13], [13, 14], [14, 15], [15, 16], [13, 17], [17, 18], [18, 19], [19, 20], [0, 17]];

export async function ligar(app: NonNullable<Window['menoliMao']>): Promise<void> {
  const caixa = document.getElementById('camera')!;
  const estado = document.getElementById('estado')!;
  const video = document.getElementById('imagem') as HTMLVideoElement;
  const tela = document.getElementById('mao') as HTMLCanvasElement;
  const pincel = tela.getContext('2d')!;
  let config: ConfigMao = MAO;
  let fluxo: MediaStream | null = null;
  let abrindo = 0;
  let aviso = '';
  let avisoAte = 0;
  let alvo = '';
  caixa.hidden = false;
  document.getElementById('desligar')!.addEventListener('click', () => app.desligar());

  const trocar = async (): Promise<void> => {
    const n = ++abrindo;
    fluxo?.getTracks().forEach((t) => t.stop());
    fluxo = null;
    const novo = await abrirCamera(config.camera, { width: 640, height: 480 });
    if (n !== abrindo) return novo.getTracks().forEach((t) => t.stop());
    fluxo = novo;
    novo.getVideoTracks()[0]!.addEventListener('ended', () => { if (fluxo === novo) app.falhou('A câmera foi desconectada.'); });
    video.srcObject = novo;
    await video.play();
  };

  const primeira = new Promise<void>((ok) => {
    app.aoMudar((x) => {
      if (x.tipo === 'alvo') { alvo = x.alvo; if (x.alvo === 'protegida') { aviso = 'Essa janela é protegida pelo Windows'; avisoAte = performance.now() + 2500; } else if (x.alvo === 'tela_cheia') { aviso = 'Em tela cheia, ela não sai do lugar'; avisoAte = performance.now() + 2500; } }
      if (x.tipo !== 'config') return;
      const antes = config;
      config = x.config;
      ok();
      if (fluxo && antes.camera !== config.camera) trocar().catch((e: unknown) => app.falhou(motivo(e)));
    });
  });
  app.pronta();
  await primeira;

  try { await trocar(); } catch (e) { return app.falhou(motivo(e)); }
  let olho: HandLandmarker;
  try {
    olho = await HandLandmarker.createFromOptions({ wasmLoaderPath: programa, wasmBinaryPath: binario }, {
      baseOptions: { modelAssetPath: '/mao/modelo', delegate: 'CPU' }, runningMode: 'VIDEO', numHands: 2,
    });
  } catch { return app.falhou('Não consegui abrir o modelo que enxerga a mão. Apague ele em Configurações e baixe de novo.'); }
  app.abriu();

  let leitor = new LeitorDeMaos();
  let proporcao = 4 / 3;
  let olhou = -DESCANSO;
  let viu = 0;
  const passo = (): void => {
    video.requestVideoFrameCallback(passo);
    const t = performance.now();
    if (!fluxo || !video.videoWidth || (t - viu > 1000 && t - olhou < DESCANSO)) return;
    const p = video.videoWidth / video.videoHeight;
    if (p !== proporcao) { proporcao = p; leitor = new LeitorDeMaos(p); }
    olhou = t;
    let vistas: MaoVista[];
    try { const r = olho.detectForVideo(video, t); vistas = r.landmarks.map((pontos, i) => ({ pontos, mundo: r.worldLandmarks[i]! })); } catch { return app.falhou('O leitor da mão parou de funcionar. Peça de novo.'); }
    if (vistas.length) viu = t;
    const q = leitor.quadro(t, vistas, config.alcance);
    app.quadro(q);
    if (q.gestos.some((g) => g.fazer === 'soltar')) alvo = '';
    desenhar(vistas, q.maos.some((m) => m?.fechada));
    const texto = t < avisoAte ? aviso : alvo === 'janela' ? 'Levando a janela. Abra a mão para soltar' : alvo === 'eu' ? 'Girando o meu núcleo' : q.maos.some(Boolean) ? 'Feche a mão para pegar' : 'Mostre a mão aberta para a câmera';
    if (estado.textContent !== texto) estado.textContent = texto;
  };
  video.requestVideoFrameCallback(passo);

  /** Só o desenho dos dedos aparece, para a pessoa saber o que ele está vendo. A imagem da câmera, não. */
  function desenhar(vistas: readonly MaoVista[], fechada: boolean): void {
    const { width: w, height: h } = tela;
    pincel.clearRect(0, 0, w, h);
    pincel.strokeStyle = pincel.fillStyle = fechada ? '#77dd77' : '#ffffff';
    pincel.lineWidth = 3;
    pincel.lineCap = 'round';
    for (const { pontos } of vistas) {
      pincel.beginPath();
      for (const [a, b] of LIGACOES) { pincel.moveTo((1 - pontos[a]!.x) * w, pontos[a]!.y * h); pincel.lineTo((1 - pontos[b]!.x) * w, pontos[b]!.y * h); }
      pincel.stroke();
    }
  }
}
