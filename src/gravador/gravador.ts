/** Página sem nada à vista: junta a tela, o som do PC e o microfone em um MP4 e manda aos pedaços para o aplicativo, que escreve no arquivo. */
export interface OrdemDeGravar { som: boolean; microfone: boolean; qualMicrofone: string; lado: number; quadros: number; taxa: number }

const FORMATOS = (som: boolean) => (som ? ['video/mp4;codecs=avc1.640033,mp4a.40.2', 'video/mp4;codecs=avc1.640033,opus', 'video/mp4'] : ['video/mp4;codecs=avc1.640033', 'video/mp4']);
const LADO_DA_MINI = 480;
const ponte = window.menoliGravador!;

const semMicrofone = (e: unknown): string => {
  const nome = e instanceof DOMException ? e.name : '';
  if (nome === 'NotAllowedError') return 'O Windows não deixou usar o microfone. Libere em Configurações do Windows, Privacidade e segurança, Microfone, ou grave sem ele.';
  if (nome === 'NotFoundError') return 'Não achei nenhum microfone neste PC. Grave sem ele.';
  return 'Não consegui abrir o microfone. Grave sem ele, ou feche o programa que está usando.';
};

/** O número de cada aparelho muda de uma sessão para outra, então o escolhido é achado pelo nome. */
async function abrirMicrofone(nome: string): Promise<MediaStream> {
  const igual = nome ? (await navigator.mediaDevices.enumerateDevices()).find((d) => d.kind === 'audioinput' && d.label === nome) : undefined;
  return navigator.mediaDevices.getUserMedia({ audio: igual ? { deviceId: { exact: igual.deviceId } } : true });
}

/** Um quadro pequeno do começo, para a pessoa reconhecer o vídeo na conversa. */
async function miniatura(trilha: MediaStreamTrack): Promise<string> {
  const video = document.createElement('video');
  video.muted = true;
  video.srcObject = new MediaStream([trilha]);
  try {
    await video.play();
    const e = Math.min(1, LADO_DA_MINI / Math.max(video.videoWidth, video.videoHeight));
    const c = Object.assign(document.createElement('canvas'), { width: Math.round(video.videoWidth * e), height: Math.round(video.videoHeight * e) });
    c.getContext('2d')!.drawImage(video, 0, 0, c.width, c.height);
    return c.toDataURL('image/jpeg', 0.75).split(',')[1] ?? '';
  } catch { return ''; } finally { video.pause(); video.srcObject = null; }
}

/** Com os dois ligados, viram uma trilha só: quase nenhum programa toca duas ao mesmo tempo. */
function juntar(fluxos: MediaStream[]): { trilhas: MediaStreamTrack[]; fechar(): void } {
  if (fluxos.length < 2) return { trilhas: fluxos.flatMap((f) => f.getAudioTracks()), fechar: () => undefined };
  const c = new AudioContext({ sampleRate: 48_000 });
  const saida = c.createMediaStreamDestination();
  for (const f of fluxos) c.createMediaStreamSource(f).connect(saida);
  return { trilhas: saida.stream.getAudioTracks(), fechar: () => void c.close() };
}

async function gravar(o: OrdemDeGravar): Promise<void> {
  const abertos: MediaStream[] = [];
  const soltar = () => abertos.forEach((f) => f.getTracks().forEach((t) => t.stop()));
  try {
    const tela = await navigator.mediaDevices.getDisplayMedia({
      video: { frameRate: { ideal: o.quadros, max: o.quadros }, ...(o.lado ? { height: { max: o.lado }, width: { max: Math.round(o.lado * 32 / 9) } } : {}) },
      audio: o.som ? { echoCancellation: false, noiseSuppression: false, autoGainControl: false } : false,
    });
    abertos.push(tela);
    const imagem = tela.getVideoTracks()[0]!;
    if (o.som && !tela.getAudioTracks().length) throw new Error('O Windows não entregou o som do PC. Grave sem ele.');
    const mic = o.microfone ? await abrirMicrofone(o.qualMicrofone).catch((e: unknown) => { throw new Error(semMicrofone(e)); }) : null;
    if (mic) abertos.push(mic);
    const audio = juntar([...(o.som ? [new MediaStream(tela.getAudioTracks())] : []), ...(mic ? [mic] : [])]);
    const formato = FORMATOS(audio.trilhas.length > 0).find((f) => MediaRecorder.isTypeSupported(f));
    if (!formato) throw new Error('Este PC não sabe gravar vídeo em MP4.');
    // O MP4 só solta um pedaço a cada quadro completo. Sem pedir, com a placa de vídeo o Chromium segura a gravação inteira na memória até parar, e uma queda perderia tudo.
    const opcoes: MediaRecorderOptions & { videoKeyFrameIntervalDuration: number } = { mimeType: formato, videoBitsPerSecond: o.taxa, audioBitsPerSecond: 160_000, videoKeyFrameIntervalDuration: 2000 };
    const r = new MediaRecorder(new MediaStream([imagem, ...audio.trilhas]), opcoes);
    // Um pedaço só vai depois do outro, senão o arquivo sai embaralhado.
    let fila = Promise.resolve();
    let motivo = '';
    r.ondataavailable = (e) => { if (e.data.size) fila = fila.then(async () => ponte.pedaco(await e.data.arrayBuffer())); };
    const mini = miniatura(imagem);
    r.onstop = () => { soltar(); audio.fechar(); void fila.then(async () => ponte.fim(await mini, motivo)); };
    const parar = () => { if (r.state !== 'inactive') r.stop(); };
    r.onerror = () => { motivo ||= 'o Windows interrompeu o vídeo.'; parar(); };
    imagem.onended = () => { motivo ||= 'o monitor foi desligado ou mudou.'; parar(); };
    ponte.aoParar(parar);
    r.onstart = () => ponte.abriu();
    r.start(1000);
  } catch (e) {
    soltar();
    ponte.falhou(e instanceof Error && !(e instanceof DOMException) ? e.message : 'O Windows não deixou gravar a tela.');
  }
}

window.gravarATela = (o) => { void gravar(o); };
