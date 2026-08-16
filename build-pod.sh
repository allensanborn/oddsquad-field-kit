#!/usr/bin/env bash
# Bundles the POD signing library into pod-pkg/, so the deployed site keeps
# its no-build-step property. Only needed when pod/src/entry.js changes.
#
# Setup:  cd pod && npm install
set -euo pipefail
cd "$(dirname "$0")/pod"

# `buffer` has to be aliased to the npm package explicitly. Left alone,
# esbuild treats it as a Node builtin and emits an empty module, so
# js-sha256's `require('buffer').Buffer` comes back undefined and the whole
# bundle dies on first use.
npx esbuild src/entry.js \
  --bundle --format=esm --platform=browser --target=es2020 --minify \
  --alias:buffer=buffer \
  --inject:src/buffer-shim.js \
  --outfile=../pod-pkg/oddsquad_pod.js

cd ..
echo "built $(wc -c < pod-pkg/oddsquad_pod.js) bytes raw, $(gzip -c pod-pkg/oddsquad_pod.js | wc -c) bytes gzipped"
