#!/usr/bin/env bash
# Liga um celular simulado no GitHub Actions. Uso: emulador.sh <versão da API> [quem desenha a tela]
set -euo pipefail
api="$1"
gpu="${2:-swiftshader_indirect}"
imagem="system-images;android-$api;google_apis;x86_64"
ferramentas="$ANDROID_HOME/cmdline-tools/latest/bin"
adb="$ANDROID_HOME/platform-tools/adb"
# Sem isto, quem cria o celular e quem liga procuram em pastas diferentes.
export ANDROID_AVD_HOME="$HOME/.android/avd"
mkdir -p "$ANDROID_AVD_HOME"

# O usuário do teste precisa alcançar a aceleração da máquina.
echo 'KERNEL=="kvm", GROUP="kvm", MODE="0666", OPTIONS+="static_node=kvm"' | sudo tee /etc/udev/rules.d/99-kvm.rules >/dev/null
sudo udevadm control --reload-rules
sudo udevadm trigger --name-match=kvm

# O download do Google às vezes corta no meio, e o sdkmanager não avisa: sem a pasta, tenta de novo.
for vez in 1 2 3; do
  yes 2>/dev/null | "$ferramentas/sdkmanager" --install platform-tools emulator "$imagem" >/dev/null || true
  [ -f "$ANDROID_HOME/${imagem//;//}/package.xml" ] && break
  echo "A imagem do Android não chegou inteira (tentativa $vez)."; sleep 10
done
echo no | "$ferramentas/avdmanager" create avd --force --name menoli --package "$imagem" --device pixel_7 >/dev/null
# O fim dele fica anotado: um emulador que cai sozinho parece um celular mudo.
nohup bash -c '"$@"; echo "O emulador saiu com $?."' _ "$ANDROID_HOME/emulator/emulator" -avd menoli -no-window -no-audio -no-boot-anim -no-snapshot -no-metrics -gpu "$gpu" -camera-back none -camera-front none -memory 4096 >/tmp/emulador.log 2>&1 &
emulador=$!

ligado() { [ "$(timeout 20 "$adb" shell getprop sys.boot_completed 2>/dev/null | tr -d '\r')" = 1 ]; }

# Ligado e já com quem instala os aplicativos: ele demora mais do que o aviso de que o Android começou.
pronto() { ligado && timeout 20 "$adb" shell service check package 2>/dev/null | grep -q ': found'; }

# A máquina do GitHub é lenta para desenhar a tela, e em 5 segundos o Android já diz que o aplicativo travou.
# O aviso cobre a tela no meio do teste. Este número multiplica a espera do sistema, que só o lê ao começar.
# Virar root derruba a conversa com o celular, às vezes no meio do comando: por isso ele tenta de novo, e o número só
# entra com o sistema já parado. Com o número lá, falta só ligar.
com_paciencia() {
  "$adb" root >/dev/null 2>&1 || true
  for _ in 1 2 3 4 5; do
    sleep 3
    timeout 30 "$adb" wait-for-device || continue
    timeout 60 "$adb" shell '[ "$(getprop ro.hw_timeout_multiplier)" = 10 ] || { setprop sys.boot_completed 0; stop; setprop ro.hw_timeout_multiplier 10; }; start' && break
  done
  esperar_pronto
  echo "Paciência do sistema: $("$adb" shell getprop ro.hw_timeout_multiplier | tr -d '\r') vezes."
  "$adb" unroot >/dev/null 2>&1 || true
  sleep 3
  timeout 30 "$adb" wait-for-device || true
  sleep 10
  esperar_pronto
}
esperar_pronto() {
  for _ in $(seq 1 90); do
    pronto && return 0
    sleep 2
  done
  echo "O Android não voltou a ligar."
  tail -50 /tmp/emulador.log
  exit 1
}

for _ in $(seq 1 150); do
  if ligado; then
    echo "Celular simulado ligado."
    sleep 8
    com_paciencia
    exit 0
  fi
  kill -0 "$emulador" 2>/dev/null || break
  sleep 2
done
tail -50 /tmp/emulador.log
exit 1
