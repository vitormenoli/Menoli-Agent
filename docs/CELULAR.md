# Menoli no celular

Em preparação: ainda não dá para baixar.

O Menoli também é um aplicativo para Android e para iPhone. Ele roda inteiro no celular: conversa, lembra, anota, cuida da sua agenda e abre os seus aplicativos, com o PC desligado.

## O que ele faz em cada um

| | Android | iPhone |
|---|---|---|
| Conversar por texto e por voz | Sim | Sim |
| Tarefas, notas, agenda, memória e rotinas | Sim | Sim |
| Lembrete com o Menoli fechado | Sim | Sim |
| Pesquisar na internet e ler uma página | Sim | Sim |
| Abrir aplicativos | Todos | Os mais conhecidos |
| Lanterna, bateria, mapa, mensagem pronta no WhatsApp | Sim | Sim |
| Volume, música, alarme e cronômetro do sistema | Sim | Pelos seus atalhos |
| Ver a tela e tocar nela por você | Sim, do Android 11 em diante | Não: a Apple não deixa nenhum aplicativo fazer isso |

No iPhone, o que a Apple não deixa um aplicativo fazer sozinho dá para montar no aplicativo **Atalhos**: volume, música, alarme, luzes da casa. Depois é só dizer "roda o atalho Modo estudo". Quando o atalho acaba, você volta para o Menoli.

A conversa e a memória do celular são separadas das do PC. Para levar tudo, faça um backup no PC, mande o arquivo para o celular e restaure em Configurações, na aba **Memória**.

## Instalar no Android

Precisa do Android 9 ou mais novo.

1. No celular, baixe o `Menoli-Android.apk` e toque nele.
2. O Android pergunta se o navegador pode instalar aplicativos. Toque em **Configurações**, ligue **Permitir desta fonte** e volte.
3. Toque em **Instalar**. Se o Play Protect avisar que não conhece o aplicativo, dá para continuar em **Mais detalhes**, **Instalar assim mesmo**.

Para ele ver a tela e tocar nela, abra Configurações, na aba **Este celular**, e siga os dois passos. O Android pode dizer que é uma "configuração restrita", porque o aplicativo não veio de uma loja: o botão ao lado mostra onde liberar.

## Instalar no iPhone

Precisa do iOS 17 ou mais novo, de um computador e de um cabo, só para instalar.

A Apple só deixa instalar o que foi assinado. Aqui quem assina é você, com o seu próprio Apple ID, de graça. O programa que faz isso se chama [Sideloadly](https://sideloadly.io), e não é nosso.

1. No computador, baixe o `Menoli-iPhone.ipa` e instale o Sideloadly. No Windows ele também pede o iTunes e o iCloud baixados do site da Apple, e não da loja da Microsoft.
2. Ligue o iPhone no cabo e toque em **Confiar**.
3. Arraste o `.ipa` para o Sideloadly, escreva o seu Apple ID e clique em **Start**. A senha vai para a Apple. Se preferir, crie um Apple ID só para isso.
4. No iPhone, em **Ajustes**, **Geral**, **VPN e Gerenciamento de Dispositivo**, toque no seu Apple ID e em **Confiar**.
5. Em **Ajustes**, **Privacidade e Segurança**, no fim da página, ligue o **Modo de Desenvolvedor**. O iPhone reinicia.

**Vence em 7 dias.** É o limite da Apple para quem não paga. Depois disso o Menoli não abre até você instalar de novo por cima, e nada do que ele guardou se perde. O Sideloadly sabe renovar sozinho quando o iPhone e o computador estão na mesma rede. Também só cabem três aplicativos assim por vez.

## Escolher a IA

Lembretes, tarefas, notas e abrir aplicativos funcionam sem IA nenhuma. Para conversar, escolha uma em Configurações, na aba **Cérebro**:

- **Uma chave sua**, do Google Gemini, da Groq, da OpenAI, da Anthropic e de outros. A do Gemini tem plano gratuito.
- **O Ollama do seu computador**, com os dois na mesma rede: use o endereço dele, como `http://192.168.0.10:11434`.

O Claude Code e o ChatGPT da sua assinatura são programas de computador e não existem no celular.

A chave fica no cofre do sistema. Ela só é mandada para o endereço em que você a cadastrou, e nem a tela do Menoli consegue ler de volta.

## Mandar no seu PC

Com o Menoli aberto nos dois e no mesmo Wi-Fi, o celular manda no PC. A conversa vai cifrada direto de um para o outro: não passa por servidor nenhum, nem nosso.

Para conectar, uma vez só:

1. No PC, abra **Configurações**, aba **Celular**, e clique em **Conectar um celular**. Se o Windows perguntar se o Menoli pode usar a rede, permita em redes privadas.
2. No celular, abra **Configurações**, aba **Meu PC**, e toque em **Procurar o meu PC**. Se ele não achar, digite o endereço que aparece no PC. No iPhone, permita quando ele pedir para procurar aparelhos na sua rede.
3. Um número de seis algarismos aparece nas duas telas. Se for igual, confirme nas duas. Se for diferente, recuse.

Depois disso, em cima do campo de escrever aparecem **Este celular** e o nome do seu PC. O que você fala vai para quem estiver escolhido. Também dá para mandar um pedido só: "abre o OBS no PC", "pausa a música no PC". Ou trocar por voz: "quero falar com o PC", "volta para o celular".

- **O que ele faz de longe:** abre e fecha programas, arruma janelas, controla a música, procura, lê e cria arquivos nas pastas liberadas, conta como o PC está.
- **O que pede autorização pergunta no celular**, mesmo com o "Permitir tudo" ligado no PC.
- **Ver a tela do PC e mexer nela** é uma chave à parte, na aba **Celular** do PC. Vem desligada.
- **Ajustes, chaves, plugins, permissões e agentes** só mudam na frente do PC.
- **Perdeu o celular?** No PC, diga "desliga o celular" ou clique em **Desconectar** ao lado do nome dele. Cabem até cinco.

Funciona na sua rede. Fora de casa, use o [Menoli pelo Telegram](USAR.md#no-celular), que faz menos coisas.

## Usar a tela, no Android

"Abre o YouTube e procura receita de bolo", "manda oi pra Ana no WhatsApp", "clica em Confirmar". Uma luvinha aparece, vai até o lugar e toca.

- **Para na hora:** toque em **Parar**, no alto da tela, ou aperte um botão de volume.
- **Pergunta antes** de enviar, comprar, apagar, instalar, dar permissão e mexer em conta.
- **Nunca** escreve senha, código ou cartão, e não olha aplicativo de banco nem de senhas. Você pode pôr outros na lista "Nunca olhar".
- A foto da tela vai para a IA que você escolheu e não é guardada no celular. A IA precisa enxergar imagens, como o Gemini.
