# Usar

## O que dá para pedir

| Você fala ou escreve | O que acontece |
|---|---|
| "me lembra de alongar daqui a 20 minutos" | Cria o lembrete e avisa na hora |
| "marca dentista amanhã às 9" | Coloca na agenda local |
| "cria a tarefa revisar o roteiro" | Adiciona na lista |
| "resumo do meu dia" | Junta agenda, lembretes e tarefas |
| "como está meu PC?" | Processador, memória, placa de vídeo e discos |
| "abre a calculadora" | Abre o programa |
| "o que está aberto?" | Diz os programas com janela aberta |
| "põe o Discord do lado esquerdo", "minimiza tudo" | Arruma as janelas, e "desfaz" volta |
| "fecha o Bloco de Notas" | Sempre pergunta, e fecha como o X da janela |
| "me avisa quando o render terminar" | Fala quando o render, o download ou o programa acabar |
| "próxima aba", "abre uma nova aba" | Troca ou abre aba no navegador |
| "procura o arquivo contrato" | Busca só onde você liberou |
| "organiza a pasta Downloads por tipo" | Mostra o plano inteiro, organiza depois do seu ok, e "desfaz" volta tudo |
| "cria uma pasta Clientes na área de trabalho" | Cria a pasta |
| "cria um arquivo com a lista de compras" | Escreve o arquivo de texto em Documentos |
| "manda o rascunho.txt para a lixeira" | Sempre pergunta, e nunca apaga de vez |
| "fala mais alto", "fala mais grosso", "coloca a voz 3", "volta como estava" | Muda os ajustes dele e desfaz |
| "pede pro Claude revisar o projeto" | Manda o serviço para o Claude Code ou o OpenCode |

Esses pedidos funcionam até sem IA. Com uma IA ligada, você conversa livremente e ela usa as mesmas ferramentas.

### Mudar o assistente falando

Pergunte "o que você consegue mudar?". Ele troca voz, tom, volume, velocidade, nome, microfone, jeito de ouvir e de ser interrompido, cor, tamanho, IA, modelo e se abre com o computador. A confirmação já sai com o ajuste novo, e "volta como estava" desfaz. "Fala mais fino" muda só o tom, sem trocar de voz. Antes de baixar uma voz, ele mostra o tamanho e pede a sua confirmação.

Por voz ele nunca solta permissões, libera pastas, liga plugins nem mexe em chaves e endereços: isso só muda com um clique em Configurações. Ele pode ficar mais rígido por voz: "pergunta antes de fazer qualquer coisa".

### Arquivos no PC todo

Ele cria, edita, copia, move, renomeia, organiza e lista arquivos. Em **Configurações > Arquivos e agentes**, você escolhe entre **só nas pastas escolhidas** (o padrão) e **PC inteiro**.

- Nunca substitui: se o nome já existe, cria "nome (2)".
- Editar guarda a versão anterior, e "desfaz" volta a última ação.
- Apagar sempre pergunta e só manda para a Lixeira. Sem Lixeira no disco, ou sem espaço nela, ele não apaga.
- Só escreve arquivos de texto (txt, md, csv, html, código). Word, Excel e PDF, ainda não.

### Janelas e abas

Só no Windows por enquanto. Ele traz para a frente, minimiza, maximiza, volta ao tamanho normal, põe de um lado da tela ou no outro monitor.

- Ele só mexe no programa que você disser. Se houver dois parecidos, pergunta qual.
- Com várias janelas do mesmo programa, arruma a que você usou por último. Para fechar, mostra todas antes.
- Fechar programa e fechar aba sempre perguntam. Ele nunca fecha à força.
- Não mexe em janelas do sistema nem em programas abertos como administrador.
- Só enxerga as janelas da área de trabalho atual do Windows.

### Avisar quando terminar

- **Download:** "me avisa quando o download terminar". Olha a pasta Downloads.
- **Render ou gravação:** "me avisa quando o render terminar". Ele acha o arquivo que está crescendo nas pastas que pode acessar. Se houver mais de um, pergunta qual: diga "me avisa quando o render da pasta Exportados terminar".
- **Programa:** "me avisa quando o Blender fechar".

