#!/usr/bin/env bash
set -euo pipefail

root="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
output="$root/downloads"
scratch="$(mktemp -d)"
trap 'rm -rf -- "$scratch"' EXIT

copy_web() {
  mkdir -p "$1"
  cp "$root"/{index.html,style.css,app.js,dusk.webp} "$1/"
  cp -r "$root/sounds" "$1/"
}

case "${1:-}" in
  android)
    : "${ANDROID_JAR:?Set ANDROID_JAR to the Android 35 android.jar}"
    : "${ANDROID_BUILD_TOOLS:?Set ANDROID_BUILD_TOOLS to the Android 35 build tools directory}"
    : "${QUIET_ROOM_KEYSTORE:?Set QUIET_ROOM_KEYSTORE to the Android signing keystore}"
    : "${QUIET_ROOM_KEYSTORE_PASSWORD:?Set QUIET_ROOM_KEYSTORE_PASSWORD}"
    android="$root/packaging/android"
    tools="$ANDROID_BUILD_TOOLS"
    mkdir -p "$scratch"/{classes,dex,assets}
    copy_web "$scratch/assets/web"
    "$tools/aapt2" compile --dir "$android/res" -o "$scratch/resources.zip"
    "$tools/aapt2" link -I "$ANDROID_JAR" --manifest "$android/AndroidManifest.xml" \
      -A "$scratch/assets" -o "$scratch/unsigned.apk" "$scratch/resources.zip"
    if [[ -n ${ECJ_JAR:-} ]]; then
      compiler=(java -jar "$ECJ_JAR")
    else
      compiler=(javac)
    fi
    "${compiler[@]}" -source 8 -target 8 -bootclasspath "$ANDROID_JAR" \
      -d "$scratch/classes" "$android/src/app/quietrooms/MainActivity.java"
    mapfile -t classes < <(find "$scratch/classes" -name '*.class')
    "$tools/d8" --min-api 26 --lib "$ANDROID_JAR" --output "$scratch/dex" "${classes[@]}"
    (cd "$scratch/dex" && zip -q "$scratch/unsigned.apk" classes.dex)
    "$tools/zipalign" -f 4 "$scratch/unsigned.apk" "$scratch/aligned.apk"
    "$tools/apksigner" sign --v4-signing-enabled false --ks "$QUIET_ROOM_KEYSTORE" \
      --ks-key-alias "${QUIET_ROOM_KEY_ALIAS:-quiet-room}" \
      --ks-pass env:QUIET_ROOM_KEYSTORE_PASSWORD --out "$output/quiet-room.apk" "$scratch/aligned.apk"
    "$tools/apksigner" verify "$output/quiet-room.apk"
    ;;
  windows)
    cp "$root"/packaging/windows/{go.mod,go.sum,main.go} "$scratch/"
    copy_web "$scratch/web"
    (cd "$scratch" && CGO_ENABLED=0 GOOS=windows GOARCH=amd64 "${GO_BIN:-go}" \
      build -mod=readonly -buildvcs=false -trimpath -ldflags="-H windowsgui -s -w" -o "$output/quiet-room.exe" .)
    ;;
  *)
    echo "Usage: $0 {android|windows}" >&2
    exit 2
    ;;
esac
