# Voz

| Opção | Precisa instalar | O som sai do PC? |
|---|---|---|
| Embutida | Baixar uma vez, cerca de 620 MB, pelo próprio app | Não |
| Navegador (só fora do aplicativo) | Não | Pode sair, para o fabricante do navegador |
| No aparelho | O navegador baixa o pacote de português | Não |
| Servidor local | Sim | Não |
| Só texto | Não | Não |

Sem "Ficar ouvindo o nome", o microfone só abre pelo botão ou com Ctrl+Espaço. Para interromper uma fala, aperte Esc ou fale. Com caixas de som altas, use fone: o microfone pode ouvir o próprio assistente.

## Voz embutida

Em **Configurações > Voz**, clique em **Baixar as vozes**. O app baixa três modelos da página oficial do [sherpa-onnx](https://github.com/k2-fsa/sherpa-onnx), confere cada arquivo e passa a ouvir e falar sozinho, no processador, sem outro programa aberto. São 10 vozes leves. Com os modelos carregados, o app usa cerca de 1,6 GB de memória.

**Ouvir antes de baixar.** Toda voz tem um botão **Prévia**, que toca uma gravação pronta. Depois de baixada, **Testar** fala com o nome que você deu ao assistente.

### Vozes de estúdio

São seis vozes mais naturais, em um download separado de cerca de 3 GB. Por enquanto, só no Windows e com placa de vídeo com pelo menos 4 GB livres.

- Elas foram criadas por descrição, com o [VoxCPM2](https://huggingface.co/openbmb/VoxCPM2). Nenhuma copia uma pessoa real.
- Rodam em um programa escondido, o [audio.cpp](https://github.com/0xShug0/audio.cpp), que só atende este PC.
- Em uma RTX 3060, começam a falar em cerca de 0,3 s depois de carregadas. Carregar leva de 4 a 9 s.
- Largam a memória da placa depois de 10 minutos paradas.
- A Voz 7 assume sozinha quando falta memória na placa ou quando o OBS, o Premiere, o After Effects, o DaVinci Resolve ou o CapCut está aberto.
- O controle de velocidade não vale para elas.

**Se ele não atender pelo nome,** use **Ensinar meu nome**: você fala o nome cinco vezes e ele guarda como o seu jeito de falar é escrito.

**Interromper.** Quando você fala, ele pausa e decide:

| Você | Ele |
|---|---|
| Faz barulho, tosse ou diz "ahã", "tá", "hum" | Continua de onde parou |
| Diz "para", "chega", "não" | Para |
| Diz "espera" | Para e fica ouvindo |
| Faz um pedido ou fala uma frase | Para e atende |

Uma frase dita para outra pessoa pode interromper. Se isso atrapalhar, escolha **Só o nome ou "para"**. A voz do navegador não pode ser pausada, então nela vale sempre essa opção.

Medido em um PC com 6 núcleos, com vozes sintéticas no lugar do microfone:

| Teste | Resultado |
|---|---|
| Chamar pelo nome "Menoli" | 36 de 40 |
| Frases parecidas que não deviam chamar | 0 de 40 chamaram |
| Pedido no meio da fala | 9 de 9 |
| "Para", "chega", "Menoli, para" | 7 de 9 |
| "Ahã", "hum", "tá", "é" | 12 de 12 ignorados |
| Teclado, tosse e palma, simulados | 12 de 12 ignorados |
| Tempo até pausar | 159 ms (mediana), 225 ms (pior) |

O eco com caixas de som e o microfone de verdade ainda **não foram medidos**.

## Servidor local

O app conversa com um único endereço no padrão da OpenAI, que deve ter `/audio/transcriptions` para ouvir e `/audio/speech` para falar. Você pode usar o servidor só para uma das partes e deixar a outra no navegador.

### Ouvir com o whisper.cpp

Siga a [instalação do whisper.cpp](https://github.com/ggml-org/whisper.cpp), baixe um modelo multilíngue (sem `.en` no nome) e rode:

```powershell
whisper-server -m models/ggml-small.bin -l pt --port 8080 --inference-path /v1/audio/transcriptions
```

No Menoli, use o endereço `http://127.0.0.1:8080/v1`.

### Falar com o Kokoro-FastAPI

Com o Docker instalado:

```powershell
docker run -p 127.0.0.1:8880:8880 ghcr.io/remsky/kokoro-fastapi-cpu:latest
```

Use o endereço `http://127.0.0.1:8880/v1`, o modelo `kokoro` e uma voz em português, como `pf_dora`.

Esses comandos seguem a documentação dos dois projetos. Eles ainda não foram testados junto com o Menoli.
