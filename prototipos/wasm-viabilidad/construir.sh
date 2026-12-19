#!/usr/bin/env bash
# Prepara dist/ con todo lo necesario para abrir la prueba en un navegador:
# swipl-wasm, los .pl de la IA y la página. Hace falta Node.js y npm.
set -euo pipefail
cd "$(dirname "$0")"
npm install --no-audit --no-fund
rm -rf dist && mkdir -p dist/prolog
cp node_modules/swipl-wasm/dist/swipl/swipl-bundle.js dist/swipl-bundle.js
cp ../../src/juego.pl ../../src/deduccion.pl ../../src/ia.pl bench.pl dist/prolog/
cp index.html main.js dist/
echo "Listo. Sirve dist/ con:  python3 -m http.server 8000 --directory dist"
