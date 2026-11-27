#!/bin/sh
# dev/golden.sh <dir> [<baseline dir>]: every case's output into <dir> with Math.random seeded; with a baseline, diff it
cd "$(dirname "$0")/.."
mkdir -p "$1"
GOLDEN="$1" NODE_OPTIONS="-r $PWD/dev/seed_random.js" node dev/run_all.js > "$1.log"
status=$?
# wall-clock readings vary run to run
sed -i '' -E 's/[0-9]+ms of cpu/Nms of cpu/g' "$1"/*.txt
grep -A3 '^FAIL' "$1.log"
tail -1 "$1.log"
[ -n "$2" ] && { diff -r "$2" "$1" > "$1.diff"; echo "golden: $(grep -c '^diff ' "$1.diff") case(s) differ from $2 (see $1.diff)"; }
exit $status
