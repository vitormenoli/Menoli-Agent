# Arquitetura

O núcleo não conhece Node, navegador nem marca de IA. Ele recebe tudo de fora, e por isso o mesmo código roda no app instalado e na demonstração.

```mermaid
flowchart LR
  subgraph Navegador
    UI[Tela e cena 3D] --- Voz[Ouvir, falar, interromper]
  end
  subgraph PC["Servidor local, 127.0.0.1"]
    Porta[Token, Host e Origin] --> A[Assistente]
    A --> I[Comandos por regra]
    A --> P[Provedores]
    A --> R[Registro de ferramentas]
    R --> S[Permissão e confirmação]
    S --> F[Dia, memória, PC, arquivos, terminal, agentes, plugins]
    A --> D[(Dados em JSON)]
    P --> C[Cofre de chaves]
  end
  UI <-->|WebSocket| Porta
  Voz -.->|opcional| Porta
  P --> IA[Nuvem, roteador, local ou CLI]
```

## Pastas

| Pasta | Papel |
|---|---|
| `nucleo/` | Conversa, comandos, datas, ferramentas, permissões, provedores compatíveis e protocolo |
| `app/` | Janela do aplicativo e bandeja (Electron) |
| `celular/` | Os aplicativos de Android (Java) e de iPhone (Swift): uma janela com a mesma tela, e a ponte para voz, avisos, contatos e a tela do celular. Quem os testa é o GitHub Actions, em `testar.mjs` |
| `servidor/` | HTTP, WebSocket, cofre, arquivos, processos, agentes, voz local e plugins |
| `src/` | Tela, voz no navegador, cena 3D e demonstração. Em `src/celular/`, o que faz o `nucleo/` rodar dentro do celular, sem servidor |
| `plugins/` | Dois exemplos |
| `tests/` | Testes |

## Caminho de um pedido

1. O texto passa primeiro pelas regras. "Me lembra de X às 9" não precisa de IA e responde na hora.
2. Se as regras não entenderem o pedido **inteiro**, ele vai para o provedor escolhido, com as ferramentas permitidas que combinam com o pedido. As outras vão só pelo nome, e a IA abre com `pegar_ferramentas` (`nucleo/escolha.ts`). Durante a conversa a lista só muda quando falta o que o pedido precisa, e cresce no fim: a maioria das IAs reaproveita o que já leu até ali, mas alguns modelos locais (como o `qwen3.5`) releem tudo a cada mudança. Comprida demais, ela recomeça. Pelo mesmo motivo, o que muda a cada pedido (hora, memória e ações já feitas) não fica nas instruções: vai em uma `<nota_do_app>` antes da fala (`nucleo/momento.ts`). A nota só traz o que as anteriores ainda não disseram, e o que a pessoa manda esquecer sai também das antigas. Escolher não dá permissão nenhuma: toda chamada passa pelo passo 3.
   Se a pessoa pediu uma ação, ou a IA diz que fez uma ("pronto, mudei"), e nenhuma ferramenta rodou, `nucleo/disseQueFez.ts` manda um aviso só para ela, uma vez, e o app fala o que faltar. As permissões são as mesmas nessa segunda tentativa.
3. Cada chamada de ferramenta tem os argumentos validados e passa pela permissão. A confirmação vale para uma ação e vence em dois minutos. No modo autônomo, as ferramentas com a marca `autonoma` rodam sem ela. Com "Permitir tudo", só `exigeSempre` pergunta. Com "Acesso total", só `freio`.
   Em um pedido de plano (`nucleo/plano.ts`), só as ferramentas com `soLeitura` são oferecidas, e a trava recusa o resto antes de olhar qualquer permissão.
4. O resultado volta para a IA, até ela terminar, e a resposta chega aos poucos na tela e na voz. O limite é de 20 passos, 60 no modo autônomo e 150 com o Acesso total, e a mesma ação repetida seis vezes para antes. `nucleo/contexto.ts` faz a conversa caber em cada IA: resume o começo, encurta o que as ferramentas leram antes e, se o provedor disser que não coube, encolhe e tenta de novo.
5. Uma mensagem do celular entra por este mesmo caminho, em uma conversa separada, com uma lista menor de ferramentas (`podeNoCelular`, em `nucleo/celular.ts`) e sem o modo autônomo. Ferramenta nova só vale lá se entrar nessa lista. O aplicativo do celular (`servidor/elo.ts`) segue a mesma ideia, com outra lista (`podePeloElo`, em `nucleo/elo.ts`), uma conversa por celular e o que conversa pela rede cifrado de ponta a ponta.
6. Uma rotina é uma lista de frases. Cada passo entra por este mesmo caminho, com as mesmas permissões, e nenhuma rotina mexe em outra.
7. A ação entra no registro. Quando existe como voltar atrás, aparece o botão de desfazer, que vale enquanto o app estiver aberto. Cada ação guarda de qual pedido ela veio, e `Assistente.desfazerPedido` volta todas, da última para a primeira. Se uma falha, ele para ali.

