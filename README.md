# Menoli

Assistente pessoal de voz, em português, com um núcleo 3D que reage ao som. Roda no seu PC e pensa com a IA que você escolher: na nuvem, em um roteador, no Claude Code, no OpenCode ou local, com o Ollama.

[Site](https://vitormenoli.github.io/Menoli-Agent/) · [Testar no navegador](https://vitormenoli.github.io/Menoli-Agent/demo/) · [English](README.en.md) · [Começar](docs/COMECAR.md) · [Usar](docs/USAR.md) · [Arquitetura](docs/ARQUITETURA.md) · [Criar plugins](docs/PLUGINS.md) · [Voz local](docs/VOZ.md) · [Na nuvem](docs/NUVEM.md) · [Segurança](SECURITY.md)

![Tela principal do Menoli](docs/imagens/principal.png)

A demonstração usa um cérebro e um PC simulados. Tarefas, agenda, lembretes e permissões funcionam nela, mas somem quando você fecha a aba.

## Baixar

| Windows | macOS (chip Apple) | Linux |
|---|---|---|
| [Menoli-Windows.exe](https://github.com/vitormenoli/Menoli-Agent/releases/latest/download/Menoli-Windows.exe) | [Menoli-macOS.dmg](https://github.com/vitormenoli/Menoli-Agent/releases/latest/download/Menoli-macOS.dmg) | [Menoli-Linux.AppImage](https://github.com/vitormenoli/Menoli-Agent/releases/latest/download/Menoli-Linux.AppImage) |

Os instaladores não têm assinatura digital, então o sistema avisa na primeira vez. O passo a passo de cada um está em [Começar](docs/COMECAR.md).

Pelo código, com o [Git](https://git-scm.com/) e o [Node.js](https://nodejs.org/) 20.19 ou mais novo:

```bash
git clone https://github.com/vitormenoli/Menoli-Agent.git
cd Menoli-Agent
npm install
npm start
```

| Sistema | O que foi conferido |
|---|---|
| Windows 11 | **Testado de verdade**, com microfone e voz |
| macOS (Apple Silicon) | **Só no CI:** o pacote é montado e abre. Microfone, bandeja e uso real não foram testados |
| Linux (x64) | **Só no CI:** o pacote é montado e abre. Microfone, bandeja e uso real não foram testados |

Fora do Windows, ainda não há vozes de estúdio. No Linux, a bandeja e os atalhos do computador inteiro dependem do ambiente gráfico. Sem bandeja, use **Fechar o assistente de vez**, em Configurações, na aba Memória.

## O que ele faz

- **Conversa por voz**, com nome, voz e cor que você escolhe. Você interrompe falando.
- **Cuida do dia:** lembretes, agenda, tarefas e notas, até sem IA nenhuma.
- **Mexe no PC:** abre programas e sites, mostra como está a máquina, acha, cria e organiza arquivos e arruma as janelas no Windows, com "desfaz".
- **Navega por você:** entra em sites, compara, preenche e lê em uma janela só dele, com o seu mouse livre.
- **Passa serviço** para o Claude Code ou o OpenCode.
- **Muda falando:** voz, volume, nome, microfone, IA e modelo.

Pensa com o Claude Code, o OpenCode, o Ollama, o LM Studio, a Claude, a OpenAI, o Gemini, o Groq, a NVIDIA, o DeepSeek, o OpenRouter e outras. **Até agora, só o Claude Code e o Ollama foram testados com respostas reais.**

O guia completo está em [Usar](docs/USAR.md).

## Privacidade e segurança

- O servidor só atende este PC (`127.0.0.1`) e só a janela aberta por ele.
- As chaves ficam no servidor local. No Windows, são cifradas com a sua conta de usuário. Elas nunca vão para o navegador.
- Cada ferramenta pode ser livre, pedir confirmação ou ficar bloqueada. O modo autônomo, opcional, dispensa a confirmação do que tem volta.
- Com uma IA na nuvem, a conversa e um resumo da memória são enviados para ela. Com uma IA local, ficam no PC.
- **Voz do navegador:** o Chrome e o Edge podem mandar o som do microfone para o serviço deles. Se isso incomodar, use a voz embutida, o reconhecimento no aparelho, um [servidor de voz local](docs/VOZ.md) ou só texto.

Os detalhes e os limites estão em [SECURITY.md](SECURITY.md).

## Desenvolver

```powershell
npm run dev
npm run check
```

O primeiro abre com recarga automática. O segundo confere tipos, testes e as duas compilações.

## Licença

[MIT](LICENSE). Feito por [Vitor Menoli](https://www.youtube.com/@vitor.menoli). Veja também as [licenças de terceiros](THIRD_PARTY.md). Um dos modelos de música do Estúdio é da [ACE Music](https://acemusic.ai). Projeto independente, sem ligação com as empresas de IA citadas.
