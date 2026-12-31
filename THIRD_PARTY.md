# Licenças de terceiros

| Pacote | Licença | Uso |
|---|---|---|
| React, React DOM | MIT | Interface |
| three.js | MIT | Cena 3D |
| zustand | MIT | Estado da interface |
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

## Modelo da mão

O controle com a mão usa o [Hand Landmarker](https://ai.google.dev/edge/mediapipe/solutions/vision/hand_landmarker), do Google, licença Apache-2.0. São 8 MB, baixados só quando você clica, e ele roda neste PC.

Nenhum modelo de IA vem junto. Cada serviço que você ligar tem os próprios termos.