Se o provedor falhar antes de dizer qualquer coisa, o reserva assume. Depois que a resposta começou, não há troca, para não repetir ações.

## Provedores

Todos seguem a interface `Provedor`: `listarModelos` e `passo`, com texto em tempo real e ferramentas. Há quatro formas de ligação:

- **Compatível com a OpenAI**: a maioria das opções.
- **Anthropic**: pelo SDK oficial.
- **Ollama**: pela API dele, a única que aceita o tamanho do contexto (`servidor/provedores/ollama.ts`). Se quem responde no endereço for outro servidor, o app usa o padrão da OpenAI.
- **Claude Code e OpenCode**: pelo programa instalado, sem as ferramentas próprias deles. O pedido de ferramenta vem em texto e é conferido como qualquer outro.

## Conectores (MCP)

`nucleo/conectores/` fala o protocolo e não sabe de Node: `cliente.ts` (as mensagens), `http.ts` (endereços), `esquema.ts` (limpa o que o conector diz das ações), `ligacao.ts` (lê o que a pessoa colou) e `ferramenta.ts` (transforma cada ação em uma ferramenta, com as mesmas travas). `servidor/conectores.ts` abre os programas, guarda as chaves no cofre e liga tudo ao registro de ferramentas.

O cliente tenta primeiro a versão de 28/07/2026, que não guarda conversa entre um pedido e outro, e cai para as anteriores, com `initialize`. Qual delas funcionou fica guardado. A lista de ações também fica: o app abre com ela, e o programa só abre quando uma ação é usada. Depois de 30 minutos parado, ele fecha.

`conta.ts` é o login pelo navegador (OAuth 2.1 com PKCE). O conector responde 401, ele diz quem cuida do login, e esse serviço diz onde entrar. Cada endereço é conferido: só https, nunca a rede de casa, a não ser que o próprio conector seja daqui. O serviço conhece o Menoli pelo documento público `public/conector.json`, que lista as portas 4720 a 4730, ou por um cadastro feito na hora. A volta chega em `/conector/volta`, sem o token do aplicativo: quem prova que ela é nossa é o `state`, que vale uma vez e por 15 minutos. O acesso fica no cofre, em `conta-do-conector:<id>`, e uma renovação de cada vez, porque muitos serviços trocam o código a cada uso.

O nome que a IA vê é `mcp_<conector>_<ação>`. Os argumentos chegam como a IA mandou, conferidos por `conferirDeFora`, e aparecem inteiros no cartão.

## Dados

Ficam em `.menoli`, na sua pasta de usuário, ou em `MENOLI_DADOS`. A gravação usa arquivo temporário e troca de nome, para não deixar o arquivo pela metade.

As conversas são um arquivo por conversa em `conversas/`. As regras ficam em `nucleo/conversas.ts`, que não sabe onde elas moram: o PC usa `servidor/conversas.ts`, e o celular, `src/celular/conversas.ts`. A janela e cada terminal têm uma conversa aberta no mesmo histórico: `Conversas.irma()` abre outra que divide a lista e a vez de gravar.

A prévia (`servidor/previa.ts`) serve a página do disco em `/previa/<id sorteado>/`, dentro de um `iframe` com `sandbox` e sem `allow-same-origin`. A política de conteúdo da resposta repete o `sandbox`, para valer também fora do quadro. Um script posto no começo da página conta os erros e os sites que ela pede por `postMessage`; a tela só aceita mensagem daquele quadro e mostra tudo como texto.

