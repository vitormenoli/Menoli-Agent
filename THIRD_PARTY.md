# Licenças de terceiros

| Pacote | Licença | Uso |
|---|---|---|
| React, React DOM | MIT | Interface |
| three.js | MIT | Cena 3D |
| Mermaid | MIT | Desenhar os diagramas |
| zustand | MIT | Estado da interface |
| [@cantoo/pdf-lib](https://github.com/cantoo-scribe/pdf-lib) | MIT | Juntar, separar e arrumar PDFs. Vai dentro de `dist-servidor/pdf.js`, e a licença vai em `dist/licencas` |
| [PDF.js](https://github.com/mozilla/pdf.js) | Apache-2.0 | Desenhar as páginas de um PDF. As peças que ele busca quando o arquivo pede ficam em `dist/pdf`, cada uma com a licença ao lado: os símbolos da Foxit, as tabelas da Adobe e o JBIG2 do PDFium (BSD-3-Clause), o perfil de cor (CC0), o OpenJPEG (BSD-2-Clause) e o qcms (MIT) |
| ws | MIT | WebSocket do servidor |
| @anthropic-ai/sdk | Apache-2.0 | API do Claude |
| sherpa-onnx-node | Apache-2.0 | Motor da voz embutida |
| Electron | MIT | Janela do aplicativo |
| [MediaPipe Tasks Vision](https://github.com/google-ai-edge/mediapipe) | Apache-2.0 | Achar a mão na imagem da câmera. A licença e os avisos vão no instalador, em `dist/licencas` |
| Space Grotesk, JetBrains Mono (Fontsource) | OFL-1.1 | Fontes |

O texto completo de cada licença fica em `node_modules/<pacote>` depois do `npm install`. O núcleo, o personagem e o ícone foram feitos para este projeto.

## Modelos de voz

Não vêm no repositório. O app baixa quando você pede.

| Modelo | Autor | Licença | Uso |
|---|---|---|---|
| [Parakeet TDT 0.6B v3](https://huggingface.co/nvidia/parakeet-tdt-0.6b-v3), convertido e reduzido pelo sherpa-onnx | NVIDIA | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) | Entender a fala |
| [Supertonic 3](https://huggingface.co/Supertone/supertonic-3), convertido e reduzido pelo sherpa-onnx | Supertone | Código MIT, modelo [OpenRAIL-M](https://huggingface.co/Supertone/supertonic-3/blob/main/LICENSE), com restrições de uso, resumidas abaixo | Falar |
| [Silero VAD](https://github.com/snakers4/silero-vad) | Silero Team | MIT | Separar voz de barulho |
| [Qwen3-TTS 1.7B VoiceDesign](https://huggingface.co/Qwen/Qwen3-TTS-12Hz-1.7B-VoiceDesign) e [Base](https://huggingface.co/Qwen/Qwen3-TTS-12Hz-1.7B-Base) | Qwen, Alibaba | [Apache-2.0](https://github.com/QwenLM/Qwen3-TTS/blob/main/LICENSE) | Vozes de estúdio, opcional |
| [VoxCPM2](https://huggingface.co/openbmb/VoxCPM2) | OpenBMB | Apache-2.0 | Vozes de estúdio, opcional |
| [Chatterbox](https://huggingface.co/ResembleAI/chatterbox) | Resemble AI | [MIT](https://github.com/resemble-ai/chatterbox/blob/master/LICENSE) | Vozes de estúdio, opcional |
| [Pocket TTS](https://huggingface.co/kyutai/pocket-tts) | Kyutai | Código MIT, modelo [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) | Vozes sem placa de vídeo, opcional |

Os modelos de estúdio foram convertidos pelo projeto [audio.cpp](https://huggingface.co/audio-cpp/audio.cpp-gguf). Todos permitem uso comercial.

**Vozes prontas do Pocket TTS.** Anna e Vera vêm do conjunto [VCTK](https://huggingface.co/kyutai/tts-voices#vctk), CC BY 4.0. Marius vem das doações de voz da Kyutai, CC0. Rafael vem do repositório do próprio modelo, que é CC BY 4.0.

**Restrições do Supertonic 3.** Quem usa ou repassa o modelo precisa cumprir o Anexo A da licença. Em resumo, ele proíbe usar o modelo para violar a lei, explorar menores, enganar ou prejudicar pessoas, expor dados pessoais, difamar ou assediar, se passar por alguém sem consentimento, discriminar, dar conselho médico, decidir sozinho sobre direitos de alguém ou apoiar decisões de justiça, polícia e imigração. Também pede avisar que um conteúdo foi gerado por máquina. Vale o [texto completo](https://huggingface.co/Supertone/supertonic-3/blob/main/LICENSE).

O programa das vozes de estúdio, [audio.cpp](https://github.com/0xShug0/audio.cpp), usa a licença Apache-2.0 e também é baixado só quando você pede. Os áudios em `vozes/` e `public/previas/` foram gerados com esses modelos para este projeto.

## Estúdio

O programa que cria imagens e vídeos, [stable-diffusion.cpp](https://github.com/leejet/stable-diffusion.cpp), usa a licença MIT. Ele e os modelos são baixados só quando você pede, e ele vem do pacote publicado pelo próprio projeto. Música e efeito sonoro usam o [audio.cpp](https://github.com/0xShug0/audio.cpp), licença Apache-2.0, do mesmo jeito.

| Modelo | Autor | Licença | Dá para usar o resultado em trabalho? |
|---|---|---|---|
| Stable Diffusion 1.5 | CompVis, Stability AI, Runway | [CreativeML OpenRAIL-M](https://huggingface.co/spaces/CompVis/stable-diffusion-license), com restrições de uso | Sim |
| [Stable Diffusion XL](https://huggingface.co/stabilityai/stable-diffusion-xl-base-1.0), com o [VAE corrigido](https://huggingface.co/madebyollin/sdxl-vae-fp16-fix) | Stability AI; Ollin Boer Bohan | [CreativeML OpenRAIL++-M](https://huggingface.co/stabilityai/stable-diffusion-xl-base-1.0/blob/main/LICENSE.md), com restrições de uso; MIT | Sim |
| [FLUX.2 klein 4B](https://huggingface.co/black-forest-labs/FLUX.2-klein-4B) | Black Forest Labs | Apache-2.0 | Sim |
| [Z-Image Turbo](https://huggingface.co/Tongyi-MAI/Z-Image-Turbo) | Tongyi-MAI, Alibaba | Apache-2.0 | Sim |
| [FLUX.3 Image klein](https://huggingface.co/black-forest-labs/flux-3-image-klein) | Black Forest Labs | [FLUX Kommunity License](https://huggingface.co/black-forest-labs/flux-3-image-klein/blob/main/LICENSE.md) | Só quem ganha menos de US$ 5 milhões por ano |
| [Qwen-Image 2.1](https://huggingface.co/Qwen/Qwen-Image-2.1) | Qwen, Alibaba | [Qwen Research License](https://huggingface.co/Qwen/Qwen-Image-2.1/blob/main/LICENSE) | Não |
| [Wan 2.1](https://huggingface.co/Wan-AI/Wan2.1-T2V-1.3B) e [Wan 2.2](https://huggingface.co/Wan-AI/Wan2.2-T2V-A14B) | Wan, Alibaba | Apache-2.0 | Sim |
| [FastWan 2.2 5B](https://huggingface.co/FastVideo/FastWan2.2-TI2V-5B-FullAttn-Diffusers) | FastVideo, a partir do Wan 2.2 | Apache-2.0 | Sim |
| [Wan2.2-Lightning](https://huggingface.co/lightx2v/Wan2.2-Lightning), que deixa o Wan 2.2 14B mais rápido | LightX2V | Apache-2.0 | Sim |
| [LTX-2.3](https://huggingface.co/Lightricks/LTX-2.3) | Lightricks | [LTX-2 Community License](https://huggingface.co/unsloth/LTX-2.3-GGUF/blob/main/LICENSE) | Só quem ganha menos de US$ 10 milhões por ano, e quem publica precisa dizer que foi feito com IA |
| [Stable Audio 3](https://huggingface.co/stabilityai/stable-audio-3-small-sfx) Small, Medium e Small SFX. Powered by Stability AI | Stability AI | [Stability AI Community License](https://huggingface.co/stabilityai/stable-audio-3-small-sfx/blob/main/LICENSE.md) | Só quem ganha menos de US$ 1 milhão por ano, com cadastro na Stability AI |
| [ACE-Step 1.5](https://huggingface.co/ACE-Step/Ace-Step1.5) | ACE Studio, StepFun | MIT | Sim |
| [ACE Music V1 Flash](https://huggingface.co/ACE-Music/ACE-Music-V1-Flash), da [ACE Music](https://acemusic.ai) | TimeDomain | [ACE Music v1 Flash Community License](https://huggingface.co/ACE-Music/ACE-Music-V1-Flash/blob/main/LICENSE) | Só quem ganha menos de US$ 500 mil por ano, e não em um serviço de criar músicas |
| [MOSS-SoundEffect v2](https://huggingface.co/OpenMOSS-Team/MOSS-SoundEffect-v2.0) | OpenMOSS | Apache-2.0 | Sim |
| [Real-ESRGAN](https://github.com/xinntao/Real-ESRGAN) | Xintao Wang | BSD-3-Clause | Sim |

Alguns deles leem a descrição com outro modelo: o [Qwen3](https://huggingface.co/Qwen), da Alibaba, e o [UMT5](https://huggingface.co/google/umt5-xxl), do Google, com licença Apache-2.0, e o [Gemma 3](https://huggingface.co/google/gemma-3-12b-it), do Google, com os [termos do Gemma](https://ai.google.dev/gemma/terms). O Stable Audio 3 também usa um Gemma.

Quem passa o vídeo para MP4 é a [Mediabunny](https://github.com/Vanilagy/mediabunny), licença MPL-2.0, que vem junto sem mudanças. As licenças OpenRAIL proíbem, entre outras coisas, explorar menores, enganar ou prejudicar pessoas, assediar e se passar por alguém. A da ACE Music proíbe imitar a voz de um cantor sem consentimento. Leia a licença do modelo antes de usar em trabalho.

## Conversão de vídeo e áudio

Quem lê e monta os arquivos é a Mediabunny. O MP3 é feito pelo [@mediabunny/mp3-encoder](https://github.com/Vanilagy/mediabunny/tree/main/packages/mp3-encoder), licença MPL-2.0, que traz o [LAME](https://lame.sourceforge.io/) 3.100, licença LGPL, compilado para WebAssembly. O GIF é feito pelo [gifenc](https://github.com/mattdesl/gifenc), de Matt DesLauriers, licença MIT. Os três vêm junto sem mudanças, só no aplicativo de PC e no servidor, com o texto das licenças na pasta `dist/licencas`.

## Modelo da mão

O controle com a mão usa o [Hand Landmarker](https://ai.google.dev/edge/mediapipe/solutions/vision/hand_landmarker), do Google, licença Apache-2.0. São 8 MB, baixados só quando você clica, e ele roda neste PC.

Nenhum modelo de IA vem junto. Cada serviço que você ligar tem os próprios termos.
