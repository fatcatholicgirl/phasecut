#!/bin/bash
# Emscripten 3.1.69. Build a scalar single-thread worker for WebKit on Monterey.
set -eu
cd "$(dirname "$0")/.."
export BASE="$PWD/dist/codec-build"
export PKG_CONFIG_LIBDIR="$BASE/fflib/lib/pkgconfig"
mkdir -p "$BASE"
(
cd "$BASE"
test -f ffmpeg-7.1.3.tar.xz || curl -fLsS https://ffmpeg.org/releases/ffmpeg-7.1.3.tar.xz -o ffmpeg-7.1.3.tar.xz
test -f x264.tar.gz || curl -fLsS 'https://deb.debian.org/debian/pool/main/x/x264/x264_0.164.3108+git31e19f9.orig.tar.gz' -o x264.tar.gz
shasum -a 256 -c <<'SUMS'
f0bf043299db9e3caacb435a712fc541fbb07df613c4b893e8b77e67baf3adbe  ffmpeg-7.1.3.tar.xz
41606cb8e788a7f8c4514290646d4ba5c7bc68d9e1ccd1a73f446a90546913eb  x264.tar.gz
SUMS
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
