#!/bin/sh
# Prepara y levanta todo el proyecto: ./init.sh
#
# Si no arranca:
# - "Permission denied": chmod +x init.sh
# - "Falta Node.js": instalar la versión 24 desde https://nodejs.org y abrir
#   una terminal nueva.
# Por cualquier otro error, ver TROUBLESHOOTING en scripts/init.mjs.

if ! command -v node >/dev/null 2>&1; then
  echo "ERROR: Falta Node.js. Instalar la versión 24 desde https://nodejs.org" >&2
  exit 1
fi

exec node "$(dirname "$0")/scripts/init.mjs"
