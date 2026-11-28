#!/bin/bash
# Run defects.ts on every combination of a rule with precomputed Foundations data, at the page's floor.
# Usage: defects-sweep.sh <rule> <levels> [jobs]
rule=$1; L=$2; jobs=${3:-3}
cd "$(dirname "$0")/.."
out=circuit-classes/data/defects/$rule-L$L; mkdir -p "$out"
for f in public/data/foundations/hex-$rule/[0-9]*.json; do
  c=$(basename "$f" .json); fl=$(python3 -c "import json;print(json.load(open('$f'))['floor'])")
  echo "$c $fl"
done | xargs -P "$jobs" -n 2 sh -c '[ -s "'"$out"'/$0.json" ] || node --max-old-space-size=2500 node_modules/.bin/vite-node circuit-classes/defects.ts -- '"$rule"' $0 '"$L"' $1 --json "'"$out"'/$0.json" > "'"$out"'/$0.txt" 2>> "'"$out"'/errors.log"'
echo done
