#!/usr/bin/env bash
# Counter experiment: a fixed six-bot field with and without a counter applied to the rivals.
#   src/lab/counter.sh <tag> <n> <target> "<rival,rival,...>" "<variant suffix for rivals, e.g. @top=ar_steel>" [run.ts args]
# Prints the target's row in both fields (plus the full B table).
set -e
cd "$(dirname "$0")/../.."
tag=$1; n=$2; target=$3; rivals=$4; suffix=$5; shift 5
B=$(echo "$rivals" | tr ',' '\n' | sed "s/\$/$suffix/" | paste -sd, -)
src/lab/shard.sh ${tag}_A "$target,$rivals" $n "$@" > tmp/lab/${tag}_A.txt
src/lab/shard.sh ${tag}_B "$target,$B" $n "$@" > tmp/lab/${tag}_B.txt
echo "== $tag: $target vs [$rivals] without / with '$suffix'"
head -1 tmp/lab/${tag}_A.txt; grep -E "^$target " tmp/lab/${tag}_A.txt
head -1 tmp/lab/${tag}_B.txt; grep -E "^$target " tmp/lab/${tag}_B.txt
