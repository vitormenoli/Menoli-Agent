# Menoli

Assistente pessoal de voz, em português, com um núcleo 3D que reage ao som. Roda no seu PC e pensa com a IA que você escolher: na nuvem, em um roteador, no Claude Code, no OpenCode ou local, com o Ollama.

[Testar a demonstração](https://vitormenoli.github.io/menoli-assistente/) · [English](README.en.md) · [Arquitetura](docs/ARQUITETURA.md) · [Criar plugins](docs/PLUGINS.md) · [Voz local](docs/VOZ.md) · [Segurança](SECURITY.md)

![Tela principal do Menoli](docs/imagens/principal.png)

A demonstração usa um cérebro e um PC simulados. Tarefas, agenda, lembretes e permissões funcionam nela, mas somem quando você fecha a aba.

## Instalar no Windows

Você precisa do [Git](https://git-scm.com/) e do [Node.js](https://nodejs.org/) 20.19 ou mais novo.

```powershell
git clone https://github.com/vitormenoli/menoli-assistente.git
cd menoli-assistente
npm install
npm start
```

O navegador abre sozinho e a primeira tela ajuda a escolher nome, cor, IA e voz. Nas próximas vezes, basta `npm start`. Para desligar, use Ctrl+C no terminal.

### Usar como aplicativo

O Menoli também roda em janela própria, sem navegador e sem terminal aberto:

```powershell
npm run app
```

Para gerar o instalador do seu sistema na pasta `instalador`:

```powershell
npm run instalador
```

Sai um `.exe` no Windows, `.dmg` e `.zip` no macOS e `.AppImage` no Linux. Nenhum tem assinatura digital, então o Windows e o macOS podem mostrar um aviso ao abrir. Fechar a janela deixa o Menoli na bandeja, perto do relógio, ainda ouvindo se você ligou isso: o ícone muda enquanto o microfone está aberto, e o menu dele tem **Parar de ouvir**. Para encerrar, clique com o botão direito no ícone e em **Sair**. Ctrl+Alt+M faz ele te ouvir sem precisar do nome.

| Sistema | O que foi conferido |
|---|---|
| Windows 11 | **Testado de verdade:** janela, bandeja, escuta e voz, com som gravado no lugar do microfone |
| macOS (Apple Silicon) | **Só no CI:** o pacote é montado e abre. Microfone, bandeja e uso real não foram testados |
| Linux (x64) | **Só no CI:** o pacote é montado e abre. Microfone, bandeja e uso real não foram testados |

Fora do Windows, ainda não há vozes de estúdio. No Linux, a bandeja e o atalho Ctrl+Alt+M dependem do ambiente gráfico, e abrir programas pelo nome ainda não funciona. Sem bandeja, use **Fechar o assistente de vez**, em Configurações, na aba Memória.

## O que dá para pedir

| Você fala ou escreve | O que acontece |
|---|---|
| "me lembra de alongar daqui a 20 minutos" | Cria o lembrete e avisa na hora |
| "marca dentista amanhã às 9" | Coloca na agenda local |
| "cria a tarefa revisar o roteiro" | Adiciona na lista |
| "resumo do meu dia" | Junta agenda, lembretes e tarefas |
| "como está meu PC?" | Processador, memória, placa de vídeo e discos |
| "abre a calculadora" | Abre o programa |
| "procura o arquivo contrato" | Busca só onde você liberou |
| "organiza a pasta Downloads por tipo" | Mostra o plano inteiro, organiza depois do seu ok, e "desfaz" volta tudo |
| "cria uma pasta Clientes na área de trabalho" | Cria a pasta |
| "cria um arquivo com a lista de compras" | Escreve o arquivo de texto em Documentos |
| "manda o rascunho.txt para a lixeira" | Sempre pergunta, e nunca apaga de vez |
| "fala mais alto", "fala mais grosso", "coloca a voz 3", "volta como estava" | Muda os ajustes dele e desfaz |
| "pede pro Claude revisar o projeto" | Manda o serviço para o Claude Code ou o OpenCode |

Esses pedidos funcionam até sem IA. Com uma IA ligada, você conversa livremente e ela usa as mesmas ferramentas.

### Mudar o assistente falando

Pergunte "o que você consegue mudar?". Ele troca voz, volume, velocidade, nome, microfone, jeito de ouvir e de ser interrompido, cor, tamanho, IA, modelo e se abre com o computador. A confirmação já sai com o ajuste novo, e "volta como estava" desfaz. Antes de baixar uma voz, ele mostra o tamanho e pede a sua confirmação.

Por voz ele nunca solta permissões, libera pastas, liga plugins nem mexe em chaves e endereços: isso só muda com um clique em Configurações. Ele pode ficar mais rígido por voz: "pergunta antes de fazer qualquer coisa".

### Arquivos no PC todo

Ele cria, edita, copia, move, renomeia, organiza e lista arquivos. Em **Configurações > Arquivos e agentes**, você escolhe entre **só nas pastas escolhidas** (o padrão) e **PC inteiro**.

- Nunca substitui: se o nome já existe, cria "nome (2)".
- Editar guarda a versão anterior, e "desfaz" volta a última ação.
- Apagar sempre pergunta e só manda para a Lixeira. Sem Lixeira no disco, ou sem espaço nela, ele não apaga.
- Só escreve arquivos de texto (txt, md, csv, html, código). Word, Excel e PDF, ainda não.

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

**Até agora, só o Claude Code e o Ollama foram testados com respostas reais.** LM Studio, roteadores, OpenCode como cérebro, APIs com chave ainda **não foram testados**. A lista completa está em [Arquitetura](docs/ARQUITETURA.md#o-que-foi-testado).

### Modo sem censura

Opcional e desligado por padrão. Serve para conversar com um modelo local que não recusa assuntos, por exemplo em ficção, pesquisa ou estudo de segurança.

- Usa o Ollama deste PC e só lista modelos já publicados com *abliteration* ou Heretic. O app não baixa, não treina e não altera modelo nenhum.
- Liga em **Configurações > Sem censura**, com um clique e a confirmação de ter 18 anos ou mais. Voz, conversa, plugin e arquivo não ligam. "Desliga o modo sem censura" funciona por voz.
- A conversa não vai para a nuvem, fica separada da normal e some ao desligar ou fechar o app. Ela não lê nem grava a sua memória.
- Só a conversa muda. Tudo que altera algo no PC pergunta antes, e a IA perde as ferramentas que mandam dados para fora.

O modelo pode errar, ofender ou sugerir algo perigoso. Você responde pelo uso. Não vale para nada ilegal nem para conteúdo sexual com menores.

## Privacidade e segurança

- O servidor só atende este PC (`127.0.0.1`) e só a janela aberta por ele.
- As chaves ficam no servidor local. No Windows, são cifradas com a sua conta de usuário. Elas nunca vão para o navegador.
- Cada ferramenta pode ser livre, pedir confirmação ou ficar bloqueada.
- Com uma IA na nuvem, a conversa e a memória são enviadas para ela. Com uma IA local, ficam no PC.
- **Voz do navegador:** o Chrome e o Edge podem mandar o som do microfone para o serviço deles. Se isso incomodar, use a voz embutida, o reconhecimento no aparelho, um [servidor de voz local](docs/VOZ.md) ou só texto.

Os detalhes e os limites estão em [SECURITY.md](SECURITY.md).

## Desenvolver

```powershell
npm run dev
npm run check
```

O primeiro abre com recarga automática. O segundo confere tipos, testes e as duas compilações.

## Licença

[MIT](LICENSE). Feito por [Vitor Menoli](https://www.youtube.com/@vitor.menoli). Veja também as [licenças de terceiros](THIRD_PARTY.md). Projeto independente, sem ligação com as empresas de IA citadas.
