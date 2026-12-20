#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

echo "▶ [1/3] Swift 6 yerel motoru derleniyor (release)..."
cd "$ROOT_DIR/native-swift"
swift build -c release

echo "▶ [2/3] videospro-native ikilisi Tauri kaynaklarına kopyalanıyor..."
mkdir -p "$ROOT_DIR/src-tauri/resources"
cp "$ROOT_DIR/native-swift/.build/release/videospro-native" "$ROOT_DIR/src-tauri/resources/videospro-native"
chmod +x "$ROOT_DIR/src-tauri/resources/videospro-native"

echo "▶ [3/3] Ön yüz bağımlılıkları kuruluyor ve macOS .app / .dmg paketi oluşturuluyor..."
cd "$ROOT_DIR"
npm ci
npm run tauri build

echo "✅ Paketleme tamamlandı:"
ls -lh "$ROOT_DIR/src-tauri/target/release/bundle/dmg/"
