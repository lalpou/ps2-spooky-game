#!/usr/bin/env bash
# Builds a bootable PS2 ISO of the game at build/spooky_time.iso.
#
# Usage: ./build-iso.sh
#
# Works offline: it only needs rsync and python3 (standard library only).
# Nothing is downloaded or installed. The image itself is written by
# tools/make-iso.py.
#
# Disc layout (root of the ISO):
#   SYSTEM.CNF    tells the PS2 which file to boot
#   SPKY_000.01   the AthenaEnv ELF (spooky_time.elf) under the disc name that
#                 SYSTEM.CNF points at
#   athena.ini, main.js, src/, assets/
#
# Booted from disc, AthenaEnv changes directory to the disc root and reads
# athena.ini from there, so the game's relative paths work unchanged.

set -euo pipefail

repo="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
out_dir="$repo/build"
iso="$out_dir/spooky_time.iso"

elf="spooky_time.elf"
# Must match the BOOT2 line in SYSTEM.CNF.
disc_elf="SPKY_000.01"

# Same runtime files as copy-game.sh, minus the ELF (copied under its disc
# name below) plus SYSTEM.CNF.
include=(
  SYSTEM.CNF
  athena.ini
  main.js
  src
  assets
)

if ! command -v python3 >/dev/null 2>&1; then
  echo "python3 not found." >&2
  exit 1
fi

for item in "$elf" "${include[@]}"; do
  if [[ ! -e "$repo/$item" ]]; then
    echo "Missing required file: $item" >&2
    exit 1
  fi
done

if ! grep -q "$disc_elf" "$repo/SYSTEM.CNF"; then
  echo "SYSTEM.CNF does not boot $disc_elf. Update it or this script." >&2
  exit 1
fi

stage="$(mktemp -d)"
trap 'rm -rf "$stage"' EXIT

rsync -rt \
  --exclude '.DS_Store' \
  --exclude '._*' \
  "${include[@]/#/$repo/}" \
  "$stage/"
cp "$repo/$elf" "$stage/$disc_elf"

mkdir -p "$out_dir"

# -I keeps python from loading code out of the current folder.
python3 -I "$repo/tools/make-iso.py" "$stage" "$iso" SPOOKY_TIME

echo "Built $iso ($(du -h "$iso" | cut -f1))"
