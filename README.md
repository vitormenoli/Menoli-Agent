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
| "procura o arquivo contrato" | Busca só nas pastas que você liberou |
| "pede pro Claude revisar o projeto" | Manda o serviço para o Claude Code ou o OpenCode |

Esses pedidos funcionam até sem IA. Com uma IA ligada, você conversa livremente e ela usa as mesmas ferramentas.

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
