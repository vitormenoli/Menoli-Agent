# Novidades

## 0.5.0

Em preparação: ainda não dá para baixar.

- **Terminal.** "Roda os testes do projeto", "faz o commit", "liga o servidor": ele roda comandos no PowerShell, no cmd ou no bash, lê o resultado e continua o trabalho, sem precisar do Claude Code. Cada comando aparece inteiro e só roda com o seu clique. Também acha arquivos por padrão, procura texto dentro de um projeto e lê um arquivo grande por partes.
- **Acesso total, opcional.** Para quem não quer confirmar nada: ele roda comandos, usa o mouse e instala programas sem mostrar cartão. Só liga com um clique em Configurações, que explica o risco, e um botão vermelho fica aceso no alto enquanto vale. Ainda pergunta antes de gastar dinheiro e de um comando que parece apagar um disco ou a sua pasta inteira.
- **Menoli no terminal, no Windows.** Ligue nas Configurações e escreva `menoli` em qualquer pasta para conversar, ou `menoli "roda os testes"` para um pedido só. Ele trabalha na pasta em que você está, com as mesmas permissões da janela, e pergunta ali mesmo: só `s` autoriza. O aplicativo precisa estar aberto.
- **Comandos como administrador, no Windows.** Opcional. Ligue em Configurações, na aba Permissões. O Windows pergunta uma vez a cada vez que você abre o Menoli, e o painel Terminal mostra enquanto está aberto, com um botão para encerrar. O Menoli em si continua sem administrador.
- **Remarcar.** "Muda a reunião da Bia pra 16h", "adia o dentista para segunda", "adia a aula uma hora": muda o que já existe, na hora e sem IA, e "desfaz" volta. Antes a IA cancelava e criava de novo, às vezes mais de uma vez.
- **Trocar em todo lugar.** "Troca o nome da padaria" muda todas as vezes de uma vez, sem reescrever a página inteira. O cartão diz quantas são.
- **Pasta pelo nome.** "O que tem na pasta viagem 2026?" acha a pasta nos lugares liberados, sem o caminho completo.
- **Um arquivo só.** Quando a IA refaz o que acabou de criar, ela muda o mesmo arquivo, e a versão anterior fica guardada. Antes sobravam notas (2), notas (3) e assim por diante.
- **Lembrete de hora em hora e todo mês.** "Me lembra de beber água de hora em hora das 8h às 18h", "a cada 45 minutos me lembra de levantar", "me lembra todo dia 10 de pagar o aluguel". Antes, "todo dia 10" virava lembrete de todo dia.
- **Calendário.** "Que dia da semana cai 7 de setembro de 2027?", "quantos dias faltam pro Natal?", "quando é a Páscoa?": resposta na hora, sem IA.
- **Sem compromisso repetido.** "Minha reunião com a Bia vai ter que ser uma hora depois" muda a que existe, em vez de marcar outra igual.
- **Copiar ou mover para uma pasta que ainda não existe** cria a pasta. Antes, "copia o contrato.txt para backup" criava um arquivo sem extensão chamado backup.
- **Agente sem acesso a arquivos avisa na hora** e diz onde liberar, em vez de tentar por vários minutos.
- **Duas tarefas na mesma frase.** "Cria uma tarefa de ligar pro contador e outra de pagar a luz" virava uma tarefa só. Agora são duas, e vale para lembretes. "Todo dia às 8h me lembra de beber água" também funciona sem IA.
- **Previsão do tempo e cotação.** "Vai chover amanhã em Curitiba?", "quanto tá o dólar?", "quanto é 50 dólares em reais?": responde na hora, sem IA e sem chave. Diga "lembra que eu moro em Curitiba" e depois é só "vai chover amanhã?".
- **Um "não" basta.** Se você recusa uma ação, a IA não mostra o mesmo cartão de novo naquele pedido. Com três recusas, ela para de perguntar e diz o que ficou sem fazer.
- **Pergunte direto sobre um arquivo.** "Qual é a multa no contrato.txt?", "soma a farinha do gastos.csv", "acha o contrato de aluguel e me diz o valor": com IA local ele tentava ler em voz alta até desistir, ou só achava o arquivo e parava. Agora abre, com a sua permissão, e responde.
- **Agenda de qualquer dia.** "O que eu tenho amanhã?", "minha agenda da semana que vem", "tenho algum compromisso na sexta?": ele responde na hora, sem IA. E agora entende datas: "me lembra dia 5 às 10h" era marcado para hoje ou amanhã, e passou a ir para o dia 5.
- **Edita imagens no lugar certo.** Com IA local, "borra o e-mail nesse print" podia deixar letras de fora. Agora a cópia que a IA vê tem uma régua por cima, e o que é para esconder ganha uma folga. A sua imagem não recebe a régua. Confira sempre antes de publicar um print com dado pessoal.
- **Entende melhor alguns pedidos.** "Para de me ouvir um pouco" muta na hora, e "aprende como eu exporto o vídeo" já começa a aprender. Se a IA chutar o endereço de um site que você só disse pelo nome, o cartão avisa para conferir antes de abrir.
- **Seus próprios agentes.** "Cria um agente que revisa código" e ele monta a ficha para você conferir. Depois, "manda o Revisor olhar a pasta do site": o agente trabalha em segundo plano, com as instruções, a IA, a pasta e as ferramentas dele, e entrega um relatório na conversa. Até quatro trabalham juntos, e "para o Revisor" encerra. Eles seguem as suas permissões e não criam outros agentes.
- **Clicou no microfone, já pode falar.** Antes ele carregava o modelo que transcreve e só depois abria o microfone, e o começo da frase se perdia. Agora o microfone abre no clique, o que você disser espera o modelo, e o modelo fica carregado por 15 minutos. Se o microfone estiver mutado e ele só ouvir pelo botão, um clique já desmuta e abre para falar.
- **Quanto falta do seu limite.** Uma bolinha no canto mostra quanto você já usou da sessão de 5 horas e da semana no Claude Code e no Codex, mesmo quando o uso foi fora do Menoli. Passe o mouse para ver todas as suas IAs e quando cada limite renova, ou pergunte "quanto falta do meu limite?". Ele avisa ao passar de 80% e de 95%. Perguntar não gasta o seu limite, e a IA que não informa aparece como "não informou".
- **Vê a sua tela sempre, no Windows.** Opcional. Diga "vê minha tela sempre", confirme com um clique e fale do que está na frente como se ele estivesse do seu lado: "o que é isso aqui?", "traduz isso", "onde eu clico?". Ele olha na hora, sem perguntar. Entre um pedido e outro não fotografa nada, e um olho aceso no alto da tela mostra que está ligado. Senhas, bancos e janela privada continuam fora.
- **Olha pela câmera, quando você pede.** "O que eu estou segurando?" ou "essa camisa combina?" abre uma janelinha com a imagem, tira uma foto e fecha a câmera. A primeira vez pede o seu clique. A foto vai para a IA que você escolheu e não é guardada. Testado com um vídeo no lugar da câmera: ainda não com uma webcam de verdade.
- **Câmera sempre ligada.** Opcional. Diga "liga a câmera", confirme com um clique e ela fica aberta, com um aviso aceso ao lado do olho da tela. "O que eu estou segurando?" é respondido na hora, sem janelinha. Quando o OBS ou outro gravador abre, ele deixa a câmera livre e volta sozinho depois. "Desliga a câmera", um clique no aviso ou o menu do ícone desligam. "Liga a câmera" não abre mais o controle com a mão: para ele, diga "quero controlar com a mão".
- **Você no canto da tela.** Com a câmera sempre ligada, a sua imagem aparece em uma janelinha, como um espelho. Arraste para o canto que quiser. "Esconde a câmera" tira a imagem e deixa a câmera ligada, e "mostra a minha câmera" traz de volta. Ela sai da frente no modo jogo e enquanto a mãozinha trabalha.
- **Mãozinha: ele usa a tela com você vendo, no Windows.** Experimental. "Clica em Salvar", "abre o YouTube e pausa o vídeo", "arrasta essa janela para o lado", "joga uma partida para mim": uma luvinha aparece na tela, vai até o lugar e clica, arrasta, rola ou escreve na sua frente. Esc, o botão Parar ou mexer no mouse param na hora. Ele pergunta antes de comprar, dar permissão, instalar, desligar proteção, mexer em conta, apagar e enviar. Senha, cartão e captcha são sempre com você.
- **Edita imagens.** "Borra o e-mail nesse print", "põe uma seta no botão e escreve clique aqui", "corta em quadrado", "converte para JPG". Ele salva uma cópia do lado da original, mostra o resultado na conversa e desfaz se você pedir.
- **Apaga vários arquivos de uma vez, no Windows.** Com dois ou mais, ele dizia que o arquivo podia estar aberto e não mandava nenhum para a Lixeira. Agora manda todos e, se algum estiver mesmo aberto, diz qual é. E "fecha o Discord" voltou a funcionar com o "Permitir tudo" ligado.
- **Mexe na própria janela.** "Fica em tela cheia", "sai da tela cheia", "vai pro outro monitor", "se minimiza". F11 também entra e sai.
- **Tira print, no Windows.** "Tira um print", "print do Discord", "print do outro monitor" ou "print de todas as telas". Com mais de um monitor, ele diz qual saiu, e "não, o outro" tira de novo. Ele salva em Imagens, na pasta Menoli, copia para você colar e mostra a miniatura, com botões para abrir. Se tiver uma janela de senhas ou banco na imagem, ele não salva.
- **Grava a tela, no Windows.** Opcional. "Grava a tela" e "para de gravar". A primeira vez pede o seu clique. Um aviso com o tempo fica aceso enquanto grava. O vídeo sai sem som e sem microfone até você ligar, fica só no seu PC e para sozinho no tempo limite. Com o OBS aberto, ele não grava.
- **Abre vários de uma vez.** "Abre o OBS, o Discord e o YouTube" abre os três, e ele diz qual não achou.
- **O modo mini tem a sua cara.** No canto da tela aparece o personagem ou a forma que você escolheu, e não mais uma bola. Ele pisca, inclina a cabeça para ouvir, põe a mão no queixo para pensar e mexe a boca quando fala. O mesmo personagem acompanha a mãozinha.
- **Pedido mais leve para a IA.** São mais de cem ferramentas, e todas iam em cada pedido. Agora vão as que combinam com o que você disse e a lista de nomes das outras, que ele abre se precisar. O pedido caiu para menos da metade, o que gasta menos do seu plano ou da sua chave. A hora e a memória agora vão no fim, junto da sua fala, e o começo fica igual de um pedido para o outro: a IA que sabe reaproveitar o que já leu responde mais rápido. Com o qwen3.5:4b em uma RTX 3060, a primeira palavra saiu de 2,5 para 2,1 segundos.
- **Não diz que fez sem ter feito.** Modelos pequenos às vezes respondem "pronto, mudei" sem mudar nada. O app sabe quando nenhuma ação aconteceu: ele manda a IA fazer de verdade e, se ela não fizer, corrige na sua frente. Pega as frases curtas mais comuns, não todas.
- **Horas sempre certas.** "E agora, que horas são?" é respondido pelo app, sem IA. E "que horas é a reunião?" não recebe mais a hora de agora como resposta.
- **IA local com espaço para trabalhar.** Conforme a configuração do Ollama, o pedido podia ser cortado sem aviso, e a IA perdia instruções e ferramentas. O app agora sempre pede espaço para a conversa inteira.
- **"Me lembra às quatro" é às quatro da tarde.** De madrugada só se você disser, escrever 04:00 ou estiver falando de acordar. E quando você diz a hora, vale a sua, mesmo que a IA erre a conta.
- **"Executa o modo live" roda a sua rotina.** Antes ele procurava um programa com esse nome. E a IA não troca mais um modo por outro.
- **Loja de habilidades.** Doze jeitos de trabalhar prontos para ligar com um clique: revisor de roteiro, título e thumbnail, professor de programação, revisor de código, treino de entrevista e outros. Ele usa quando o pedido combina, ou quando você diz "usa a habilidade tal". Dá para trazer a sua de um arquivo, no mesmo formato do SKILL.md, e você lê o guia inteiro antes de aceitar. Ainda não testado com uma IA de verdade.
- **Menoli no celular, pelo Telegram.** Mande texto, áudio ou foto de qualquer lugar e ele responde daqui: tarefas, lembretes, agenda, memória, pesquisa e como está o PC. Lembretes e "o render terminou" chegam lá também. Você cria o seu próprio bot, de graça, e confirma no PC qual celular é o seu. Pedir arquivos vem desligado, e cada um espera o seu toque. Testado com um Telegram simulado: ainda não com um bot de verdade.
- **Anota reunião, aula e ligação.** Diga "começa a reunião" e clique em Começar. Ele escreve o que foi falado neste PC, separando "Você" (microfone) e "Outros" (som do PC, no Windows), sem guardar o som. No fim, mostra o texto, resume com a IA que você escolheu e sugere tarefas, que só entram na lista com o seu clique. Testado com vozes sintéticas; falta uma reunião de verdade.
- **Legenda ao vivo.** Diga "liga a legenda", clique em Começar e ele escreve na tela, por cima de qualquer programa, o que o PC está tocando (no Windows) ou o que o microfone ouve. Roda neste PC e não guarda nem o som nem o texto. "Traduz esse vídeo ao vivo" mostra a legenda em português, com a IA que você escolheu. Dá para mudar falando: "legenda em cima", "legenda maior", "legenda no outro monitor". Ainda não testada com um vídeo de verdade.
- **Controlar com a mão, no Windows.** Experimental. Diga "quero controlar com a mão", clique em Ligar a câmera e a sua mão vira um cursor na tela. Feche a mão em cima de uma janela para pegar, leve para onde quiser e abra para soltar. Com as duas mãos fechadas, você muda o tamanho. Em cima do Menoli, a mão gira o núcleo. A imagem fica neste PC, não é gravada e nenhuma IA vê. Testado com um vídeo de uma mão no lugar da câmera: ainda não com uma webcam de verdade.
- **Entende melhor as falas de vídeos e áudios.** A transcrição perdia o começo de algumas frases e juntava frases vizinhas.
- **Conversa com o Escritório 3D.** Com o [agent-office-3d](https://github.com/vitormenoli/agent-office-3d) aberto no mesmo PC: "quem está trabalhando no escritório?", "o que a Ada está fazendo?", "alguém está esperando por mim?" e "abre o escritório 3D". "Pergunta pra Ada por que o teste falhou" mostra um cartão antes, e quem responde é uma cópia da conversa dela, que só lê. Avisar quando um agente termina é opcional e vem desligado. Enviar uma pergunta a um agente de verdade ainda não foi testado.
- **Aprende olhando, no Windows.** "Aprende o que eu vou fazer", você clica em Começar, faz a tarefa e diz "pronto". Ele mostra os programas, sites e arquivos que anotou, você corrige, dá um nome e vira uma rotina. O que ele não sabe repetir fica como "faça você". Não vê o que você digita, onde clica nem o que copia.
- **Resolve o erro da tela.** "Que erro é esse?" e ele olha a janela da frente, com a sua permissão de sempre, e diz o que é, por que acontece e o que fazer agora. Se o passo for um comando, ele aparece em um bloco com botão de copiar, e nunca roda sozinho. "Não funcionou" continua do mesmo ponto. Ainda não testado com uma IA de verdade.
- **Memória do dia, no Windows.** Vem desligada e liga com um clique. "O que eu fiz ontem?", "quanto tempo fiquei no Premiere hoje?" e "onde eu parei?". Fica cifrada neste PC por 14 dias, a IA recebe só o nome dos programas e o tempo, e dá para apagar quando quiser.
- **Segunda opinião.** "Segunda opinião: vale a pena trocar de placa?" e duas IAs respondem sem uma ver a outra. Ele compara, diz com qual ficaria e mostra as duas lado a lado. Também vale para a última pergunta, e dá para escolher: "segunda opinião do Gemini". Precisa de duas IAs configuradas. Ainda não testado com duas IAs de verdade.
- **"Bom dia, Menoli".** Data, agenda, lembretes, tarefas, onde você parou e um aviso se um disco estiver quase cheio.

## 0.4.0

Em preparação: ainda não dá para baixar.

- **Memória que não some.** Tudo que ele aprende fica guardado neste PC, sem limite de conversas. Ele leva um resumo curto para cada conversa e procura o resto quando precisa.
- **Permitir tudo, opcional.** Ele faz o pedido inteiro, em qualquer pasta sua, sem mostrar cartão nenhum. Vem desligado e fica aceso no alto da tela. Senhas, pastas do sistema e apagar de vez continuam fora.
- **Abre o que ele mesmo criou.** "Abre o arquivo que você acabou de criar" abre, e páginas HTML também. Antes ele procurava um programa com esse nome.
- **Lembra do que já criou.** "Cadê aquele html que você fez?" mostra o arquivo, o caminho, a data e o que você tinha pedido, mesmo que você tenha mudado o arquivo de pasta por ele. Depois é só dizer "abre o 1".
- **Backup e restauração.** Dois botões em Configurações, na aba Memória, ou "faz um backup" e "restaura o backup". Um por dia sai sozinho, e dá para guardar outra cópia em outro disco ou na sua nuvem.
- **Médico do PC.** "Por que meu PC está lento?" olha memória, processador, discos, temperatura quando dá, os programas mais pesados e o que abre junto com o sistema, e diz a causa mais provável. Só olha, não fecha nada.
- **Arruma as janelas, no Windows.** "Põe o Discord do lado esquerdo", "minimiza tudo menos o OBS", "próxima aba". Fechar programa ou aba sempre pergunta, e nunca é à força.
- **Avisa quando terminar.** "Me avisa quando o render terminar" vale para render, download e programa que fechar.
- **Vê a sua tela, quando você pede.** "Olha esse erro na minha tela" pergunta antes e diz para qual IA a foto vai. Vem desligado, só no Windows, e não olha quando reconhece senhas, bancos ou janela privada. Ainda não testado com uma IA na nuvem de verdade.
- **Acha arquivo pelo assunto.** "Acha aquele contrato do aluguel" olha nome, tipo, data e o que está escrito dentro, tudo neste PC. Mostra até 5 e pergunta qual abrir.
- **Pesquisa na internet e lê páginas.** "O que saiu de novo sobre o Blender?" ou "resume esse site: …", e ele responde com os links na tela. Com o Claude Code como cérebro funciona sem chave. Com outra IA, você pode colar uma chave do Tavily ou do Brave; sem chave, ele procura só na Wikipédia. "Desliga a internet" corta tudo isso.
- **Vê imagens.** Cole, arraste ou escolha no clipe da barra, até 8 por vez, ou peça "olha a foto que está em Downloads". Precisa de uma IA que entenda imagens.
- **Assiste a vídeos.** "Assiste esse vídeo e resume" olha alguns quadros e transcreve as falas neste PC, com o tempo de cada uma. Também ouve áudios. Para link do YouTube ele usa a sua chave do Google Gemini; essa parte ainda não foi testada com o Google de verdade.
- **NVIDIA na aba Cérebro.** Com uma chave gratuita da NVIDIA, dá para usar os modelos abertos que ela hospeda, como Nemotron e Kimi. Tem limite de pedidos por minuto. Ainda não testada com uma chave de verdade.
- **O painel "Este PC" voltou a aparecer inteiro.** Processador, memória e placa de vídeo estavam escondidos desde a 0.2.3 por um erro de estilo.
- **Brilho mais suave.** O núcleo não vira mais uma luz branca quando você fala ou ele responde. Para ajustar, diga "menos brilho" ou use Configurações, em Aparência.
- **Modo gravação.** Diga "comecei a gravar" e ele fica mudo, segura avisos, lembretes e rotinas com horário e solta a placa de vídeo. "Marca aí, corta esse erro" anota o tempo, e no fim ele mostra a lista e pode salvar em um arquivo. Não mexe no OBS.
- **Modo jogo.** Entra sozinho com um jogo em tela cheia no Windows, ou quando você fala "vou jogar". A animação para, a voz pesada sai da placa de vídeo, ele só atende pelo nome e os avisos esperam o fim. Lembretes continuam.
- **Teleprompter.** "Abre o teleprompter com o roteiro X", ou com o texto que você colou. Tela cheia, com velocidade, letra e espelho por voz ou teclado, e pode acompanhar a sua fala. O roteiro não vai para a IA.
- **Ditado, no Windows.** "Começa o ditado" e ele escreve o que você fala no programa que estiver na frente, com a escuta deste PC. "Nova linha", "apaga isso" e "para o ditado" funcionam por voz. Não escreve em campo de senha, terminal nem programa de administrador, e não guarda o que você ditou. Testado em uma janela de teste no Windows; falta testar em Word, navegador e programas de conversa.
- **Cortar silêncios.** "Corta os silêncios do último vídeo" cria um vídeo novo sem as pausas, em segundo plano, ou um arquivo com os cortes prontos para o Premiere e o DaVinci Resolve. Usa o ffmpeg, que precisa estar no PC.
- **Histórico do copiar.** Desligado até você clicar. Guarda até 30 textos copiados só enquanto o programa está aberto, sem senhas, chaves, códigos ou cartões. Só no Windows por enquanto.
- **Modo mini.** "Fica pequeno" e ele vira uma janelinha no canto da tela, por cima dos outros programas e sem tomar o teclado. Arraste para onde quiser, e clique duas vezes para voltar. "Some da tela" esconde até ela. Testado com o aplicativo de verdade no Linux; falta ver no Windows e no Mac.
- **Faxina.** "O que está ocupando espaço?" mostra repetidos, instaladores velhos, maiores arquivos e pastas vazias. Você escolhe o que sai, e tudo vai para a Lixeira depois do seu ok. Vídeos e projetos de editor nunca entram.
- **Jeitos de falar.** Normal, direto, brincalhão, professor, calmo ou um descrito por você. Diga "fala de um jeito mais engraçado" ou escolha em Configurações, na aba Cérebro. Muda só o tom, nunca as permissões.
- **Lê em voz alta.** "Lê o arquivo contrato.pdf pra mim" ou "lê o que eu colei". Durante a leitura, diga "pausa", "continua", "mais devagar", "volta um pouco" ou "para". O texto não passa pela IA.

## 0.3.0

O Menoli agora mexe nos seus arquivos.

- **Cria, edita, copia, move, renomeia e organiza.** "Organiza a pasta Downloads por tipo" mostra o plano inteiro e só faz depois do seu ok.
- **"Desfaz" volta a última ação.** Ele nunca substitui um arquivo e guarda a versão anterior do que edita.
- **Apagar sempre pergunta** e só manda para a Lixeira.
- **Você escolhe o alcance:** só nas pastas escolhidas, que é o padrão, ou no PC inteiro. Pastas do sistema, chaves e senhas ficam de fora sempre.
- **Sabe onde ficam as pastas dele e dos agentes**, e muda essa lista quando você pede. "Libera a pasta Downloads" mostra o caminho e pergunta antes.
- **Cole textos grandes sem encher o campo.** Mais de 2.000 caracteres viram um anexo, e o campo agora cresce com o que você escreve. Shift+Enter pula linha.
- **Conversa ao vivo com o Google, opcional e desligada por padrão.** Você fala e interrompe como em uma ligação. Precisa da sua chave do Gemini, e a sua voz vai para o Google só durante a conversa, com aviso na tela e limite de tempo por dia. Testada no Windows com uma chave gratuita.
- **Voz do Google, opcional.** Um bloco só para o Google na aba Voz: a chave, a conversa ao vivo e 30 vozes para ele falar. O texto do que ele fala vai para o Google. Se a cota acabar, a voz do PC continua. As 30 vozes ainda não foram testadas com o Google de verdade.
- **Entende o seu jeito de pedir.** "Abre aí o Discord pra gente, por favor" abre o Discord. Se o nome sair errado, ele sugere o mais parecido.
- **ChatGPT com a sua conta.** Pelo Codex, sem chave de API, gastando do limite do seu plano.
- **Modo autônomo.** Ligado, ele faz o pedido inteiro sem pedir autorização a cada passo. Ainda pergunta antes de apagar e do que é sério. O raio no alto da tela mostra e desliga.
- **Rotinas.** "Quando eu falar modo live, abre o OBS e o Discord" vira um pedido só. Também com horário, como "todo dia às 8".
- **Muda de forma.** Galáxia, DNA, coração, cristal, cubo, olho, gato, robô, foguete e fantasma. Peça outra coisa, como "vira um dragão", e ele mesmo se desenha e guarda.
- **Mutar o microfone.** Um clique no alto da tela, Ctrl+Shift+M, a bandeja ou "muta o microfone". Os outros ajustes de escuta ficam como estavam.
- **Vozes com nomes diferentes.** As três "Homem calmo" agora são firme, profundo e suave.

## 0.2.3

Primeira versão com instalador para baixar.

- **Aplicativo de verdade.** Janela própria, ícone na bandeja e atalho Ctrl+Alt+M, sem terminal e sem navegador.
- **Vozes embutidas.** Dez vozes leves e, no Windows, vozes de estúdio opcionais. Todas têm prévia antes de baixar.
- **Conversa natural.** Ele para quando você fala, ignora tosse e "ahã", e espera você terminar a frase.
- **O nome vale de vários jeitos.** "Menóli", "Menôli" e parecidos também chamam. Se um escapar, "Eu chamei você" ensina.
- **Muda falando.** Voz, tom, volume, velocidade, nome, cor, microfone, IA e modelo. "Volta como estava" desfaz.
- **Voz na hora.** A voz escolhida fica carregada e responde sem espera. OBS, editor de vídeo, render e jogo em tela cheia têm preferência na placa de vídeo.
- **Microfone no mudo.** Se o aparelho não mandar som nenhum, a tela avisa.
- **Qualquer modelo de cada IA.** A lista mostra todos os que a sua conta oferece.
- **Opcionais, desligados de fábrica:** só a minha voz, atender sem falar o nome, modo direto e modo sem censura com modelo local.

O instalador não tem assinatura digital, então o Windows e o macOS avisam ao abrir. Só o Windows 11 foi testado por uma pessoa. No macOS e no Linux, o pacote é montado e aberto por testes automáticos.
