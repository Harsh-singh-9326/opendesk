#!/usr/bin/env bash
# Verified Restore for Self-Hosted OpenDesk Enterprise Server
set -euo pipefail
ARCHIVE="${1:?Usage: restore-server.sh <backup.tar.gz> [target_dir]}"
TARGET_DIR="${2:-/tmp/opendesk-enterprise-data}"
if [ -f "$ARCHIVE.sha256" ]; then
  sha256sum -c "$ARCHIVE.sha256"
fi
mkdir -p "$TARGET_DIR"
tar -xzf "$ARCHIVE" -C "$TARGET_DIR"
echo "[OpenDesk Restore] Restored $ARCHIVE into $TARGET_DIR"
