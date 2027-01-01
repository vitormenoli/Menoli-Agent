#!/usr/bin/env bash
# Instala o Menoli em um servidor Linux, com um comando só:
#
#   curl -fsSL https://raw.githubusercontent.com/vitormenoli/Menoli-Agent/main/nuvem/instalar.sh | sudo bash
#
# Ele confere o servidor, instala o Docker se faltar, abre o Menoli e mostra o endereço com um código.
# Para responder as perguntas antes: MENOLI_ENDERECO=ia.meusite.com.br
set -euo pipefail

REPO=vitormenoli/Menoli-Agent
VERSAO=${MENOLI_VERSAO:-main}
ORIGEM=${MENOLI_ORIGEM:-https://raw.githubusercontent.com/$REPO/$VERSAO}
CODIGO=${MENOLI_CODIGO:-https://codeload.github.com/$REPO/tar.gz/$VERSAO}
PRONTA=${MENOLI_PRONTA:-ghcr.io/vitormenoli/menoli-agent:latest}
AQUI=menoli-agent:local
PASTA=${MENOLI_PASTA:-/opt/menoli}
ATUALIZANDO=${MENOLI_ATUALIZANDO:-}

diz() { printf '  %s\n' "$*"; }
passo() { printf '\n\033[1m%s\033[0m\n' "$*"; }
falhou() { printf '\n\033[31mParei aqui.\033[0m %s\n\n' "$*" >&2; exit 1; }
# Com "curl | bash" a entrada é o próprio instalador, então o teclado vem do terminal.
tem_gente() { { true </dev/tty; } 2>/dev/null; }
pergunta() { local r=''; if tem_gente; then read -rp "  $1 " r </dev/tty || true; fi; printf '%s' "$r"; }
do_env() { [[ -f $PASTA/.env ]] && sed -n "s/^$1=//p" "$PASTA/.env" | tail -n 1 || true; }
eh_ip() { [[ $1 =~ ^([0-9]{1,3}\.){3}[0-9]{1,3}$ ]]; }
eh_de_casa() { [[ $1 =~ ^(10\.|127\.|192\.168\.|169\.254\.|172\.(1[6-9]|2[0-9]|3[01])\.|100\.(6[4-9]|[7-9][0-9]|1[01][0-9]|12[0-7])\.) ]]; }

conferir_servidor() {
  passo 'Conferindo o servidor'
  [[ $(uname -s) == Linux ]] || falhou 'Isto é para um servidor Linux. No Windows e no Mac, use o aplicativo: https://vitormenoli.github.io/Menoli-Agent/'
  [[ $EUID -eq 0 ]] || falhou 'Rode de novo com sudo antes do bash: curl ... | sudo bash'
  case $(uname -m) in x86_64 | aarch64 | arm64) ;; *) falhou "O processador deste servidor ($(uname -m)) ainda não serve. Precisa ser de 64 bits." ;; esac
  command -v curl >/dev/null || falhou 'Falta o curl. Instale com: apt-get install -y curl'
  MEMORIA=$(awk '/^MemTotal/ { print int($2 / 1024) }' /proc/meminfo)
  local livre; mkdir -p "$PASTA"; chmod 700 "$PASTA"; livre=$(df -Pm "$PASTA" | awk 'NR==2 { print $4 }')
  diz "$MEMORIA MB de memória e $((livre / 1024)) GB livres no disco."
  ((MEMORIA >= 450)) || falhou 'Com menos de 512 MB de memória ele não abre bem.'
  ((MEMORIA >= 1900)) || diz 'Dá para conversar e usar rotinas. Para rodar projetos e agentes juntos, 2 GB ou mais ficam melhores.'
  ((livre >= 4096)) || [[ -n $ATUALIZANDO ]] || falhou 'Ele precisa de uns 4 GB livres no disco.'
}

