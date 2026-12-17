#!/usr/bin/env bash
set -euo pipefail

# ArtOffice Linux XDG Desktop & File Association Installer / Uninstaller
ACTION="${1:-install}"
INSTALL_DIR="${2:-$HOME/.local/share/ArtOffice}"
BIN_DIR="$HOME/.local/bin"
APP_DIR="$HOME/.local/share/applications"

if [ "$ACTION" = "uninstall" ]; then
  rm -f "$BIN_DIR/artoffice" "$APP_DIR/artoffice.desktop"
  command -v update-desktop-database >/dev/null 2>&1 && update-desktop-database "$APP_DIR" || true
  echo "[ArtOffice] Desktop integration removed. User documents were preserved."
  exit 0
fi

mkdir -p "$BIN_DIR" "$APP_DIR"
cat > "$BIN_DIR/artoffice" <<EOF
#!/usr/bin/env bash
exec node "$INSTALL_DIR/app/apps/desktop/server/launch.js" "\$@"
EOF
chmod +x "$BIN_DIR/artoffice"
cp "$(dirname "$0")/artoffice.desktop" "$APP_DIR/artoffice.desktop"
command -v update-desktop-database >/dev/null 2>&1 && update-desktop-database "$APP_DIR" || true
echo "[ArtOffice] Installed launcher to $BIN_DIR/artoffice and registered desktop entry."
