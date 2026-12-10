#!/usr/bin/env bash
# Run a lab pool in 3 parallel shards and print the aggregate table.
#   src/lab/shard.sh <tag> <pool> <total-battles> [extra run.ts args...]
# Raw files land in tmp/lab/<tag>_{0,1,2}.jsonl.
set -e
cd "$(dirname "$0")/../.."
tag=$1; pool=$2; n=$3; shift 3
per=$(( (n + 2) / 3 ))
for i in 0 1 2; do
  npx tsx src/lab/run.ts --n $per --from $((5000 + i * per)) --pool "$pool" --raw tmp/lab/${tag}_$i.jsonl "$@" &
done
wait
npx tsx src/lab/run.ts --agg tmp/lab/${tag}_0.jsonl,tmp/lab/${tag}_1.jsonl,tmp/lab/${tag}_2.jsonl
