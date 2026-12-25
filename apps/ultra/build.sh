#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
ROOT=$(cd ../.. && pwd)
D="$ROOT/experiments/clockwork-faust/.deps"
if [ ! -x "$D/rust/bin/cargo" ] || [ ! -f "$ROOT/experiments/faust-reference/.deps/faust-2.88.0/architecture/faust/dsp/dsp.h" ] || [ ! -x "$D/cmake-3.31.6-linux-x86_64/bin/cmake" ] || [ ! -f "$D/clockwork-94b67500c96e105491682ec68741b5018560eab7/CMakeLists.txt" ]; then
 bash "$ROOT/experiments/clockwork-faust/setup.sh"
fi
export PATH="$D/cmake-3.31.6-linux-x86_64/bin:$D/rust/bin:$PATH"
export CARGO_HOME="${CARGO_HOME:-$D/cargo}"
live=OFF
if [[ ${1:-} == --with-live ]]; then live=ON; shift; fi
cmake -S . -B build -DCMAKE_BUILD_TYPE=Release \
  -DULTRA_EXTERNAL_DEVICE_EXPERIMENTAL="$live" -DULTRA_ALIVE_NATIVE_TEST="$live"
cmake --build build --target ultra-diagnostic -j "${JOBS:-4}"
if [ "${1:-}" = --native-only ]; then exit 0; fi
export ULTRA_NATIVE_LIB_DIR="$PWD/build"
cargo build --manifest-path src-tauri/Cargo.toml --target-dir "$PWD/src-tauri/target" --release --locked
cargo build --manifest-path ../alive/src-tauri/Cargo.toml --target-dir "$PWD/src-tauri/target" --release --locked
# Keep the old inode intact while a running app still maps it.
NATIVE_INSTALL=$(mktemp src-tauri/target/release/libultra_native.so.XXXXXX)
trap 'rm -f "$NATIVE_INSTALL"' EXIT
cp -p build/libultra_native.so "$NATIVE_INSTALL"
mv -f "$NATIVE_INSTALL" src-tauri/target/release/libultra_native.so
printf '\nRun %s\n' "$PWD/src-tauri/target/release/ultra"
printf 'Run %s\n' "$PWD/src-tauri/target/release/alive"
if [ -z "${CI:-}" ]; then
 python3 "$PWD/install-launcher.py"
fi
