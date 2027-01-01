#!/usr/bin/env bash
# Confere o pacote da nuvem de ponta a ponta, com a imagem "menoli:ci" já montada: instala, entra pela porta,
# tenta entrar errado, faz uma cópia, atualiza para uma versão quebrada e remove.
# Precisa de root (ou sudo) e das portas 80, 443, 5000 e 8899 livres. Não rode em um servidor que já tem o Menoli.
set -euo pipefail
cd "$(dirname "$0")/.."
[[ -e /opt/menoli || -e /usr/local/bin/menoli ]] && { echo 'Já existe um Menoli aqui. Não vou mexer nele.'; exit 1; }
SUDO=''; [[ $EUID -eq 0 ]] || SUDO='sudo'
IMAGEM=${MENOLI_CI_IMAGEM:-menoli:ci} PRONTA=localhost:5000/menoli:ci LOJA=${MENOLI_CI_REGISTRO:-registry:2}
SENHA="teste-$RANDOM-$RANDOM-$RANDOM"
LEVA=(env "MENOLI_ORIGEM=http://127.0.0.1:8899" "MENOLI_PRONTA=$PRONTA" MENOLI_ESPERA=60 MENOLI_ESPERA_HTTPS=5)
certo() { printf '\033[32mcerto\033[0m  %s\n' "$*"; }
errado() { printf '\033[31merrado\033[0m %s\n' "$*"; $SUDO sh -c 'cd /opt/menoli && cat ligar.log; docker compose ps -a; docker compose logs --tail 40; docker inspect --format "{{json .State}} {{json .NetworkSettings.Ports}}" menoli-https-1' 2>&1 || true; exit 1; }
igual() { if [[ $2 == "$3" ]]; then certo "$1"; else errado "$1: esperava $3 e veio $2"; fi; }
tem() { if [[ $2 == *"$3"* ]]; then certo "$1"; else tail -n 15 <<<"$2"; errado "$1: faltou \"$3\""; fi; }
pede() { curl -sk --noproxy localhost "$@"; }
status() { pede -o /dev/null -w '%{http_code}' "$@"; }

# Com outro programa na 80 ou na 443, o instalador entra atrás dele, e este teste confere o https próprio.
# A máquina do GitHub às vezes vem com um site no ar: ela é descartável, então ele sai. Em outra máquina, só avisa.
# Outras vezes é a saída de rede do próprio GitHub, em 127.0.0.2:443. Nela ninguém mexe: o teste atende só em 127.0.0.1.
nas_portas() { $SUDO ss -Hltnp '( sport = :80 or sport = :443 )'; }
no_caminho() { nas_portas | awk '$4 !~ /^127\./ || $4 ~ /^127\.0\.0\.1:/'; }
if [[ -n $(nas_portas) && -z $(no_caminho) ]]; then
  echo 'Alguém usa a 80 ou a 443 só em outro endereço daqui de dentro. Vou atender em 127.0.0.1:'; nas_portas
  LEVA+=(MENOLI_OUVE=127.0.0.1)
elif [[ -n $(nas_portas) ]]; then
  echo 'Já tem gente na porta 80 ou 443:'; nas_portas
  [[ -z ${GITHUB_ACTIONS:-} ]] || $SUDO systemctl stop nginx apache2 caddy 2>/dev/null || true
  for _ in {1..20}; do [[ -n $(nas_portas) ]] || break; sleep 1; done
  [[ -z $(nas_portas) ]] || { echo 'E continua lá. Libere as duas portas e rode de novo.'; nas_portas; exit 1; }
fi

python3 -m http.server 8899 --bind 127.0.0.1 >/dev/null 2>&1 & WEB=$!
docker run -d --rm --name menoli-ci-loja -p 127.0.0.1:5000:5000 "$LOJA" >/dev/null
limpar() { kill "$WEB" 2>/dev/null || true; docker rm -f menoli-ci-loja >/dev/null 2>&1 || true; rm -f "${BISCOITO:-}"; }
trap limpar EXIT
for _ in {1..20}; do curl -fs http://127.0.0.1:5000/v2/ >/dev/null && break; sleep 1; done
docker tag "$IMAGEM" "$PRONTA"; docker push -q "$PRONTA" >/dev/null

