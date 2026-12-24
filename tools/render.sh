#!/bin/bash
# Renders every picture the page needs, as WebP.
#   tools/render.sh <rocks dir> <work dir> [scale] [samples]
# Needs Blender 5. <rocks dir> holds the Poly Haven .blend files named in garden.py.
set -euo pipefail
cd "$(dirname "$0")/.."
rocks=$1 work=$2 scale=${3:-1} samples=${4:-256}
run() { blender -b --factory-startup --python-exit-code 1 --python tools/garden.py -- "$rocks" "$work" "$@" >"$work/log.$$.${4:-}.${2:-}.txt" 2>&1 || { tail -20 "$work/log.$$.${4:-}.${2:-}.txt"; exit 1; }; }
mkdir -p "$work" public/scene
run --mesh --frame wide --theme day
cp "$work/garden.bin" public/scene/
cp "$work/garden.json" src/
# The two camera shapes render side by side.
frame_set() {
  for theme in day night; do
    for plate in sand stones; do
      run --frame $1 --theme $theme --plate $plate --scale "$scale" --samples "$samples"
      cp "$work/$1-$theme-$plate.webp" public/scene/
    done
  done
}
frame_set wide & wide=$!
frame_set tall & tall=$!
wait $wide
wait $tall
du -h public/scene/*
