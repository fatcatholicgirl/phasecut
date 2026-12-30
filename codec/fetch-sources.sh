#!/bin/bash
# Fetch the exact upstream archives used to build the packet engine.
# The Git checkout does not vendor these tarballs. A binary release should
# ship this script, the checksums below, and either the archives or the
# same public URLs.
set -eu
cd "$(dirname "$0")/.."
BASE="${BASE:-$PWD/dist/codec-build}"
mkdir -p "$BASE"
cd "$BASE"
test -f ffmpeg-7.1.3.tar.xz || curl -fLsS https://ffmpeg.org/releases/ffmpeg-7.1.3.tar.xz -o ffmpeg-7.1.3.tar.xz
test -f x264.tar.gz || curl -fLsS 'https://deb.debian.org/debian/pool/main/x/x264/x264_0.164.3108+git31e19f9.orig.tar.gz' -o x264.tar.gz
shasum -a 256 -c <<'SUMS'
f0bf043299db9e3caacb435a712fc541fbb07df613c4b893e8b77e67baf3adbe  ffmpeg-7.1.3.tar.xz
41606cb8e788a7f8c4514290646d4ba5c7bc68d9e1ccd1a73f446a90546913eb  x264.tar.gz
SUMS
echo "Verified FFmpeg 7.1.3 and x264 31e19f9 sources in $BASE"