Os documentos ficam em `nucleo/documentos/`, escritos do zero e sem saber de Node, para a mesma leitura valer no PC, no celular e no anexo: `zip.ts`, `inflar.ts` e `xml.ts` são a base; `word.ts`, `excel.ts` (com `contas.ts`, que calcula o valor de cada fórmula) e `slides.ts` criam; `ler.ts` e `pdf.ts` leem; `mudar.ts` troca só o pedaço pedido dentro do XML, sem remontar o arquivo. Tudo que vem de fora tem teto de tamanho e de tempo. O PDF é uma página (`pagina.ts`) impressa por uma janela escondida do Electron (`app/impressora.ts`), sem scripts, sem imagens e sem internet. Sem o aplicativo, como no `npm run dev`, ele avisa que PDF só sai por lá.

A lista de etapas (`nucleo/etapas.ts`) é uma ferramenta que só escreve na tela. Ela não entra no registro nem conta como ação, e o `Assistente` cobra uma vez se a IA parar com a lista aberta.

Um projeto (`nucleo/projetos.ts`) é nome, instruções e uma pasta, guardado com os outros dados. O `Assistente` põe as instruções no começo de cada pedido e usa a pasta como a de trabalho. No terminal, o projeto sai da pasta em que a pessoa está. `servidor/projetos.ts` lê o `AGENTS.md` da pasta, uma vez por conversa.

| Variável | Uso |
|---|---|
| `MENOLI_DADOS` | Pasta dos dados |
| `MENOLI_PORTA` | Porta (padrão 4720) |
| `MENOLI_NAO_ABRIR` | Não abrir o navegador |
| `MENOLI_CHAVE_<PROVEDOR>` | Chave sem gravar no disco |

## O que foi testado

Em 30/12/2026, no Windows 11 com Node 26. Os testes automáticos usam provedores simulados.

