#!/usr/bin/env bash
# Construit l'installeur Windows de MétréPlan+ (installeur/build/MetrePlanPlus-Setup-<version>.exe).
# Prérequis : Node.js 22, npm, makensis (paquet « nsis »), unzip, curl.
set -euo pipefail
cd "$(dirname "$0")"
RACINE=..
NODE_VERSION="${NODE_VERSION:-22.14.0}"
VERSION="$(node -p "require('$RACINE/package.json').version")"
BUILD=build
APP=$BUILD/app

rm -rf "$APP" && mkdir -p "$APP/serveur" "$BUILD/cache"

echo "1/5 Interface (vite build)"
(cd $RACINE && npx tsc --noEmit -p . && npx vite build)
cp -r $RACINE/dist "$APP/dist"

echo "2/5 Serveur (esbuild, un seul fichier)"
npx --prefix $RACINE esbuild $RACINE/server/index.ts --bundle --platform=node --format=esm --target=node22 \
  --external:pdfjs-dist --outfile="$APP/serveur/server.mjs" --log-level=warning \
  --banner:js="import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);"

echo "3/5 pdf.js pour l'analyse des PDF côté serveur"
PDFJS=$APP/node_modules/pdfjs-dist
mkdir -p "$PDFJS/legacy/build"
cp $RACINE/node_modules/pdfjs-dist/package.json "$PDFJS/"
cp $RACINE/node_modules/pdfjs-dist/legacy/build/pdf.mjs $RACINE/node_modules/pdfjs-dist/legacy/build/pdf.worker.mjs "$PDFJS/legacy/build/"
cp -r $RACINE/node_modules/pdfjs-dist/standard_fonts $RACINE/node_modules/pdfjs-dist/cmaps "$PDFJS/"

echo "4/5 Node.js $NODE_VERSION pour Windows (portable)"
ZIP=$BUILD/cache/node-v$NODE_VERSION-win-x64.zip
[ -f "$ZIP" ] || curl -fsSL -o "$ZIP" "https://nodejs.org/dist/v$NODE_VERSION/node-v$NODE_VERSION-win-x64.zip"
mkdir -p "$APP/node"
unzip -q -j -o "$ZIP" "node-v$NODE_VERSION-win-x64/node.exe" "node-v$NODE_VERSION-win-x64/LICENSE" -d "$APP/node"
cp lanceur.mjs MetrePlanPlus.vbs "$APP/"
printf '{ "type": "module" }\n' > "$APP/package.json"

echo "5/5 Installeur NSIS"
makensis -V2 -DVERSION="$VERSION" metreplan.nsi
ls -lh "$BUILD"/MetrePlanPlus-Setup-*.exe
