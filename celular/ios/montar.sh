#!/usr/bin/env bash
# Monta o Menoli do iPhone em um Mac com o Xcode, sem projeto e sem conta de desenvolvedor.
# Uso: montar.sh simulador | aparelho. Antes: npm run build:celular
#   simulador: saida/simulador/Menoli.app, com a porta de teste ligada.
#   aparelho:  saida/Menoli-<versão>.ipa, sem assinatura. Quem instala assina com a própria conta da Apple.
set -euo pipefail
cd "$(dirname "$0")"
onde="${1:?Diga simulador ou aparelho.}"
pagina=../../dist-celular
[ -f "$pagina/celular.html" ] || { echo "Falta a página. Rode antes: npm run build:celular" >&2; exit 1; }
versao="$(plutil -extract version raw ../../package.json)"
minimo="$(plutil -extract MinimumOSVersion raw Info.plist)"
# Um número que sempre cresce: o iPhone só troca por um maior.
numero="$(echo "${versao%%-*}" | awk -F. '{ print $1 * 1000000 + $2 * 1000 + $3 }')"

if [ "$onde" = simulador ]; then
  sdk=iphonesimulator plataforma=iPhoneSimulator alvo="$(uname -m)-apple-ios$minimo-simulator"
  opcoes=(-Onone -D DEBUG)
else
  sdk=iphoneos plataforma=iPhoneOS alvo="arm64-apple-ios$minimo"
  opcoes=(-O -whole-module-optimization)
fi
app="saida/$onde/Menoli.app"
rm -rf "saida/$onde"
mkdir -p "$app/pagina"

if [ "$onde" = simulador ]; then
  # No simulador ninguém assina: o cofre de chaves lê a permissão de dentro do programa.
  cat > "saida/$onde/direitos.plist" <<'P'
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>application-identifier</key><string>TESTE.com.vitormenoli.menoli</string>
<key>keychain-access-groups</key><array><string>TESTE.com.vitormenoli.menoli</string></array>
</dict></plist>
P
  xcrun derq query -f xml -i "saida/$onde/direitos.plist" -o "saida/$onde/direitos.der" --raw
  for par in "__entitlements direitos.plist" "__ents_der direitos.der"; do
    set -- $par
    opcoes+=(-Xlinker -sectcreate -Xlinker __TEXT -Xlinker "$1" -Xlinker "saida/$onde/$2")
  done
fi
xcrun -sdk "$sdk" swiftc -module-name Menoli -parse-as-library -swift-version 5 -target "$alvo" "${opcoes[@]}" Menoli/*.swift -o "$app/Menoli"

xcrun actool Icones.xcassets --compile "$app" --platform "$sdk" --minimum-deployment-target "$minimo" --target-device iphone --app-icon AppIcon \
  --output-partial-info-plist "saida/$onde/icones.plist" --output-format human-readable-text >/dev/null
cp Info.plist "$app/Info.plist"
/usr/libexec/PlistBuddy -c "Merge saida/$onde/icones.plist" -c "Set :CFBundleShortVersionString ${versao%%-*}" -c "Set :MenoliVersao $versao" -c "Set :CFBundleVersion $numero" \
  -c "Add :CFBundleSupportedPlatforms array" -c "Add :CFBundleSupportedPlatforms:0 string $plataforma" "$app/Info.plist"
plutil -convert binary1 "$app/Info.plist"
printf 'APPL????' > "$app/PkgInfo"
# A mãozinha e as imagens de mostrar vozes não existem aqui.
rsync -a --exclude previas --exclude gravador.js --exclude maozinha.html "$pagina/" "$app/pagina/"

if [ "$onde" = simulador ]; then
  codesign --force --sign - --timestamp=none "$app"
  echo "Pronto: $app"
else
  ipa="$PWD/saida/Menoli-$versao.ipa"
  rm -rf "$ipa" saida/pacote
  mkdir -p saida/pacote/Payload
  cp -R "$app" saida/pacote/Payload/
  (cd saida/pacote && zip -qry "$ipa" Payload)
  rm -rf saida/pacote
  echo "Pronto: $ipa ($(du -h "$ipa" | cut -f1))"
fi
