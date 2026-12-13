#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
sdk=${ANDROID_HOME:-$PREFIX/var/lib/proot-distro/containers/ubuntu/rootfs/root/android-sdk}
lib=$sdk/build-tools/36.0.0/lib
android=$sdk/platforms/android-36/android.jar
out=$(mktemp -d "$PWD/build.XXXXXXXX")
trap 'rm -rf "$out"' EXIT
mkdir -p "$out"/{classes,dex} "$HOME/.android"
key="$HOME/.android/stationbook-debug.jks"
if [[ ! -f $key ]]; then
    keytool -genkeypair -keystore "$key" -alias stationbook -keyalg RSA -keysize 3072 -validity 10000 -storepass android -keypass android -dname 'CN=StationBook Local Build'
fi
aapt2 compile --dir res -o "$out/resources.zip"
aapt2 link -I "$android" --manifest AndroidManifest.xml -A assets -o "$out/base.apk" "$out/resources.zip"
javac --release 11 -encoding UTF-8 -classpath "$android" -d "$out/classes" src/*.java
jar cf "$out/classes.jar" -C "$out/classes" .
java -cp "$lib/d8.jar" com.android.tools.r8.D8 --lib "$android" --min-api 26 --output "$out/dex" "$out/classes.jar"
zip -jq "$out/base.apk" "$out/dex/classes.dex"
java -jar "$lib/apksigner.jar" sign --ks "$key" --ks-pass pass:android --out "$out/signed.apk" "$out/base.apk"
java -jar "$lib/apksigner.jar" verify --verbose "$out/signed.apk"
mv "$out/signed.apk" StationBook.apk
sha256sum StationBook.apk
