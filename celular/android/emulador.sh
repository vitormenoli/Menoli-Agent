#!/usr/bin/env bash
# Liga um celular simulado no GitHub Actions. Uso: emulador.sh <versão da API> [quem desenha a tela]
set -euo pipefail
api="$1"
gpu="${2:-swiftshader_indirect}"
imagem="system-images;android-$api;google_apis;x86_64"
ferramentas="$ANDROID_HOME/cmdline-tools/latest/bin"
# Sem isto, quem cria o celular e quem liga procuram em pastas diferentes.
export ANDROID_AVD_HOME="$HOME/.android/avd"
mkdir -p "$ANDROID_AVD_HOME"

# O usuário do teste precisa alcançar a aceleração da máquina.
echo 'KERNEL=="kvm", GROUP="kvm", MODE="0666", OPTIONS+="static_node=kvm"' | sudo tee /etc/udev/rules.d/99-kvm.rules >/dev/null
sudo udevadm control --reload-rules
sudo udevadm trigger --name-match=kvm

yes | "$ferramentas/sdkmanager" --install platform-tools emulator "$imagem" >/dev/null || true
echo no | "$ferramentas/avdmanager" create avd --force --name menoli --package "$imagem" --device pixel_7 >/dev/null
# O fim dele fica anotado: um emulador que cai sozinho parece um celular mudo.
nohup bash -c '"$@"; echo "O emulador saiu com $?."' _ "$ANDROID_HOME/emulator/emulator" -avd menoli -no-window -no-audio -no-boot-anim -no-snapshot -no-metrics -gpu "$gpu" -camera-back none -camera-front none -memory 4096 >/tmp/emulador.log 2>&1 &
emulador=$!

for _ in $(seq 1 150); do
  if [ "$("$ANDROID_HOME/platform-tools/adb" shell getprop sys.boot_completed 2>/dev/null | tr -d '\r')" = 1 ]; then
    echo "Celular simulado ligado."
    sleep 8
    exit 0
  fi
  kill -0 "$emulador" 2>/dev/null || break
  sleep 2
done
tail -50 /tmp/emulador.log
exit 1
