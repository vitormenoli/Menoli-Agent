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
| Space Grotesk, JetBrains Mono (Fontsource) | OFL-1.1 | Fontes |

O texto completo de cada licença fica em `node_modules/<pacote>` depois do `npm install`. O núcleo, o personagem e o ícone foram feitos para este projeto.

## Modelos de voz

Não vêm no repositório. O app baixa quando você pede.

| Modelo | Autor | Licença | Uso |
|---|---|---|---|
| [Parakeet TDT 0.6B v3](https://huggingface.co/nvidia/parakeet-tdt-0.6b-v3), convertido e reduzido pelo sherpa-onnx | NVIDIA | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) | Entender a fala |
| [Supertonic 3](https://huggingface.co/Supertone/supertonic-3), convertido e reduzido pelo sherpa-onnx | Supertone | Código MIT, modelo OpenRAIL, com restrições de uso | Falar |
| [Silero VAD](https://github.com/snakers4/silero-vad) | Silero Team | MIT | Separar voz de barulho |

Nenhuma IA, voz ou modelo vem junto. Cada serviço que você ligar tem os próprios termos.
