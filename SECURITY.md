# Segurança

## O que o projeto faz

- **Só este PC.** O servidor escuta em `127.0.0.1` e confere token, `Host` e `Origin` em cada pedido e no WebSocket. O token muda a cada início.
- **Chaves fora do navegador.** No Windows, são cifradas com DPAPI, na sua conta. No macOS e no Linux, ficam em um arquivo que só o seu usuário lê. Também dá para usar variáveis de ambiente (`MENOLI_CHAVE_OPENAI`, por exemplo), que não são gravadas nem passadas para outros programas. Elas só valem para o endereço padrão do provedor; para usar outro, defina também `MENOLI_URL_OPENAI`, por exemplo. Se o servidor de um provedor mudar, a chave dele é apagada.
- **Permissões por ferramenta.** Ações sensíveis têm um piso: podem pedir confirmação ou ficar bloqueadas, nunca livres.
- **Conteúdo de fora é dado.** Depois que a IA lê um arquivo ou uma resposta externa, qualquer ação dela que mude algo pede confirmação, até a conversa recomeçar.
- **Pastas e agentes por voz sempre perguntam.** Dá para liberar ou tirar uma pasta, usar o PC inteiro e trocar o agente falando, mas a confirmação aparece na tela com o caminho completo, só vale com um clique, e não dá para deixar livre. Pastas do sistema, de senhas e o disco inteiro são recusados. Para os agentes, também é recusada uma pasta que tenha essas dentro. Com conteúdo de fora na conversa, a IA não usa isso, nem com confirmação.
- **O que você cola é tratado como conteúdo de fora.** O texto vai para a IA marcado e separado do seu pedido, nunca vira comando direto e não entra no registro de atividades nem no log. A partir daí, a IA pede confirmação para tudo que muda algo.
- **Ajustes por voz só apertam.** Falando, dá para mudar voz, cor, nome, microfone e IA já configurada. Permissões, chaves, endereços e plugins só mudam com um clique. Com conteúdo de fora na conversa, a IA não muda ajuste nenhum.
- **Rotina não ganha permissão.** Salvar mostra todos os passos e pede confirmação. Ao rodar, cada passo passa pela permissão dele, e o que sempre pergunta continua perguntando, também no horário marcado. Com conteúdo de fora na conversa, a IA não cria nem agenda rotina. A IA de um passo não enxerga as ferramentas de rotina, e no modo sem censura nenhuma começa sozinha.
- **Modo autônomo é uma lista curta.** Vem desligado e só liga com um clique, até quando a pessoa pede falando. Ele dispensa a confirmação apenas nas ferramentas marcadas no código: as de arquivo que têm volta, abrir, ler, agenda e serviço para agentes. Apagar, lote grande, arquivo que roda sozinho, arquivo com cara de senha, download, pastas, permissões e plugins seguem perguntando. Com conteúdo de fora na conversa, tudo que sai do PC ou vai para um agente volta a perguntar. A IA não liga o modo sem a pessoa pedir, e desfazer nunca liga de volta. O selo fica na tela o tempo todo.
- **"Só a minha voz" não é senha.** Serve para não responder a outras pessoas, e nenhuma confirmação deixa de aparecer por causa dela. A medida da voz fica em `voz-dono.bin`, cifrada no Windows com a sua conta, e não vai para a tela, para o registro nem para nenhuma IA. O que outra pessoa disse também não chega à tela.
- **Modo sem censura é só na conversa.** Esses modelos obedecem mais fácil a uma ordem escondida em um arquivo. Por isso, com ele ligado, tudo que muda algo pede confirmação e a IA não recebe ferramentas de internet, agentes, plugins nem memória. O modo aceita apenas o Ollama em `localhost`, não tem IA de reserva e não fica salvo: ao abrir o app, está sempre desligado. Um pedido seu, como "pesquisa receita de bolo", ainda abre o navegador depois que você confirma.
- **Procurar dentro dos arquivos é local.** A busca por assunto lê os documentos das pastas liberadas neste PC, sem gravar índice. A IA recebe nome, caminho e data, nunca o trecho: para ler o conteúdo, `ler_arquivo` pergunta. Arquivo com nome de senha ou chave não é aberto nem listado.
- **Ler páginas não abre a sua rede.** Só entram endereços públicos `http` e `https`, nas portas comuns. Este PC, a rede de casa e os endereços internos de nuvem são recusados, com o IP conferido no nome, na conexão feita e em cada desvio. É só leitura: sem cookie, sem rodar script, sem gravar arquivo, até 2 MB e 10 segundos.
- **Uma página não escolhe o próximo endereço.** Tudo que vem da internet é tratado como conteúdo de fora. A partir daí, a IA só abre sozinha o que veio da pesquisa ou o que você escreveu. Outro endereço pergunta antes e aparece inteiro, porque pode levar dados embora, e isso vale até no modo autônomo.
- **A pesquisa pelo Claude Code só pesquisa.** Ela roda separada da conversa, sem comandos, arquivos, MCP nem as suas configurações, e só valem os links que a pesquisa devolveu de verdade.
- **A faxina não apaga de vez.** Olhar é livre e limpar sempre pergunta, com a lista inteira. Antes de mandar para a Lixeira, ele confere de novo cada arquivo e a cópia que fica. Se algo mudou, para tudo.
- **Sem terminal livre.** A IA não tem ferramenta para rodar comandos, e nunca abre programas baixados ou scripts.
- **Arquivos com cerca.** O padrão é só mexer nas pastas que você escolheu. Mesmo com "PC inteiro", ficam de fora: Windows, programas instalados, AppData, pastas com ponto na sua pasta de usuário (`.ssh`, `.config`), a pasta de dados deste app, pastas de rede e atalhos que levem a esses lugares. Arquivos com nome de senha ou chave (`.env`, `.pem`) não são lidos, editados, movidos nem apagados. Uma pasta pode ter um deles dentro: aí ele sempre pergunta, mesmo com a ação liberada, e diz o nome do arquivo. Atalho para pasta não é movido nem apagado, porque a pasta de verdade iria junto. Arquivo que roda, ou que outros programas seguem (`package.json`, `CLAUDE.md`, pastas com ponto), sempre pede um sim e mostra o texto inteiro.
- **Arquivo que roda pergunta sempre.** Criar um `.bat`, `.ps1`, `.lnk` ou parecido mostra o conteúdo inteiro antes, mesmo com a ação liberada, e o app não executa.