instalar_docker() {
  if ! command -v docker >/dev/null; then
    passo 'Instalando o Docker, pelo instalador oficial'
    local i; i=$(mktemp)
    if ! { curl -fsSL https://get.docker.com -o "$i" && sh "$i"; } >"$PASTA/docker.log" 2>&1; then falhou "O Docker não instalou. O motivo está em $PASTA/docker.log"; fi
    rm -f "$i"
  fi
  docker info >/dev/null 2>&1 || { systemctl enable --now docker >/dev/null 2>&1 || true; sleep 2; docker info >/dev/null 2>&1 || falhou 'O Docker está instalado, mas não está rodando. Tente: systemctl start docker'; }
  docker compose version >/dev/null 2>&1 || falhou 'Este Docker não tem o "docker compose". Instale o pacote docker-compose-plugin e rode de novo.'
  # O compose.yml traz a configuração do https dentro dele, e isso pede a 2.23.1.
  local v; v=$(docker compose version --short | tr -d v); [[ $(printf '2.23.1\n%s\n' "$v" | sort -V | head -n 1) == 2.23.1 ]] || falhou "O docker compose é antigo ($v). Atualize o Docker para a 2.23.1 ou mais nova."
}

descobrir_ip() {
  IP=$(ip -4 route get 1.1.1.1 2>/dev/null | sed -n 's/.* src \([0-9.]*\).*/\1/p' | head -n 1 || true)
  # Na Oracle, na Amazon e no Google, o servidor só conhece o IP de dentro.
  if [[ -z $IP ]] || eh_de_casa "$IP"; then
    local fora; fora=$(curl -4fsS --max-time 8 https://checkip.amazonaws.com 2>/dev/null | tr -d '[:space:]' || true)
    if eh_ip "$fora"; then IP=$fora; fi
  fi
}
# Com MENOLI_OUVE, só conta quem está no mesmo endereço ou em todos.
porta_ocupada() {
  ss -Hltn "sport = :$1" 2>/dev/null | awk -v ouve="$OUVE" '{ sub(/:[0-9]+$/, "", $4); if (!NF) next; if (ouve == "" || $4 == ouve || $4 ~ /^(\*|0\.0\.0\.0|\[::\])$/) achou = 1 } END { exit !achou }'
}

escolher_endereco() {
  passo 'O endereço'
  ENDERECO=${MENOLI_ENDERECO:-$(do_env MENOLI_ENDERECO)}
  MODO=$(do_env MENOLI_MODO)
  OUVE=${MENOLI_OUVE:-$(do_env MENOLI_OUVE)}
  [[ -z $OUVE ]] || eh_ip "$OUVE" || falhou "MENOLI_OUVE precisa ser um IP deste servidor, e veio \"$OUVE\"."
  descobrir_ip
  if [[ -z $MODO ]]; then
    if [[ -n $(docker ps -q --filter 'name=^coolify-proxy$') ]]; then MODO=coolify
    elif porta_ocupada 443 || porta_ocupada 80; then MODO=atras
    else MODO=sozinho; fi
  fi
  [[ $MODO == coolify ]] && diz 'Achei o Coolify neste servidor. O https fica com ele, e os seus sites continuam iguais.'
  [[ $MODO == atras ]] && diz 'As portas 80 e 443 já são de outro programa, então o https fica com ele.'
  if [[ -z $ENDERECO ]]; then
    diz 'Se você tem um domínio, crie antes um registro A dele apontando para este servidor.'
    if [[ $MODO == sozinho && -n $IP ]]; then
      diz "Sem domínio também funciona: o endereço fica https://$IP"
      ENDERECO=$(pergunta 'Domínio, ou Enter para usar o IP:')
    else ENDERECO=$(pergunta 'Domínio, como ia.meusite.com.br:'); fi
  fi
  ENDERECO=$(printf '%s' "$ENDERECO" | tr '[:upper:]' '[:lower:]' | sed -E 's#^https?://##; s#/.*$##; s/[[:space:]]//g')
  if [[ -z $ENDERECO ]]; then
    [[ -n $IP ]] || falhou 'Não descobri o IP deste servidor. Rode de novo com MENOLI_ENDERECO=seu.dominio antes do bash.'
    # O certificado do IP precisa das portas 80 e 443 livres. Atrás de outro programa, um nome que já aponta para o IP resolve.
    if [[ $MODO == sozinho ]]; then ENDERECO=$IP; else ENDERECO=menoli.${IP//./-}.sslip.io; diz "Sem domínio, vou usar $ENDERECO, um nome gratuito que aponta para o seu IP."; fi
  fi
  eh_ip "$ENDERECO" || [[ $ENDERECO == localhost || $ENDERECO =~ ^([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z][a-z0-9-]*[a-z0-9]$ ]] || falhou "\"$ENDERECO\" não parece um domínio."
  if [[ $MODO != sozinho ]] && eh_ip "$ENDERECO"; then falhou 'Com as portas 80 e 443 ocupadas, ele precisa de um domínio, e não do IP.'; fi
  if ! eh_ip "$ENDERECO" && [[ $ENDERECO != localhost ]]; then
    local aponta; aponta=$(getent ahostsv4 "$ENDERECO" 2>/dev/null | awk 'NR==1 { print $1 }' || true)
    if [[ -z $aponta ]]; then diz "Atenção: $ENDERECO ainda não aponta para lugar nenhum. O https só abre depois que o registro valer."
    elif [[ -n $IP && $aponta != "$IP" ]]; then diz "Atenção: $ENDERECO aponta para $aponta, e este servidor é $IP. Se não for a Cloudflare na frente, corrija o registro."; fi
  fi
  CADDY=dominio; if eh_ip "$ENDERECO" && ! eh_de_casa "$ENDERECO"; then CADDY=ip; fi
  diz "Vai abrir em https://$ENDERECO"
}

escrever_arquivos() {
  local novo a; novo=$(mktemp -d "$PASTA/.novo.XXXXXX")
  for a in compose.yml coolify.yml atras.yml menoli; do curl -fsSL "$ORIGEM/nuvem/$a" -o "$novo/$a" || { rm -rf "$novo"; falhou "Não consegui baixar $a. Confira a internet do servidor."; }; done
  install -m 755 "$novo/menoli" /usr/local/bin/menoli
  rm "$novo/menoli"; chmod 600 "$novo"/*; mv "$novo"/* "$PASTA/"; rmdir "$novo"
  local fuso arquivos perfil=''; fuso=${MENOLI_FUSO:-$(do_env MENOLI_FUSO)}
  if [[ -z $fuso ]]; then
    fuso=$(timedatectl show -p Timezone --value 2>/dev/null || cat /etc/timezone 2>/dev/null || true)
    # Servidor alugado quase sempre vem na hora de Londres, e um lembrete sairia na hora errada.
    [[ -z $fuso || $fuso =~ ^(Etc/)?(UTC|GMT|Universal|Zulu)$ ]] && fuso=America/Sao_Paulo
  fi
  case $MODO in coolify) arquivos=compose.yml:coolify.yml ;; atras) arquivos=compose.yml:atras.yml ;; *) arquivos=compose.yml; perfil=https ;; esac
  local imagem memoria; imagem=$(do_env MENOLI_IMAGEM); memoria=${MENOLI_MEMORIA:-$(do_env MENOLI_MEMORIA)}
  umask 077
  {
    echo "MENOLI_ENDERECO=$ENDERECO"; echo "MENOLI_MODO=$MODO"; echo "MENOLI_CADDY=$CADDY"; echo "MENOLI_FUSO=$fuso"
    echo "MENOLI_IMAGEM=${imagem:-$PRONTA}"; echo "MENOLI_MEMORIA=${memoria:-0}"; echo "MENOLI_OUVE=$OUVE"; echo "MENOLI_VERSAO=$VERSAO"
    echo "COMPOSE_FILE=$arquivos"; echo "COMPOSE_PROFILES=$perfil"
  } >"$PASTA/.env.novo"
  mv "$PASTA/.env.novo" "$PASTA/.env"
  diz "Os lembretes seguem a hora de $fuso."
}
por_imagem() { sed -i "s#^MENOLI_IMAGEM=.*#MENOLI_IMAGEM=$1#" "$PASTA/.env"; }

trazer_imagem() {
  passo 'Trazendo o Menoli'
  local antes; antes=$(do_env MENOLI_IMAGEM)
  # A de agora fica guardada com outro nome: se a nova não abrir, ela volta.
  docker image inspect "$antes" >/dev/null 2>&1 && docker tag "$antes" menoli-agent:anterior
  if docker pull -q "$PRONTA" >/dev/null 2>&1; then por_imagem "$PRONTA"; diz 'Baixei a versão pronta.'; return; fi
  diz 'Vou montar aqui mesmo, a partir do código. Leva de 3 a 10 minutos.'
  local troca='' fonte; fonte=$(mktemp -d "$PASTA/.fonte.XXXXXX")
  # Montar pede mais memória do que usar. A memória de troca sai no fim.
  if ((MEMORIA + $(awk '/^SwapFree/ { print int($2 / 1024) }' /proc/meminfo) < 3000)) && (($(df -Pm "$PASTA" | awk 'NR==2 { print $4 }') > 8000)); then
    troca=$PASTA/.troca
    if { fallocate -l 3G "$troca" || dd if=/dev/zero of="$troca" bs=1M count=3072 status=none; } 2>/dev/null && chmod 600 "$troca" && mkswap "$troca" >/dev/null 2>&1 && swapon "$troca" 2>/dev/null; then diz 'Emprestei 3 GB do disco como memória, só enquanto monto.'; else rm -f "$troca"; troca=''; fi
  fi
  local certo=1 extra; read -ra extra <<<"${MENOLI_DOCKER_BUILD:-}"
  { curl -fsSL "$CODIGO" | tar -xz -C "$fonte" --strip-components=1 && docker build "${extra[@]}" -f "$fonte/nuvem/Dockerfile" -t "$AQUI" "$fonte"; } >"$PASTA/montar.log" 2>&1 || certo=0
  rm -rf "$fonte"; [[ -n $troca ]] && { swapoff "$troca"; rm -f "$troca"; }
  ((certo)) || falhou "Não consegui montar. O motivo está no fim de $PASTA/montar.log"
  docker builder prune -f >/dev/null 2>&1 || true
  por_imagem "$AQUI"; diz 'Montei.'
}

abriu() {
  local i
  for ((i = 0; i < ${MENOLI_ESPERA:-90}; i += 3)); do
    docker compose exec -T porta node -e "require('http').get({socketPath:'/ponte/menoli.sock',path:'/'},r=>process.exit(r.statusCode<500?0:1)).on('error',()=>process.exit(1))" >/dev/null 2>&1 && return 0
    sleep 3
  done
  return 1
}
ligar() {
  passo 'Abrindo'
  cd "$PASTA"
  docker compose up -d --remove-orphans >"$PASTA/ligar.log" 2>&1 || falhou "Ele não abriu. O motivo está em $PASTA/ligar.log"
  if abriu; then docker image rm menoli-agent:anterior >/dev/null 2>&1 || true; diz 'Está no ar.'; return; fi
  if docker image inspect menoli-agent:anterior >/dev/null 2>&1; then
    diz 'A versão nova não abriu. Voltando para a anterior.'
    docker tag menoli-agent:anterior "$AQUI"; por_imagem "$AQUI"
    docker compose up -d >/dev/null 2>&1
    if abriu; then falhou 'A versão anterior voltou, e nada se perdeu. Tente atualizar outro dia.'; fi
  fi
  falhou 'Ele não abriu. Veja o motivo com: sudo menoli registro'
}

conferir_https() {
  [[ $MODO == atras ]] && return 0
  if [[ $ENDERECO == localhost ]] || eh_de_casa "$ENDERECO"; then diz 'Este endereço só existe na sua rede, então o navegador vai avisar que não conhece o certificado. É o seu servidor: pode continuar.'; return 0; fi
  local i
  for ((i = 0; i < ${MENOLI_ESPERA_HTTPS:-90}; i += 5)); do
    # De dentro do servidor, para não depender de o roteador deixar sair e voltar.
    curl -fsS --max-time 4 --resolve "$ENDERECO:443:${OUVE:-127.0.0.1}" "https://$ENDERECO/porta/saude" >/dev/null 2>&1 && { diz 'O https está valendo.'; return 0; }
    sleep 5
  done
  diz 'O certificado do https ainda não saiu. Quase sempre é um destes:'
  diz '1. As portas 80 e 443 estão fechadas no painel de quem aluga o servidor (na Oracle: Security List, regras de entrada para TCP 80 e 443).'
  eh_ip "$ENDERECO" || diz "2. $ENDERECO ainda não aponta para ${IP:-este servidor}."
  diz 'Ele continua tentando sozinho. Depois de acertar, espere um minuto e abra o endereço.'
  diz 'Para ver o motivo:   sudo menoli registro https'
}

mostrar_fim() {
  if [[ $MODO == atras ]]; then
    printf '\n'; diz "Falta uma coisa: o seu Nginx, Apache ou Caddy precisa mandar $ENDERECO para http://127.0.0.1:4721"
    diz 'No Nginx, dentro do "server" que já tem o https:'
    cat <<'FIM'

    location / {
      proxy_pass http://127.0.0.1:4721;
      proxy_http_version 1.1;
      proxy_set_header Host $host;
      proxy_set_header X-Forwarded-Proto https;
      proxy_set_header X-Forwarded-For $remote_addr;
      proxy_set_header Upgrade $http_upgrade;
      proxy_set_header Connection "upgrade";
      proxy_read_timeout 1h;
      client_max_body_size 500m;
    }
FIM
  fi
  if [[ -n $ATUALIZANDO ]]; then passo 'Pronto'; diz "https://$ENDERECO"; printf '\n'; return; fi
  passo 'Pronto. Abra este endereço no seu computador ou no celular, e crie a sua senha'
  docker compose exec -T porta node dist-servidor/porta.js codigo
  diz 'Para outro código:   sudo menoli codigo'
  diz 'Para ver o resto:    sudo menoli ajuda'
  printf '\n'
}

principal() {
  if [[ -n $ATUALIZANDO ]]; then printf '\n\033[1mMenoli, atualizando\033[0m\n'; else printf '\n\033[1mMenoli no seu servidor\033[0m\n'; fi
  conferir_servidor
  instalar_docker
  escolher_endereco
  escrever_arquivos
  [[ -n ${MENOLI_SO_ENDERECO:-} ]] || trazer_imagem
  ligar
  conferir_https
  mostrar_fim
}
# Nada termina calado: sem isto, um erro não previsto só devolveria o terminal.
set -E; trap 'falhou "Algo que eu não esperava deu errado (linha $LINENO). O que já estava aqui continua no lugar."' ERR
# A última linha é a única que faz algo: se o arquivo chegar cortado, nada acontece.
principal
