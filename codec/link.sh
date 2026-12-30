#!/bin/bash
set -eu
cd "$(dirname "$0")/.."
mkdir -p dist
emcc -O2 -I"$BASE/fflib/include" codec/engine.c -L"$BASE/fflib/lib" \
  -lavformat -lavcodec -lswscale -lswresample -lavutil -lx264 \
  -sMODULARIZE=1 -sEXPORT_NAME=PhaseCodec -sENVIRONMENT=worker \
  -sALLOW_MEMORY_GROWTH=1 -sINITIAL_MEMORY=33554432 -sMAXIMUM_MEMORY=1073741824 \
  -sSTACK_SIZE=5242880 -sEXPORTED_FUNCTIONS=_malloc \
  -sEXPORTED_RUNTIME_METHODS=FS,WORKERFS,HEAPU32 -lworkerfs.js \
  --no-entry -o dist/packet-engine.js
