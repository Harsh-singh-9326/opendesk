#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
NATIVE_DIR="$ROOT/native-win"
DIST_DIR="$ROOT/dist"
mkdir -p "$DIST_DIR"

echo "[1/2] Compiling native host ArtOffice.exe..."
(
  cd "$NATIVE_DIR"
  x86_64-w64-mingw32-windres resource.rc -O coff -o resource.res
  x86_64-w64-mingw32-g++ -std=c++17 -O2 -s -Wall -Wno-unused-function -Wno-unknown-pragmas -municode -mwindows \
    -Iwebview2 ArtOfficeServer.cpp resource.res \
    -o "$DIST_DIR/ArtOffice.exe" \
    -static-libgcc -static-libstdc++ \
    -lws2_32 -lwinhttp -lbcrypt -lcomdlg32 -lole32 -luuid -lshell32 -ladvapi32 -luser32 -lgdi32
)

build_launcher() {
  local def_macro="$1"
  local app_mode="$2"
  local out_name="$3"
  echo "  -> Compiling $out_name ($def_macro)..."
  (
    cd "$NATIVE_DIR"
    x86_64-w64-mingw32-windres launcher.rc "-D${def_macro}" -O coff -o launcher.res
    x86_64-w64-mingw32-g++ -std=c++17 -Os -s -Wall -municode -mwindows \
      "-DLAUNCH_APP=L\"$app_mode\"" \
      OpenDeskLauncher.cpp launcher.res \
      -o "$DIST_DIR/$out_name" \
      -static-libgcc -static-libstdc++ \
      -lshell32 -ladvapi32 -luser32
    rm -f launcher.res
  )
}

echo "[2/2] Compiling per-app Windows 'Open with' redirector EXEs..."
build_launcher "APP_SUITE" ""     "OpenDesk.exe"
build_launcher "APP_WORD"  "word" "OpenDesk Word.exe"
build_launcher "APP_GRID"  "grid" "OpenDesk Excel.exe"
build_launcher "APP_DECK"  "deck" "OpenDesk Presentation.exe"
build_launcher "APP_PDF"   "pdf"  "OpenDesk PDF.exe"

ls -lh "$DIST_DIR"/*.exe
