#!/bin/sh
cd "$(dirname "$0")"
for e in "$@"; do
  node exp.js $e 0 2 & node exp.js $e 1 2; wait
done
echo ALLDONE
