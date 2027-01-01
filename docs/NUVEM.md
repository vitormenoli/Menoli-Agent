# Menoli na nuvem

Em teste: já instala e funciona. Ainda faltam o navegador próprio dele no servidor e a ligação com o seu PC.

O Menoli também roda em um servidor, ligado o dia inteiro. Você fala com ele pelo navegador do computador ou do celular, de qualquer lugar. Os lembretes e as rotinas saem com o seu PC desligado, e um pedido comprido continua com a página fechada.

## No PC ou na nuvem?

| | No seu PC | Na nuvem |
|---|---|---|
| Fica ligado | Enquanto o PC estiver ligado | Sempre |
| Velocidade da IA | Depende do seu hardware, se a IA for local | Depende do provedor da IA que você ligar com a sua chave |
| Arquivos, terminal, projetos e agentes | Os do seu PC | Os do servidor |
| Abrir programas, ver a tela, arrastar janelas | Sim | Não: o servidor não tem tela |
| Voz local, mãozinha, câmera | Sim | Não. No navegador ele usa a voz do próprio navegador |
| Permissões | As suas | As mesmas: ele pede autorização do mesmo jeito |

Dá para ter os dois. A memória de um não passa sozinha para o outro: faça um backup em Configurações, na aba **Memória**, e restaure do outro lado.

## O que o servidor precisa ter

- Linux de 64 bits. Ubuntu 24.04 ou Debian 12 são os mais simples.
- 2 GB de memória para conversar e usar rotinas com folga. Para projetos e agentes juntos, 4 GB ou mais. Parado, ele gasta perto de 100 MB.
- 4 GB livres no disco.
- Para criar imagens no [Estúdio](USAR.md#estúdio), 5 GB de memória e mais 2 GB no disco, só com o modelo mais leve. Para música e efeito, é parecido. Sem placa de vídeo, cada imagem ou som leva vários minutos. Vídeo, na prática, só no PC: ali levaria horas.
- Uma chave de IA (Claude, Gemini, OpenAI, OpenRouter e outras). Servidor comum não tem placa de vídeo, então IA local fica lenta ali.
- Um domínio é melhor, mas não é obrigatório.

## Instalar

Entre no servidor e cole:

```bash
curl -fsSL https://raw.githubusercontent.com/vitormenoli/Menoli-Agent/main/nuvem/instalar.sh | sudo bash
```

O mesmo comando serve em qualquer servidor. Ele:

1. confere a memória, o disco e o processador;
2. instala o Docker, se faltar;
3. pergunta o domínio. Apertando Enter, usa o IP do servidor;
4. abre o Menoli com https e mostra um endereço com um código.

Abra esse endereço e crie a sua senha. O código vale 15 minutos e uma vez só. Depois, coloque a chave da IA em Configurações, na aba **Cérebro**.

O instalador reconhece o que já existe no servidor:

- **Servidor vazio:** ele mesmo cuida do https.
- **Com Coolify:** usa o https do Coolify, sem mexer nos seus sites. Precisa de um domínio, ou ele usa um nome gratuito que aponta para o seu IP.
- **Com Nginx, Apache ou Caddy:** abre só para dentro do servidor e mostra o trecho para colar na configuração deles.

Para ele atender em um endereço só, como o da sua rede privada, coloque `MENOLI_OUVE=` com esse IP antes do `bash`: `| sudo MENOLI_OUVE=100.64.0.5 bash`.

## Na Contabo, e em qualquer VPS paga

1. Ao contratar, escolha Ubuntu 24.04. O plano com 8 GB ou mais sobra para ele.
2. A Contabo manda o IP e o acesso por e-mail.
3. No Windows, abra o Terminal e entre com `ssh root@IP`, trocando `IP` pelo número que chegou. A senha não aparece enquanto você digita.
4. Se quiser um domínio, crie um registro **A** apontando para o IP, como `ia.meusite.com.br`.
5. Cole o comando de instalar.

Vale para Hetzner, DigitalOcean, Hostinger, Vultr e outras. Se o painel delas tiver um firewall, libere as portas TCP 80 e 443.

## De graça, na Oracle

A Oracle tem um plano que não vence, com 2 processadores Arm, 12 GB de memória e 200 GB de disco. Ela pede um cartão para conferir quem você é.

1. Crie a conta e uma máquina **VM.Standard.A1.Flex** com Ubuntu 24.04. Se disser que não há vaga, tente outro horário.
2. Na rede da máquina, em **Security List**, crie regras de entrada para TCP 80 e 443.
3. Entre por SSH e cole o comando de instalar.

A Oracle pode recolher uma máquina gratuita que passa 7 dias quase sem uso de processador, rede e memória. Faça cópias e guarde fora dela. As regras mudam: confira na [página do plano gratuito](https://docs.oracle.com/en-us/iaas/Content/FreeTier/resourceref.htm).

Planos gratuitos que dormem quando ninguém usa, como o da Render, não servem: os lembretes e as rotinas parariam junto.

## Cuidar dele

| Comando | O que faz |
|---|---|
| `sudo menoli codigo` | Mostra um código para entrar em outro aparelho |
| `sudo menoli senha` | Para quem esqueceu a senha: tira todos os aparelhos e deixa criar outra |
| `sudo menoli aparelhos` | Lista quem pode entrar |
| `sudo menoli situacao` | Endereço, memória e disco |
| `sudo menoli atualizar` | Traz a versão nova. Se ela não abrir, a anterior volta sozinha |
| `sudo menoli endereco ia.meusite.com.br` | Troca o endereço |
| `sudo menoli copia` | Guarda memória, arquivos e senha em um arquivo só |
| `sudo menoli restaurar ARQUIVO` | Volta uma cópia. O que estava lá é guardado antes |
| `sudo menoli registro` | Mostra o que aconteceu, para achar um problema |
| `sudo menoli registro https` | O mesmo, só do endereço e do certificado |
| `sudo menoli remover` | Tira o programa, e pergunta se apaga também a memória |

Também dá para perguntar na conversa: "como está o servidor?".

## Arquivos

O que ele cria aparece na conversa com um botão **Baixar**. Pasta baixa como zip. Para mandar um arquivo, arraste para a página ou use o clipe: cabem até 500 MB, e ele guarda em **Recebidos**.

## Segurança

- Ninguém chega no Menoli sem passar por uma porta separada, com senha, limite de tentativas e https. Ela roda em outro contêiner, sem acesso à memória, aos arquivos e às chaves.
- Cada aparelho entra uma vez, e você pode tirar qualquer um em Configurações, na aba **Servidor**.
- Ele trabalha preso na caixa dele: não alcança os outros programas do servidor.
- As chaves de IA ficam no servidor. Quem tem acesso de administrador a ele consegue chegar nelas.
- Um arquivo de cópia tem a memória e as chaves. Guarde em um lugar só seu.

O resto está em [Segurança](../SECURITY.md).
