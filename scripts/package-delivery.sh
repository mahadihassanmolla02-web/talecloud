#!/usr/bin/env bash
# Build a clean TaleCloud delivery ZIP that runs on a fresh machine.
#
#   ./scripts/package-delivery.sh [output-name]
#
# Excludes node_modules, dist, real .env secrets, server/data (store, sessions,
# uploads) and git metadata, so no credential or user data can leak.
# KEEPS .env.example on purpose: the start scripts copy it to .env on first run.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
NAME="${1:-TaleCloud-Local-$(date +%Y%m%d)}"
OUT_DIR="${ROOT}/delivery"
mkdir -p "$OUT_DIR"
OUT="${OUT_DIR}/${NAME}.zip"
rm -f "$OUT"

cd "$ROOT"

WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

# Stage a clean copy first, so exclusions are exact and no secrets slip through.
mkdir -p "$WORK/TaleCloud"

# GNU tar requires --exclude before the archive operand.
tar \
  --exclude='./node_modules' \
  --exclude='./dist' \
  --exclude='./delivery' \
  --exclude='./.git' \
  --exclude='./.env' \
  --exclude='./.env.local' \
  --exclude='./.env.production' \
  --exclude='./.env.development' \
  --exclude='./.env.backup' \
  --exclude='*.log' \
  --exclude='./server/data' \
  --exclude='*.DS_Store' \
  --exclude='./coverage' \
  --exclude='./.vite' \
  --exclude='./.arena' \
  -cf - . | tar -xf - -C "$WORK/TaleCloud"

STAGE_ROOT="$WORK/TaleCloud"

# Guarantee the .env template ships even if a machine-wide ignore pattern hid it.
[ -f "${STAGE_ROOT}/.env.example" ] || cp "${ROOT}/.env.example" "${STAGE_ROOT}/.env.example"

(cd "$WORK" && zip -r -q "$OUT" TaleCloud)

echo "Created: $OUT"
echo "Size:    $(du -h "$OUT" | cut -f1)"
echo "Files:   $(unzip -Z1 "$OUT" | grep -vc '/$')"
echo
echo "Top level:"
unzip -Z1 "$OUT" | grep -oE "^[^/]+/?" | sort -u | sed 's/^/  /'
echo
echo "Safety checks:"
LIST="$(unzip -Z1 "$OUT")"
FAIL=0
if printf '%s\n' "$LIST" | grep -qxE "TaleCloud/\.env"; then echo "  ERROR: a real .env file is in the archive"; FAIL=1; fi
if printf '%s\n' "$LIST" | grep -q "server/data/"; then echo "  ERROR: server/data present"; FAIL=1; fi
if printf '%s\n' "$LIST" | grep -q "node_modules/"; then echo "  ERROR: node_modules present"; FAIL=1; fi
if printf '%s\n' "$LIST" | grep -qx "TaleCloud/package-lock.json"; then echo "  OK  — package-lock.json included"; else echo "  WARN: package-lock.json missing (npm ci will not work)"; fi
if printf '%s\n' "$LIST" | grep -qx "TaleCloud/\.env\.example"; then echo "  OK  — .env.example included (first-run setup)"; else echo "  ERROR: .env.example missing"; FAIL=1; fi
[ "$FAIL" -eq 0 ] && echo "  OK  — no .env secrets, no server/data, no node_modules"
exit "$FAIL"
