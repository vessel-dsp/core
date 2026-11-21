#!/usr/bin/env bash
# Rebuild the IR convolver as a PLAIN WASM LIBRARY and vendor it into ir-convolver/.
#
# The chain's cabinet/reverb convolution used to be TypeScript (src/nodes/ir-node.ts). All DSP in
# the chain is C++ compiled to WebAssembly so the same arithmetic can run on a portable target, and
# this is that port: the same uniform partitioned convolution, double precision, with the SIMD
# backend Emscripten emits for `-msimd128`.
#
# The exports are C functions with the same shape as the NAM engine's: `ir_createInstance`,
# `ir_setIr`, `ir_setMix`, `ir_setLowCut`, `ir_setHighCut`, `ir_reset`, `ir_process`,
# `ir_destroyInstance`, plus `_malloc`/`_free` so the host can hand the impulse response over.
#
# Requires an activated Emscripten SDK (`source <emsdk>/emsdk_env.sh`).
#
# Usage: scripts/build-ir-convolver.sh [outdir]
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
OUT="${1:-$REPO_ROOT/ir-convolver}"

if ! command -v em++ >/dev/null 2>&1; then
	echo "em++ not found. Install and activate the Emscripten SDK first:" >&2
	echo "  git clone https://github.com/emscripten-core/emsdk && cd emsdk" >&2
	echo "  ./emsdk install latest && ./emsdk activate latest" >&2
	echo "  source ./emsdk_env.sh" >&2
	exit 1
fi

mkdir -p "$OUT"
cd "$OUT"

em++ "$REPO_ROOT/ir-convolver/ir-convolver.cpp" \
	-std=c++20 -O3 -msimd128 -fwasm-exceptions -fvisibility=hidden \
	-sMODULARIZE=1 -sEXPORT_ES6=1 -sEXPORT_NAME=createIrConvolver \
	-sENVIRONMENT=web,worker -sALLOW_MEMORY_GROWTH=1 \
	-sINITIAL_MEMORY=16MB -sMAXIMUM_MEMORY=512MB -sSTACK_SIZE=1MB \
	-sINCOMING_MODULE_JS_API=wasmBinary,locateFile,instantiateWasm,onRuntimeInitialized,print,printErr \
	-sEXPORTED_FUNCTIONS=_malloc,_free,_ir_createInstance,_ir_destroyInstance,_ir_setIr,_ir_setMix,_ir_setLowCut,_ir_setHighCut,_ir_reset,_ir_process \
	-sEXPORTED_RUNTIME_METHODS=HEAPF64 \
	-sFILESYSTEM=0 -sDYNAMIC_EXECUTION=0 --no-entry \
	-o "$OUT/ir-convolver.js"

chmod 644 "$OUT/ir-convolver.js" "$OUT/ir-convolver.wasm"
echo
echo "Built into ir-convolver/:"
ls -la "$OUT/ir-convolver.js" "$OUT/ir-convolver.wasm"
