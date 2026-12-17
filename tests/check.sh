#!/bin/sh
# Everything a refactor step must pass (Phase A.15). Run from anywhere: sh tests/check.sh [--estimate]
#   rules tests · every browser scenario (incl. both mixed-version directions, replay, screenshots, escaping)
#   · Expert: fidelity to mcsim, time budget, calls, sampler (A.20) · Nikhil's cases for Hard and Expert
#   · before/after comparison against tests/out/baseline · module checks once the code is split (tests/lint.js)
set -e
cd "$(dirname "$0")/.."
node tests/rules.test.js
node tests/admin-measures.js
node tests/expert-fidelity.js
node tests/ai-cases.js
node tests/e2e.js
node tests/compare.js "$@"
if [ -f tests/lint.js ]; then node tests/lint.js; fi
echo "check: all passed"
