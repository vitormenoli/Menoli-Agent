# Começar

## Baixar e instalar

| Sistema | Arquivo | Precisa de |
|---|---|---|
| Windows | [Menoli-Windows.exe](https://github.com/vitormenoli/Menoli-Agent/releases/latest/download/Menoli-Windows.exe) | Windows 10 ou 11, 64 bits |
| macOS | [Menoli-macOS.dmg](https://github.com/vitormenoli/Menoli-Agent/releases/latest/download/Menoli-macOS.dmg) | Mac com chip Apple (M1 ou mais novo) |
| Linux | [Menoli-Linux.AppImage](https://github.com/vitormenoli/Menoli-Agent/releases/latest/download/Menoli-Linux.AppImage) | 64 bits (x64) |

Os instaladores ainda não têm assinatura digital, que é paga. Por isso o sistema avisa na primeira vez. Baixe só da página oficial. Para conferir o arquivo, compare com o `SHA256SUMS.txt` da [mesma versão](https://github.com/vitormenoli/Menoli-Agent/releases/latest).

### Windows

1. Abra o `Menoli-Windows.exe`.
2. Se aparecer "O Windows protegeu o computador", clique em **Mais informações** e em **Executar assim mesmo**.
3. Ele instala só para o seu usuário, sem pedir senha de administrador, e abre sozinho.

### macOS

1. Abra o `Menoli-macOS.dmg` e arraste o Menoli para **Aplicativos**.
2. Tente abrir. O macOS vai bloquear na primeira vez.
3. Em **Ajustes do Sistema > Privacidade e Segurança**, clique em **Abrir Mesmo Assim**.
4. Quando ele pedir o microfone, permita.

Tem um Mac com chip Intel? Use [pelo código](#pelo-código).

### Linux

```bash
chmod +x Menoli-Linux.AppImage
./Menoli-Linux.AppImage
```

Se nada abrir, falta o FUSE 2. No Ubuntu, o pacote é o `libfuse2` (ou `libfuse2t64`, a partir do 24.04).

## Primeira vez

A primeira tela pergunta quatro coisas: o nome dele, a cor, a IA que vai pensar e a voz.

1. **IA.** Se você já usa o Claude Code ou o Ollama neste computador, escolha um deles e pronto. Sem IA nenhuma, tarefas, lembretes, agenda e abrir programas já funcionam.
2. **Voz.** Clique em **Baixar as vozes** (cerca de 620 MB, uma vez só). Depois disso, ouvir e falar acontece no seu computador.
3. **Microfone.** Escolha o aparelho e fale "Menoli, que horas são?".

Fechar a janela não encerra: ele fica na bandeja, perto do relógio. Para encerrar, clique com o botão direito no ícone e em **Sair**.

## Se algo não funcionar

| O que acontece | O que fazer |
|---|---|
| Ele não atende | Veja se o microfone não está mudo e se é o aparelho certo, em **Configurações > Voz** |
| Ele não reconhece o nome | Clique em **Eu chamei você** ao lado do que ele ouviu, ou use **Ensinar meu nome** |
| Ele corta a sua frase | Diga "não me corta", ou mude **Esperar eu terminar de falar** |
| A IA não responde | Em **Configurações > Cérebro**, confira se ela está ligada e com um modelo escolhido |

Ainda com problema? [Abra uma issue](https://github.com/vitormenoli/Menoli-Agent/issues). Não cole chaves nem dados pessoais.

## Pelo código

Você precisa do [Git](https://git-scm.com/) e do [Node.js](https://nodejs.org/) 20.19 ou mais novo.

```bash
git clone https://github.com/vitormenoli/Menoli-Agent.git
cd Menoli-Agent
npm install
npm start
```

O navegador abre sozinho. Para rodar em janela própria, use `npm run app`. Para gerar o instalador do seu sistema na pasta `instalador`, use `npm run instalador`.

## Atualizar e remover

Para atualizar, clique em **Atualizar** na faixa que aparece no alto da tela, ou baixe a versão nova e instale por cima. Seus dados continuam.

Para remover, desinstale como qualquer programa. Conversas, tarefas e ajustes ficam na pasta `.menoli`, dentro da sua pasta de usuário. Apague essa pasta se quiser tirar tudo.
