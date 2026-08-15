#!/usr/bin/env bash
# Builds the iroh-gossip wasm transport into net-pkg/.
#
# Only needed when net/src/lib.rs changes — net-pkg/ is committed so the site
# deploys as static files with no build step.
#
# One-time setup:
#   curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh -s -- -y
#   rustup target add wasm32-unknown-unknown
#   brew install wasm-pack llvm
#
# Homebrew LLVM is not optional. `ring` compiles C, and Apple's bundled clang
# has no WebAssembly target, so it fails with "No available targets are
# compatible with triple wasm32-unknown-unknown".

set -euo pipefail
cd "$(dirname "$0")/net"

# rustup installs here but only wires up PATH for interactive shells.
[ -f "$HOME/.cargo/env" ] && . "$HOME/.cargo/env"

CLANG="${CLANG:-/opt/homebrew/opt/llvm/bin/clang}"
if [ ! -x "$CLANG" ]; then
  echo "error: need a wasm-capable clang at $CLANG (brew install llvm)" >&2
  exit 1
fi

export CC_wasm32_unknown_unknown="$CLANG"
export AR_wasm32_unknown_unknown="$(dirname "$CLANG")/llvm-ar"
# getrandom 0.3 needs to be told to use the browser's crypto API.
export RUSTFLAGS='--cfg getrandom_backend="wasm_js"'

wasm-pack build --target web --release \
  --out-dir ../net-pkg --out-name oddsquad_net

# wasm-pack writes a .gitignore that would keep the build out of the repo,
# but the whole point is to commit it so GitHub Pages needs no build step.
rm -f ../net-pkg/.gitignore

echo
echo "built $(cd .. && wc -c < net-pkg/oddsquad_net_bg.wasm) bytes raw, \
$(cd .. && gzip -c net-pkg/oddsquad_net_bg.wasm | wc -c) bytes gzipped"
