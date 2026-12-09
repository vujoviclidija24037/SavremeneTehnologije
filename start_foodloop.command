#!/bin/bash
cd "$(dirname "$0")"
if ! command -v python3 >/dev/null 2>&1; then
  echo "Python 3 nije pronađen. Instaliraj Python 3 pa pokušaj ponovo."
  read -r -p "Pritisni Enter za izlaz..."
  exit 1
fi
echo "FoodLoop server se pokreće na http://localhost:8000"
open "http://localhost:8000" 2>/dev/null || true
python3 server.py
