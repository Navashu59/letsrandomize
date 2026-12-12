#!/usr/bin/env bash
# Local simulation of the GitHub Actions deploy gate.
# Does NOT call Cloudflare / wrangler / workflow_dispatch.
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
MODE="${1:-}"
TMP_DIR=""

cleanup() {
  if [ -n "$TMP_DIR" ] && [ -d "$TMP_DIR" ]; then
    rm -rf "$TMP_DIR"
  fi
}
trap cleanup EXIT

usage() {
  cat <<EOF
Usage: bash scripts/simulate-deploy-gate.sh <pass|fail>

Simulates the workflow jobs:
  1) quality  -> npm run check (+ static file presence)
  2) deploy   -> only if quality exited 0; prints a dry-run message (no deploy)

Modes:
  pass  Run checks against the real repository tree
  fail  Copy the repo to a temp dir, break a quality invariant, expect non-zero
EOF
}

run_quality() {
  local workdir="$1"
  (
    cd "$workdir"
    test -f public/index.html
    test -f public/sitemap.xml
    test -f public/robots.txt
    npm run check
  )
}

simulate_deploy_if_quality_ok() {
  local quality_rc="$1"
  if [ "$quality_rc" -eq 0 ]; then
    echo "GATE: quality passed -> would run deploy job (dry-run; no Cloudflare call)"
    return 0
  fi
  echo "GATE: quality failed (exit ${quality_rc}) -> deploy job SKIPPED"
  return 0
}

case "$MODE" in
  pass)
    echo "==> Simulating PASS path against $ROOT_DIR"
    set +e
    run_quality "$ROOT_DIR"
    quality_rc=$?
    set -e
    simulate_deploy_if_quality_ok "$quality_rc"
    if [ "$quality_rc" -ne 0 ]; then
      echo "Unexpected: pass mode quality failed" >&2
      exit 1
    fi
    echo "PASS simulation OK"
    ;;
  fail)
    TMP_DIR="$(mktemp -d /tmp/letsrandomize-gate-fail.XXXXXX)"
    echo "==> Simulating FAIL path in $TMP_DIR"
    # Copy only what quality checks need (avoid huge/irrelevant trees).
    mkdir -p "$TMP_DIR"
    cp -a "$ROOT_DIR/public" "$TMP_DIR/public"
    cp -a "$ROOT_DIR/package.json" "$TMP_DIR/package.json"
    cp -a "$ROOT_DIR/scripts" "$TMP_DIR/scripts"
    cp -a "$ROOT_DIR/planning" "$TMP_DIR/planning"
    # Deliberately break audit:generator-data (same npm run check CI uses).
    python3 - <<'PY' "$TMP_DIR"
import pathlib, sys
root = pathlib.Path(sys.argv[1])
path = root / "public" / "assets" / "js" / "generator-data.js"
path.write_text(
    "window.GeneratorData = {\n"
    '  "questions": {},\n'
    '  "wouldYouRather": [],\n'
    '  "neverHaveIEver": [],\n'
    '  "truthOrDare": [],\n'
    '  "nouns": [],\n'
    '  "adjectives": []\n'
    "};\n",
    encoding="utf-8",
)
print(f"Broke generator data: emptied curated lists in {path}")
PY
    set +e
    run_quality "$TMP_DIR"
    quality_rc=$?
    set -e
    simulate_deploy_if_quality_ok "$quality_rc"
    if [ "$quality_rc" -eq 0 ]; then
      echo "Unexpected: fail mode quality passed" >&2
      exit 1
    fi
    echo "FAIL simulation OK (quality blocked deploy)"
    ;;
  *)
    usage
    exit 2
    ;;
esac
