#!/usr/bin/env bash
# OpenDesk Windows Authenticode Signing Script
# Signs ArtOffice.exe, OpenDesk-Setup.exe, and OpenDesk-Offline-Setup.exe using osslsigncode (Linux) or signtool (Windows).
#
# Usage (with a publicly trusted OV/EV code-signing PFX certificate):
#   SIGN_PFX=/path/to/codesign.pfx SIGN_PASS='secret' ./scripts/sign-windows.sh
#
# Recommended zero-cost open-source option:
#   - SignPath Foundation (https://signpath.org) — free Authenticode signing for OSS Apache-2.0 projects via GitHub Actions!
# Recommended low-cost cloud option:
#   - Microsoft Azure Trusted Signing (~$9.99/mo) — see .github/workflows/windows-release-sign.yml

set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
DIST="$ROOT/dist"
TSA_URL="${TSA_URL:-http://timestamp.digicert.com}"

if [ -z "${SIGN_PFX:-}" ] || [ ! -f "$SIGN_PFX" ]; then
  echo "ERROR: Set SIGN_PFX=/path/to/certificate.pfx and SIGN_PASS=<password> to sign binaries."
  echo "For free open-source Authenticode signing (eliminates Windows SmartScreen 'Unknown publisher'), apply at https://signpath.org"
  exit 1
fi

if ! command -v osslsigncode >/dev/null 2>&1; then
  echo "ERROR: osslsigncode not installed. Install with: sudo apt-get install -y osslsigncode"
  exit 1
fi

for target in "$DIST/ArtOffice.exe" "$DIST/OpenDesk-Setup.exe" "$DIST/OpenDesk-Offline-Setup.exe"; do
  if [ -f "$target" ]; then
    echo "Signing $(basename "$target")..."
    tmp="${target}.signed"
    osslsigncode sign \
      -pkcs12 "$SIGN_PFX" \
      -pass "${SIGN_PASS:-}" \
      -n "OpenDesk Suite" \
      -i "https://github.com/Harsh-singh-9326/opendesk" \
      -t "$TSA_URL" \
      -h sha256 \
      -in "$target" \
      -out "$tmp"
    mv -f "$tmp" "$target"
    if [ -n "${SIGN_CAFILE:-}" ] && [ -f "$SIGN_CAFILE" ]; then
      osslsigncode verify -CAfile "$SIGN_CAFILE" -in "$target" | tail -n 5
    else
      osslsigncode verify -in "$target" | tail -n 5
    fi
  fi
done

echo "All OpenDesk Windows binaries signed and verified successfully."
