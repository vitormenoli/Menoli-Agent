# Voz

| Opção | Precisa instalar | O som sai do PC? |
|---|---|---|
| Navegador | Não | Pode sair, para o fabricante do navegador |
| No aparelho | O navegador baixa o pacote de português | Não |
| Servidor local | Sim | Não |
| Só texto | Não | Não |

Sem "Ficar ouvindo o nome", o microfone só abre pelo botão ou com Ctrl+Espaço. Para interromper uma fala, diga o nome do assistente, diga "para" ou aperte Esc. Com caixas de som altas, use fone: o microfone pode ouvir o próprio assistente.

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
