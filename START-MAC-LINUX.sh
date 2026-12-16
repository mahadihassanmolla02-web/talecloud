#!/usr/bin/env bash
# TaleCloud - local dev starter (macOS / Linux)
set -e
cd "$(dirname "$0")"

GREEN='\033[0;32m'; RED='\033[0;31m'; YELLOW='\033[1;33m'; NC='\033[0m'

echo ""
echo " =========================================="
echo "   TaleCloud  -  Local Development Server"
echo " =========================================="
echo ""

# 1. Node check
if ! command -v node >/dev/null 2>&1; then
  echo -e " ${RED}[X]${NC} Node.js pawa jayni. Install korun: https://nodejs.org"
  exit 1
fi
echo -e " ${GREEN}[OK]${NC} Node.js $(node -v) found."

# 2. .env
if [ ! -f ".env" ]; then
  if [ -f ".env.example" ]; then
    cp .env.example .env
    echo -e " ${GREEN}[OK]${NC} .env created from .env.example"
  fi
else
  echo -e " ${GREEN}[OK]${NC} .env already exists."
fi

# 3. deps
if [ ! -d "node_modules" ]; then
  echo ""
  echo -e " ${YELLOW}[..]${NC} Installing packages (first time only, 2-5 min)..."
  echo ""
  npm install
  echo -e " ${GREEN}[OK]${NC} Packages installed."
fi

echo ""
echo " ------------------------------------------"
echo "   Server start hocche..."
echo "   Browser: http://localhost:5173"
echo "   Bondho korte: Ctrl+C"
echo " ------------------------------------------"
echo ""

# open browser (best effort)
( sleep 3; if command -v open >/dev/null 2>&1; then open http://localhost:5173; \
  elif command -v xdg-open >/dev/null 2>&1; then xdg-open http://localhost:5173; fi ) >/dev/null 2>&1 &

npm run dev
