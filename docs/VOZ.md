# Voz

| Opção | Precisa instalar | O som sai do PC? |
|---|---|---|
| Embutida | Baixar uma vez, cerca de 620 MB, pelo próprio app | Não |
| Navegador (só fora do aplicativo) | Não | Pode sair, para o fabricante do navegador |
| No aparelho | O navegador baixa o pacote de português | Não |
| Servidor local | Sim | Não |
| Só texto | Não | Não |
| Voz do Google (opcional, só para falar) | Não, mas precisa da sua chave do Gemini | O texto do que ele fala vai para o Google |
| Conversa ao vivo (opcional, junto com a embutida) | Não, mas precisa da sua chave do Gemini | Sim, para o Google, só durante a conversa |

Sem "Ficar ouvindo o nome", o microfone só abre pelo botão ou com Ctrl+Espaço. Para interromper uma fala, aperte Esc ou fale. Com caixas de som altas, use fone: o microfone pode ouvir o próprio assistente.

## Voz embutida

Em **Configurações > Voz**, clique em **Baixar as vozes**. O app baixa três modelos da página oficial do [sherpa-onnx](https://github.com/k2-fsa/sherpa-onnx), confere cada arquivo e passa a ouvir e falar sozinho, no processador, sem outro programa aberto. São 10 vozes leves. Com os modelos carregados, o app usa cerca de 1,6 GB de memória.

**Ouvir antes de baixar.** Toda voz tem um botão **Prévia**, que toca uma gravação pronta. Depois de baixada, **Testar** fala com o nome que você deu ao assistente.

### Vozes de estúdio

São vozes mais naturais. Cada modelo é um download separado e opcional, feito dentro do app. Por enquanto, só no Windows.

| Modelo | Download | Placa de vídeo | Para que serve |
|---|---|---|---|
| Qwen3-TTS (recomendado) | 2,7 GB | Sim | Voz masculina grave, com o mesmo timbre em toda frase; começa em cerca de 0,2 s |
| VoxCPM2 | 3,0 GB | Sim | Boa pronúncia; começa em cerca de 0,3 s |
| Qwen3-TTS por descrição | 2,8 GB | Sim | Começa em cerca de 0,1 s, mas o timbre muda entre as frases |
| Chatterbox | 2,1 GB | Sim | Demora 4 a 5 s para começar |
| Pocket TTS | 155 MB | Não | Leve, mas erra o nome Menoli |

O primeiro modelo baixado traz junto o programa que roda todos, de 59 MB. Os tempos são de uma RTX 3060, com o modelo já carregado. Carregar leva de 4 a 6 s se o arquivo já foi lido há pouco. Lido do zero em um HD de 105 MB/s, o VoxCPM2 levou 41 s; em SSD, a leitura é bem mais rápida.

Tom medido em 10 frases diferentes, com a mesma voz:

| Voz | Média | Menor | Maior |
|---|---|---|---|
| Qwen3-TTS, Homem calmo suave | 112 Hz | 93 Hz | 122 Hz |
| Qwen3-TTS por descrição, Homem calmo firme | 106 Hz | 82 Hz | 141 Hz |
| VoxCPM2, Homem calmo profundo | 104 Hz | 82 Hz | 132 Hz |

- **Deixar a voz sempre pronta**, em Configurações > Voz, vem ligado: a voz escolhida carrega quando o app abre e fica na placa, cerca de 3 GB. Desligado, ela sai depois de 10 minutos parada.
- Com a voz carregada, medido pela tela do app: a resposta chega em 0,3 a 0,4 s. Se ela ainda estiver carregando e passar de 3 s, a Voz 7 responde no lugar.
- Ao trocar de voz, toca na hora a prévia gravada da nova. Se for de outro modelo e couberem os dois na placa, a voz antiga continua respondendo até a nova ficar pronta. Medido: 2,6 s no mesmo modelo e 8,8 s para outro.
- Com uma voz de estúdio ainda parada, o Menoli confere o começo da fala: se ouviu o nome, já vai carregando a voz enquanto a pessoa termina o pedido, e a tela mostra "Carregando a voz". Medido no mesmo PC com um pedido de 5 segundos: o primeiro som saiu 1,6 s depois do fim do pedido. Um pedido curto ainda espera o carregamento, de uns 6 s.
- As vozes foram criadas por descrição, seguem uma amostra feita assim ou vêm prontas no modelo. As do Pocket são de [vozes liberadas pelos autores](https://huggingface.co/kyutai/tts-voices). Os nomes seguem o tom medido de cada amostra: abaixo de 160 Hz é homem, acima de 180 Hz é mulher. Há três homens calmos: **profundo**, o mais grave, **firme** e **suave**. Dizer só "homem calmo" mantém a voz em uso, se for uma delas; senão, prefere uma já baixada.
- Rodam em um programa escondido, o [audio.cpp](https://github.com/0xShug0/audio.cpp), que só atende este PC.
- A Voz 7 assume sozinha quando falta memória na placa ou quando o OBS, o Premiere, o After Effects, o DaVinci Resolve, o CapCut, o Blender ou o ffmpeg está aberto. Com a voz já carregada, o app confere isso a cada 10 s, devolve a placa e carrega de novo quando o programa fecha. Jogo em tela cheia e menos de 1,5 GB livre na placa também fazem a voz sair. A detecção de jogo **não foi testada** com um jogo aberto.
- Se a internet cair, o download continua de onde parou. O arquivo inteiro é conferido no fim.
- Tudo fica na pasta `menoli-estudio`, dentro da pasta das vozes. **Remover** apaga só o que o app baixou.

### Tom e velocidade

"Fala mais fino" e "fala mais grosso" mudam só o tom da voz atual, de -4 a +4 semitons. Trocar de voz precisa de um pedido claro: "outra voz", "voz de mulher" ou o nome dela. No limite, ele sugere até duas vozes parecidas e não troca sozinho. O ajuste acontece na página, enquanto o som chega, e vale para todas as vozes. Nas de estúdio, a velocidade também é feita assim.

Tom médio medido na mesma frase. A duração não mudou em nenhum caso:

| Voz | Normal | -4 | -2 | +2 | +4 |
|---|---|---|---|---|---|
| VoxCPM2, Homem calmo profundo | 106 Hz | 85 Hz | 94 Hz | 120 Hz | 133 Hz |
| Qwen3-TTS, Homem calmo suave | 123 Hz | 97 Hz | 110 Hz | 140 Hz | 154 Hz |
| Qwen3-TTS, Mulher descontraída | 238 Hz | 191 Hz | 214 Hz | 267 Hz | 300 Hz |

### Microfone no mudo

Se o microfone aberto não manda som nenhum por 15 segundos, a tela principal mostra "Seu microfone está no mudo" no lugar de "Em espera". O aviso some sozinho quando o som volta.

**Se ele não atender pelo nome,** use **Ensinar meu nome**: você fala o nome cinco vezes e ele guarda como o seu jeito de falar é escrito.

**Interromper.** Quando você fala, ele pausa e decide:

| Você | Ele |
|---|---|
| Faz barulho, tosse ou diz "ahã", "tá", "hum" | Continua de onde parou |
| Diz "para", "pode parar", "tá bom, chega", "não" | Para |
| Diz "espera", "peraí, deixa eu falar" | Para e fica ouvindo |
| Diz "não para" ou "continua" | Continua |
| Faz um pedido ou fala uma frase | Para e atende |

Depois de cada resposta, ele ainda escuta por 8 s sem precisar do nome. Nesse tempo, tosse, "hum" e frases que o reconhecedor inventa no silêncio são ignoradas; "sim", "não" e "ok" valem.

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

## Voz do Google

É opcional e vem **desligada**. Usa os modelos de voz do Gemini, com a mesma chave do Google Gemini da aba Cérebro. São 30 vozes. O Google não diz quais são de homem ou de mulher, então ouça antes de escolher.

**Para ligar:** em **Configurações > Voz**, no bloco **Google**, cole a chave e clique em **Usar a voz do Google**. Também dá para pedir:

- "usa a voz do Google"
- "coloca a voz Puck"
- "troca o modelo de voz para flash tts"
- "volta para a voz do PC"

**O que sai do PC:** o texto de tudo que ele fala e de cada prévia. No uso grátis, o Google pode usar o que recebe para melhorar os produtos dele. A lista de modelos do bloco só mostra modelos de voz, e a da aba Cérebro só mostra os que conversam por texto.

**Se falhar ou acabar a cota,** a voz do PC assume, ele avisa uma vez e só tenta o Google de novo depois de 5 minutos. Sem as vozes embutidas baixadas, quem assume é a voz do sistema. Para gastar menos da cota, ele junta em um pedido só as frases que ainda estão na fila.

**Não testado:** com uma chave de verdade e o Google de verdade. Até agora só rodou com um servidor de mentira.

## Conversa ao vivo com o Google

É opcional e vem **desligada**. Você e o assistente falam como em uma ligação, com o modelo `gemini-live-1`, e dá para interromper no meio. Sem ela, a escuta embutida continua sendo a padrão.

**Para ligar:** guarde a chave no bloco **Google** da aba Voz, deixe "Como eu te ouço" em Embutido e clique em **Ligar conversa ao vivo**, no mesmo bloco. Ligar é só por clique. Para desligar, vale também dizer "desliga a conversa ao vivo".

**O que sai do PC, só durante a conversa:** tudo que o microfone pegar, inclusive outras pessoas por perto ("Só a minha voz" não filtra lá), o que você pediu para ele lembrar e o resultado das ações. No uso grátis, o Google pode usar o que recebe para melhorar os produtos dele.

**Quando abre e fecha.** Abre só depois do nome, do atalho ou do botão. Fecha sozinha depois de 12 segundos de silêncio, em 10 minutos, no limite do dia (30 minutos, que você pode mudar), ao mutar o microfone, no botão Encerrar, quando o PC dorme e ao fechar o app. Enquanto está aberta, uma faixa na tela avisa que a sua voz está indo para o Google e mostra o tempo do dia.

**O que não muda.** A primeira frase é entendida neste PC: se for um comando simples, como "volume 40%", nada vai para o Google. As ações pedem a mesma confirmação na tela, e dizer "sim" em voz alta não vale. Sem internet, sem chave ou com erro, o pedido segue pela voz deste PC, ele avisa uma vez e só tenta de novo depois de 5 minutos.

**Não testado:** com uma chave de verdade, o Google de verdade, caixas de som altas e microfone real. Até agora só rodou com um servidor de mentira.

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