## O que você precisa saber

- **Agentes.** O Claude Code e o OpenCode são programas à parte, com as regras deles. O modo padrão é só analisar. No modo de edição, eles mudam arquivos da pasta escolhida sem perguntar de novo, então use git. O app desliga as configurações, os hooks e os servidores MCP da pasta e da sua conta nesses serviços.
- **Plugins** rodam com o mesmo acesso do app. Ligue só os que você confia.
- **Conversa ao vivo** manda o som do microfone para o Google. Vem desligada, liga só por clique, abre só quando você chama e fecha sozinha. A chave fica no servidor deste PC e nunca vai para a página nem para o log. Ela viaja no endereço da conexão cifrada, que é o jeito que o Google documenta. Com o modo sem censura ligado, ela não abre.
- **Voz do Google** manda para o Google o texto de tudo que o app fala. Vem desligada e a IA não liga por conta própria. A chave vai no cabeçalho da conexão cifrada, nunca para a página nem para o log. Com o modo sem censura ligado, ela não é usada.
- **IA na nuvem** recebe a conversa, a memória e o que as ferramentas devolverem.
- **Pesquisa na internet** manda as palavras pesquisadas para quem procura: o serviço da sua chave, o Claude Code ou a Wikipédia. Com uma IA na nuvem, o texto das páginas lidas também vai para ela. Dá para desligar em Permissões.
- **Voz embutida** roda no seu PC. O som vai do microfone para o servidor local, que transcreve e não grava. Os modelos são baixados só quando você pede e recusados se não forem exatamente os esperados.
- **Microfone à vista.** No aplicativo, o ícone da bandeja muda enquanto o microfone está aberto, mesmo com a janela escondida, e o menu tem **Parar de ouvir**.
- **Registro de erros** só no aplicativo, em `registro/menoli.log`, com até 1 MB. Guarda o tipo e o lugar do erro. Não entram conversas, transcrições nem chaves.
- **Aplicativo:** a página roda isolada, sem acesso ao Node, e só pode pedir o microfone. Ela não abre outras páginas dentro da janela.
- **Voz do navegador** pode enviar o som do microfone para o fabricante do navegador.
- Outro programa rodando na sua conta do Windows consegue ler os seus arquivos, inclusive os deste app.

## Avisar sobre uma falha

Use [Report a vulnerability](https://github.com/vitormenoli/Menoli-Agent/security/advisories/new). Não coloque chaves nem dados pessoais no relato.
