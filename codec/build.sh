#!/bin/bash
# Emscripten 3.1.69. Build a scalar single-thread worker for WebKit on Monterey.
set -eu
cd "$(dirname "$0")/.."
export BASE="$PWD/dist/codec-build"
export PKG_CONFIG_LIBDIR="$BASE/fflib/lib/pkgconfig"
bash codec/fetch-sources.sh
(
cd "$BASE"
mkdir -p x264
tar -xzf x264.tar.gz --strip-components=1 -C x264
tar xf ffmpeg-7.1.3.tar.xz
cd x264
CC=emcc AR=emar RANLIB=emranlib ./configure --prefix="$BASE/fflib" --host=i686-linux \
  --enable-static --disable-cli --disable-asm --disable-opencl --disable-thread \
  --disable-interlaced --bit-depth=8 --chroma-format=420 --extra-cflags='-O2'
make -j2 install-lib-static
cd ..
cd ffmpeg-7.1.3
./configure --prefix="$BASE/fflib" --target-os=none --arch=wasm32 --enable-cross-compile --disable-asm \
  --disable-stripping --disable-programs --disable-doc --disable-debug --disable-runtime-cpudetect --disable-autodetect \
  --nm=emnm --ar=emar --ranlib=emranlib --cc=emcc --cxx=em++ --objcc=emcc --dep-cc=emcc \
  --extra-cflags="-I$BASE/fflib/include -O2" --extra-ldflags="-L$BASE/fflib/lib" \
  --disable-pthreads --disable-w32threads --disable-os2threads --enable-gpl --enable-libx264 --disable-network --disable-everything --disable-avdevice --disable-avfilter --disable-postproc \
  --enable-protocol=file --enable-encoder=mpeg4,libx264,aac \
  --enable-decoder=mpeg4,h264,hevc,vp8,vp9,mjpeg,aac,opus,mp3,pcm_s16le,pcm_s16be,pcm_s24le,pcm_f32le \
  --enable-demuxer=mov,matroska,avi --enable-muxer=mp4 \
  --enable-parser=h264,hevc,mpeg4video,aac,vp9,opus,mpegaudio \
  --enable-bsf=aac_adtstoasc --disable-iconv --disable-lzma --disable-zlib --pkg-config=pkg-config --pkg-config-flags=--static
make -j2 install-libs install-headers
)
bash codec/link.sh
