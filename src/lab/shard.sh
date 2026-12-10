#!/usr/bin/env bash
# Run a lab pool in parallel shards and print the aggregate table.
#   [SHARDS=2] src/lab/shard.sh <tag> <pool> <total-battles> [extra run.ts args...]
# Raw files land in tmp/lab/<tag>_{0..SHARDS-1}.jsonl. Default 2 shards (other streams share the cores).
set -e
cd "$(dirname "$0")/../.."
tag=$1; pool=$2; n=$3; shift 3
k=${SHARDS:-2}
per=$(( (n + k - 1) / k ))
files=()
for ((i = 0; i < k; i++)); do
  npx tsx src/lab/run.ts --n $per --from $((5000 + i * per)) --pool "$pool" --raw tmp/lab/${tag}_$i.jsonl "$@" &
  files+=(tmp/lab/${tag}_$i.jsonl)
done
wait
npx tsx src/lab/run.ts --agg "$(IFS=,; echo "${files[*]}")"
