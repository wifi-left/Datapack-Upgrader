#!/bin/sh
set -e

OUT="./build/web"
rm -rf "$OUT"
mkdir -p "$OUT/public"

cp -R "./src" "$OUT/src"
cp "./package.json" "$OUT/package.json"
cp -R "./tools" "$OUT/tools"
cp -R "./web/." "$OUT/"
cp "$OUT/index.html" "$OUT/public/index.html"
cp "$OUT/styles.css" "$OUT/public/styles.css"
cp "./node_modules/codemirror/lib/codemirror.css" "$OUT/public/codemirror.css"
cp "./favicon.ico" "$OUT/public/favicon.ico"

if [ -x "./node_modules/.bin/browserify" ]; then
  ./node_modules/.bin/browserify "$OUT/index.js" -o "$OUT/public/index.js"
else
  npx -y browserify "$OUT/index.js" -o "$OUT/public/index.js"
fi
echo Build Over. Output: ./build/web/public
