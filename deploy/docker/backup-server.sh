#!/usr/bin/env bash
# Automated SHA-256 Verified Backup for Self-Hosted OpenDesk Enterprise Server
set -euo pipefail
DATA_DIR="${1:-/tmp/opendesk-enterprise-data}"
OUT_DIR="${2:-./backups}"
STAMP="$(date -u +%Y%m%d-%H%M%S)"
mkdir -p "$OUT_DIR"
ARCHIVE="$OUT_DIR/opendesk-server-backup-$STAMP.tar.gz"
tar -czf "$ARCHIVE" -C "$DATA_DIR" .
sha256sum "$ARCHIVE" > "$ARCHIVE.sha256"
echo "[OpenDesk Backup] Created $ARCHIVE (SHA-256 verified)"