O fim do render é uma conclusão: o arquivo ficou pelo menos um minuto sem crescer. Se o editor fizer pausas longas, ele espera mais. "O que você está vigiando?" mostra a lista, e "para de vigiar" cancela.

Vale enquanto ele estiver aberto, por até um dia. Só lê nomes e tamanhos, nunca o conteúdo.

### Como ele escuta

- Ele espera você terminar: pausas no meio da frase não cortam o pedido. Se cortar, diga "não me corta", ou mude em **Configurações > Voz > Esperar eu terminar de falar**.
- O nome vale mesmo quando o reconhecimento escreve diferente ("Menóli", "Menôli", "Menori"). Se um jeito escapar, clique em **Eu chamei você** ao lado do que ele ouviu e ele aprende.
- **Atender mesmo sem eu falar o nome** vem desligado. Ligado, tudo que o microfone ouvir vira pedido e vai para a IA escolhida. Também muda por voz: "não preciso falar seu nome" e "só responde quando eu te chamar".

### Só a minha voz

Desligado por padrão. Em **Configurações > Voz**, leia 5 frases e eu passo a ignorar outras pessoas e a TV. Precisa da escuta embutida e de um modelo de 28 MB. "Escuta o convidado" libera qualquer pessoa por 10 minutos, e "para" funciona com qualquer voz.

É um filtro, não uma tranca: uma gravação sua ou uma voz parecida pode passar, e frases muito curtas erram mais. O app guarda uma medida da voz, nunca o som, e **Apagar minha voz** remove tudo.

### Sugestão do criador

Se você pedir um vídeo, curso ou indicação sobre IA, agentes ou outro assunto do canal, o Menoli **pode sugerir um vídeo do Vitor Menoli, que criou este projeto**. Ele diz que é o criador, cita pelo menos duas outras fontes e faz isso no máximo uma vez por dia. Só sugere quando um vídeo recente combina com o assunto, e nunca um vídeo com parceria paga. Para saber quais existem, ele lê a lista pública do canal no YouTube, sem enviar a sua pergunta.

Para desligar, diga "para de citar seu criador" ou use a chave em Configurações, na aba Memória.

## Escolher a IA

| Tipo | Opções |
|---|---|
| No seu PC | Ollama, LM Studio |
| Agentes que você já usa | Claude Code, OpenCode |
| Roteadores | 9Router, FreeLLMAPI, LiteLLM |
| Na nuvem | Claude, OpenAI, Gemini, Groq, DeepSeek, Mistral, xAI, OpenRouter |
| Outra | Qualquer API no padrão da OpenAI: endereço, chave e modelo |

A tela mostra quando a opção é paga. Você também pode deixar uma IA de reserva para quando a principal falhar. 

**Até agora, só o Claude Code e o Ollama foram testados com respostas reais.** LM Studio, roteadores, OpenCode como cérebro, APIs com chave ainda **não foram testados**. A lista completa está em [Arquitetura](ARQUITETURA.md#o-que-foi-testado).

### Modo direto

Desligado por padrão. Ligado, ele vai direto à resposta, dá opinião franca e não repete aviso. Vale para qualquer IA e muda só o estilo: o que cada IA aceita ou recusa continua igual. Diga "ativa o modo direto" ou use a chave em Configurações, na aba Cérebro.

### Modo sem censura

Opcional e desligado por padrão. Serve para conversar com um modelo local que não recusa assuntos, por exemplo em ficção, pesquisa ou estudo de segurança.

- Usa o Ollama deste PC e só lista modelos já publicados com *abliteration* ou Heretic. O app não baixa, não treina e não altera modelo nenhum.
- Liga em **Configurações > Sem censura**, com um clique e a confirmação de ter 18 anos ou mais. Voz, conversa, plugin e arquivo não ligam. "Desliga o modo sem censura" funciona por voz.
- A conversa não vai para a nuvem, fica separada da normal e some ao desligar ou fechar o app. Ela não lê nem grava a sua memória.
- Só a conversa muda. Tudo que altera algo no PC pergunta antes, e a IA perde as ferramentas que mandam dados para fora.

O modelo pode errar, ofender ou sugerir algo perigoso. Você responde pelo uso. Não vale para nada ilegal nem para conteúdo sexual com menores.