| Parte | Situação |
|---|---|
| Claude Code como cérebro, com o Haiku | Testado de verdade, com ferramentas |
| Ajustes por texto na tela do aplicativo: volume, cor, tamanho, microfone, voz, prévia e desfazer | Testado de verdade no Windows |
| Ajustes e sugestão do criador com uma IA de verdade escolhendo a ferramenta | **Não testado**: só com IA simulada |
| Claude Code como agente, em "só analisar" | Testado de verdade |
| Tarefas, agenda, lembrete disparando, estado do PC, abrir programa, plugin de clima | Testado de verdade |
| Conectores (MCP) | Playwright, arquivos, Context7 e o servidor de exemplo do MCP: abertos de verdade no Linux, com ações rodando. No Windows, no Mac e com a IA escolhendo as ações: testes automáticos com um conector de mentira |
| Trava do OpenCode contra escrever e usar o terminal | Testado com um modelo simulado |
| Chamar pelo nome e responder com um servidor de voz local | Testado com reconhecimento e fala reais, mas com voz sintética no lugar do microfone |
| Arquivos: criar, organizar, desfazer e mandar para a Lixeira | Testado de verdade no Windows, com o Claude Code e o Haiku. Mover entre discos foi testado com uma lixeira simulada. Vários arquivos e uma pasta de uma vez na Lixeira, e um arquivo preso em outro programa, testados de verdade no Windows |
| Jeitos de falar | Ajuste, voz e instruções testados. Com um modelo local de 9B de verdade, o jeito professor mudou a resposta e voltar ao normal a encurtou. Os outros jeitos e IA da nuvem: **não testado** |
| Ler em voz alta | Testado com arquivos de teste e voz simulada. Com voz de verdade tocando e o microfone aberto: **não testado** |
| Faxina: analisar e limpar | Testada em pastas de teste no Windows, com uma lixeira simulada. O tamanho da Lixeira e o comando que abre a janela dela: **não testado** |
| Modo gravação: silêncio, fila de avisos e marcas | Testado com voz e reconhecedor simulados. Durante uma gravação de verdade: **não testado** |
| Cortar silêncios | Testado com o ffmpeg 6 no Linux: um vídeo de 10 minutos com 120 cortes ficou com som e imagem juntos até o fim. Gravação de verdade, Windows, e o XML aberto no Premiere e no DaVinci Resolve: **não testado** |
| Modo jogo | Regras, avisos e tela testados com um jogo simulado. Com um jogo de verdade em tela cheia: **não testado** |
| Teleprompter | Rolagem, teclado e espelho vistos em um navegador sem janela. Acompanhar a voz: testado com falas escritas. No aplicativo do Windows, em uma janela de teste: tela cheia, espaço para rolar e pausar, e Esc para voltar ao tamanho de antes. Microfone de verdade: **não testado** |
| Ditado em outro programa | Comandos, travas e caminho da fala testados com escuta e campo simulados. No Windows, uma janela de teste recebe texto de verdade a cada versão: acentos, linhas, "apaga isso" e a recusa em senha, campo só de leitura e programa de administrador. Word, navegador, programas de conversa e microfone: **não testado** |
| Histórico do copiar | Regras, limites e tela testados com textos de mentira. Leitura da área de transferência do Windows e avisos dos programas de senha: **não testado** |
| Modo mini | Regras, posição e ligação com a janela testadas com o Electron simulado. No Linux, com o aplicativo de verdade em uma tela virtual: fica pequeno, some, aparece, volta com clique duplo, e o cartão abre a janela grande sem tomar o teclado. No Windows, com o aplicativo de verdade: fundo transparente, por cima de outra janela com foco, fora do Alt+Tab pelo estilo da janela, arrastar com o mouse, guardar o canto entre aberturas e voltar à janela grande se outro programa fechar a janelinha. Monitores com escalas diferentes, fotos da tela e Mac: **não testado** |
| Lixeira no macOS e no Linux | **Não testado** |
| Avisar quando terminar | Testado com arquivos de teste. **Não testado** com um editor de vídeo nem com um navegador baixando |
| Janelas e abas: arrumar, desfazer, fechar e trocar de aba | **Não testado** em janelas de verdade. A lista de janelas foi testada no Windows; o resto, com janelas simuladas |
| Interromper falando | Testado com microfone e servidor de voz simulados |
| Agente em "editar arquivos" | **Não testado** |
| OpenCode como cérebro dentro do app | **Não testado** |
| Ollama com o qwen3.5:4b, conversando e criando tarefa | Testado de verdade na 0.1 |
| Ollama pela API dele, com 16 mil de contexto | Testado de verdade com o qwen3.5:4b em uma RTX 3060: oito pedidos. Modelo desse tamanho ainda erra a ferramenta às vezes |
| Escolher as ferramentas de cada pedido | Testado com cem pedidos escritos e uma IA simulada. Com um modelo local de 9B de verdade, sem executar nada, 64 de 113 pedidos foram direto para a ferramenta esperada; em boa parte dos outros ela procurou antes o arquivo ou a lista, e o resto foi engano. Com IA da nuvem: **não testado** |
| LM Studio | **Não testado** |
| 9Router, FreeLLMAPI e LiteLLM | **Não testado** |
| ChatGPT pelo Codex, com a conta do plano | Testado de verdade no Windows |
| Conversa ao vivo com o Google, rotinas, formas e modo autônomo | Testado por uma pessoa no Windows |
| Gemini por chave, conversando por texto | Testado de verdade no Windows |
| Pesquisa na internet pelo Claude Code | A chamada foi testada de verdade uma vez no Windows; dentro do app, com um programa de mentira |
| Pesquisa por chave do Tavily e do Brave | **Não testado** com chave real |
| Revisar código e escrever o AGENTS.md | Testado com repositórios Git de verdade e uma IA de mentira. **Não testado** com IA de verdade |
| Pesquisa a fundo | Testada inteira com internet e IA de mentira, e vista na demonstração em um navegador. **Não testada** com páginas e IA de verdade |
| Aviso de versão nova | Visto na tela com a resposta de verdade do GitHub, pedida por fora. Baixar, conferir, trocar e reabrir: testado com o instalador de verdade e um GitHub de mentira, no Linux e no Windows do CI. No Mac, **não foi testado** |
| Ler páginas | Testado com um servidor simulado |
| Claude e OpenAI por chave, e as 30 vozes do Google | **Não testado** com chave real |
| Voz embutida, interromper e chamar pelo nome | Testado no Windows com os modelos reais e vozes sintéticas no lugar do microfone |
| Vozes de estúdio | Testado no Windows com uma RTX 3060; a troca para a voz leve foi vista com a placa ocupada, e interromper a fala foi testado com o Pocket. Soltar a placa para um jogo em tela cheia **não foi testado** |
| Tom e velocidade | Medidos em três vozes gravadas em arquivo |
| Aviso de microfone no mudo | Testado na tela com um microfone simulado |
| Habilidades | Leitura de arquivos, limites, frases, guia na conversa e permissões testados com IA simulada; a tela, na demonstração. Com um modelo local de 9B de verdade, o treino de entrevista começou, conduziu a primeira pergunta e parou quando pedido. As outras e IA da nuvem: **não testado** |
| Celular pelo Telegram | Código, clique, estranhos, grupo, lista de ferramentas, cartões, arquivos, avisos, foto e áudio testados com um Telegram simulado em um servidor local, o `ffmpeg` de verdade e a escuta simulada. Com um bot de verdade: **não testado** |
| Aplicativo do celular mandando no PC | Conectar, recusar, estranhos, repetição, lista de ferramentas, cartões, queda e volta testados pela rede com o servidor de verdade e a parte do celular rodando no Node. As duas telas, em um navegador, uma conversando com a outra. Entre um celular e um PC de verdade, com o firewall do Windows no meio: **não testado** |
| Anotar reunião | Frases, cartão, dois lados, mudo, pausa, queda, resumo e arquivo testados com escuta e IA simuladas, pelo servidor de verdade. A escuta real (Parakeet) anotou 38 segundos de conversa com duas vozes sintéticas, com o som de uma no canal da outra para imitar a caixa de som. No Windows, uma janela de teste abriu o som do PC só quando liberado, e fechou sem ler nada. Reunião de verdade, com microfone, som do PC e IA reais, ou com horas de duração: **não testado** |
| Legenda ao vivo | Frases, cartão, tradução, troca de IA no meio, atraso e fechamento testados com escuta e IA simuladas, pelo servidor de verdade. A escuta real (Parakeet) recebeu voz sintética em inglês e português no ritmo normal: no PC de teste com Windows, o texto final saiu de 0,5 a 0,9 segundo depois da fala, sem repetir nem perder palavra, usando quase um núcleo. No Windows, a faixa ficou por cima de uma janela em tela cheia, sem tomar o teclado e com o clique passando por ela, mudou de lugar, de tamanho e de monitor, e sumiu ao desligar. Som do PC de verdade, música ao fundo, jogo em tela cheia e horas de uso: **não testado** |
| Intérprete | Frases, cartão, lado de cada fala, ordens por voz, troca de IA e fechamento testados com escuta e IA simuladas, pelo servidor de verdade. Com a escuta e a voz reais, uma conversa sintética em português e inglês passou inteira pela tela no Chromium: a tradução começou a tocar de 1 a 2 segundos depois de cada fala, com uma IA simulada que respondia em 0,6 segundo. Ida e volta de voz e escuta conferida nas 24 línguas; holandês, sueco, dinamarquês, grego, estoniano, letão e lituano tiveram pequenos erros. Em uma de três vozes, "ninety dollars" foi ouvido como $9: por isso o aviso de conferir números. Falta: duas pessoas de verdade, caixa de som perto do microfone e IA de verdade traduzindo. |
| Chat da live | Frases, separação e união das perguntas, filtro, moderação, Super Chat, ritmo para caber no limite grátis, quedas, fim da live e respostas testados com um YouTube e uma IA simulados, pelo servidor e pela tela de verdade. Com a API do YouTube e uma live de verdade, ou com horas de duração: **não testado** |
| Controlar com a mão | Gestos, tremor, monitores, frases, cartão, desligar e fila de movimentos testados com mãos simuladas, pelo servidor de verdade. A página da câmera, com o modelo real e um vídeo de uma mão no lugar da webcam, pegou, levou e soltou nas horas certas. Pegar, levar, mudar o tamanho e recusar janelas são testados com uma janela de verdade no Windows a cada versão. Em um PC com dois monitores, com mãos simuladas dentro do aplicativo: o cursor caiu no ponto certo, a janela chegou de 0,03 a 0,05 segundo depois da mão e passou para o outro monitor, usando menos de um quarto de um núcleo. Isso não conta a câmera nem o modelo. Com uma webcam e uma pessoa, em monitores com escalas diferentes e por muito tempo: **não testado** |
| Escritório 3D | Frases, limpeza, cartão, avisos e erros testados com um escritório simulado em um servidor local de verdade. No escritório de verdade (0.4.0), só a leitura: quem está lá e o que faz. Enviar uma pergunta a um agente de verdade, abrir no navegador e os avisos ao longo de um dia: **não testado** |
| Aprender olhando | Passos, limites, janelas proibidas, frases e salvar testados com janelas simuladas, e pelo servidor com cliques de verdade no protocolo. No Windows de verdade, com janelas abertas só para o teste: arquivo e pasta anotados, janela de cofre ignorada, o que abriu e fechou sai da lista. Telas vistas na demonstração. Dentro do aplicativo, com uma tarefa de verdade e navegadores reais: **não testado** |
| Resolver o erro da tela | Pedidos, limpeza da pesquisa, travas e continuação testados com foto e IA simuladas. Bloco de comando e botão Copiar vistos em um navegador sem janela. Com uma foto real, uma IA de verdade ou dentro do aplicativo: **não testado** |
| Memória do dia e bom dia | Contas, frases, limites, apagar e o arquivo cifrado testados. No Windows, o nome e o título de uma janela de teste são lidos de verdade a cada versão. Um dia inteiro de uso, tela bloqueada e filme em tela cheia: **não testado** |
| Segunda opinião | Frases, escolha da IA, o que é enviado, falhas, cancelamento e gasto testados com IAs simuladas, e as respostas lado a lado vistas em um navegador. Com duas IAs de verdade: **não testado** |
| Ver a tela | Regras testadas com fotos simuladas. A lista de janelas foi testada no Windows com dois monitores, e uma imagem gerada no código chegou ao Claude Code de verdade. Ver sempre: frases, travas e desligar testados com fotos simuladas. Fotografar pela tela do app e outras IAs: **não testado** |
| Olhar pela câmera | Cartão, travas e cancelamento testados com foto simulada. A janelinha foi vista em um navegador, com um vídeo no lugar da câmera. Uma pessoa testou no Windows com a webcam dela. Câmera sempre ligada: frases, ceder para o gravador, câmera ocupada e desligar testados com câmera simulada, e a foto saiu de uma página de verdade em um navegador, com um vídeo no lugar da câmera. A imagem no canto: formato, arrastar, esconder, jogo, mãozinha e foto da tela testados com janelas simuladas, e vista em um navegador. Dentro do aplicativo, com webcam e OBS de verdade: **não testado** |
| Usar a tela com a mãozinha | Decisões, perguntas, recusas, parar e pedidos diretos testados com tela e IA simuladas, e um pedido inteiro, da frase até o clique, com a ponte de verdade no meio. Clicar, arrastar, rolar, escrever, teclas e recusar senha são testados com uma janela de verdade no Windows a cada versão. O desenho foi visto em um navegador. Com uma IA de verdade, dentro do aplicativo e em jogos: **não testado** |
| Ver imagens e assistir a vídeos | Testado de ponta a ponta no Linux com um vídeo de verdade em WebM, a escuta real e uma IA de mentira. MP4 no aplicativo, imagem pelo Codex e IA de verdade: **não testado** |
| Tirar print e gravar a tela | Frases, cartões, opções, travas, limite de tempo, disco cheio e a conversa pelo servidor de verdade são testados a cada versão, com tela e gravador simulados. No aplicativo para Windows foram vistos o print (tela, janela, todas e monitor 2), o pedido "tira um print e borra o e-mail" com uma IA simulada, a gravação dos 2 monitores, parar pela voz e pela bandeja e fechar o aplicativo no meio, com o vídeo inteiro. O microfone foi simulado. **Não testado**: som do PC, microfone de verdade, colar o print em outro programa, gravação longa de verdade e monitor 4K |
| Editar imagens | As mudanças escritas, os destinos e as travas são testados a cada versão. Um pedido inteiro foi visto em um navegador no Linux, da frase até o arquivo salvo, com uma IA de mentira e um print de verdade. No aplicativo para Windows, com um modelo local de 9B de verdade: ele leu a imagem, borrou a linha certa e cortou perto do botão pedido, com o corte ainda impreciso. A régua que vai por cima da imagem subiu o acerto dele de 8% para 68% da área, em seis imagens de teste; em outro modelo local não ajudou. Com IA da nuvem: **não testado** |
| Vídeo do YouTube pelo Gemini | **Não testado** com chave real |
| Baixar modelos de dentro do app | Testado com um servidor simulado, inclusive queda no meio; o download real pela tela **não foi testado** |
| Aplicativo de janela e instalador do Windows | Aplicativo empacotado testado no Windows 11; o instalador foi gerado, mas a instalação não foi testada |
| Microfone real, voz do navegador, voz no aparelho, whisper.cpp e Kokoro | **Não testado** |
| Uso no macOS e no Linux | **Não testado** por uma pessoa. O CI roda os testes, monta o pacote e abre o aplicativo |
