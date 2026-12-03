#!/bin/sh
# Everything a SlippWii Launcher release is, from a clean checkout:
#   1. the checks: lint, types, every test (the simulated Wii's end-to-end ones included)
#   2. the SlippWii release it carries, fetched and checked (the maintainer's signature)
#   3. the installers: this machine's (Mac: .dmg), and Windows (.exe) + Linux (.AppImage) in Docker
# Output in release/build/. Nothing is published.
set -e
cd "$(dirname "$0")/.."
echo "== checks"
npx eslint --quiet src
npx tsc -p tsconfig.typecheck.json --noEmit
ELECTRON_RUN_AS_NODE=true npx electron ./node_modules/vitest/vitest.mjs --run
echo "== SlippWii release"
npm run fetch:slippwii
echo "== installers"
npm run build
case "$(uname)" in
  Darwin)
    npx electron-builder build --mac --publish never
    # (building the other chip's app swaps the native modules: back to this Mac's, for its tests)
    npx electron-builder install-app-deps --arch "$(uname -m | sed 's/x86_64/x64/')"
    ;;
esac
if command -v docker >/dev/null 2>&1; then
  docker build -f docker/Dockerfile.installers --build-arg COMMIT_HASH="$(git rev-parse --short HEAD)" -t slippwii-launcher-build .
  docker run --rm -v "$PWD/release/build:/project/release/build" slippwii-launcher-build
else
  echo "(no Docker: Windows and Linux installers skipped)"
fi
ls -la release/build | grep -E "\.(dmg|exe|AppImage|zip|yml)$" || true