saida=$(curl -fsSL http://127.0.0.1:8899/nuvem/instalar.sh | $SUDO "${LEVA[@]}" MENOLI_ENDERECO=localhost bash) || { echo "$saida"; errado 'instalar'; }
codigo=$(sed -n 's/.*Código: *\([A-Z0-9-]*\).*/\1/p' <<<"$saida" | head -n 1)
tem 'instalou com um comando e mostrou o código' "$saida" "Código:  ${codigo:-?}"

# O https gera o próprio certificado na primeira vez, e o instalador não espera por um que nenhuma autoridade assina.
for _ in {1..30}; do [[ $(status https://localhost/ || true) == 000 ]] || break; sleep 1; done
igual 'quem não entrou não chega no Menoli' "$(status https://localhost/api/estado)" 401
tem 'a entrada pede a senha' "$(pede https://localhost/)" 'type="password"'
igual 'código errado não cria senha' "$(status -H 'origin: https://localhost' -H 'content-type: application/json' -d "{\"codigo\":\"AAAA-BBBB-CCCC\",\"senha\":\"$SENHA\",\"nome\":\"CI\"}" https://localhost/porta/criar)" 401
BISCOITO=$(mktemp)
igual 'o código certo cria a senha' "$(status -c "$BISCOITO" -H 'origin: https://localhost' -H 'content-type: application/json' -d "{\"codigo\":\"$codigo\",\"senha\":\"$SENHA\",\"nome\":\"CI\"}" https://localhost/porta/criar)" 200
tem 'depois da senha, o Menoli abre' "$(pede -b "$BISCOITO" https://localhost/)" 'id="raiz"'
# A porta fica sozinha na rede: nem o aplicativo nem o /dados aparecem para ela.
igual 'a porta não enxerga a memória' "$($SUDO docker exec menoli-porta-1 sh -c 'find /dados /trabalho -mindepth 1 | wc -l')" 0
igual 'o aplicativo não publica porta nenhuma' "$($SUDO docker port menoli-menoli-1 | wc -l)" 0

igual 'o programa do Estúdio tem do que precisa' "$($SUDO docker exec menoli-menoli-1 sh -c 'ldconfig -p | grep -q libgomp.so.1 && grep -qa GLIBC_2.38 /lib/x86_64-linux-gnu/libc.so.6 && echo sim')" sim
$SUDO docker exec menoli-menoli-1 sh -c 'echo guardado > /trabalho/nota.txt'
$SUDO menoli copia >/dev/null && certo 'fez a cópia'
printf 'FROM %s\nCMD ["node","-e","setInterval(()=>{},1e9)"]\n' "$IMAGEM" | docker build -q -t "$PRONTA" - >/dev/null; docker push -q "$PRONTA" >/dev/null; docker tag "$IMAGEM" "$PRONTA"
if saida=$($SUDO "${LEVA[@]}" MENOLI_ESPERA=15 menoli atualizar 2>&1); then errado 'aceitou uma versão quebrada'; fi
tem 'com uma versão quebrada, a anterior volta' "$saida" 'A versão anterior voltou'
igual 'os arquivos continuam lá' "$($SUDO docker exec menoli-menoli-1 cat /trabalho/nota.txt)" guardado
igual 'e a entrada do aparelho também' "$(status -b "$BISCOITO" https://localhost/)" 200
if $SUDO menoli remover </dev/null >/dev/null 2>&1; then errado 'removeu sem ninguém confirmar'; else certo 'sem ninguém para confirmar, não remove'; fi

# O que este teste criou sai daqui.
$SUDO sh -c 'cd /opt/menoli && docker compose down --volumes' >/dev/null 2>&1
$SUDO rm -rf /opt/menoli /usr/local/bin/menoli
echo; echo 'Tudo certo.'
