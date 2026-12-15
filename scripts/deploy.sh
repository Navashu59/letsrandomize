#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
PUBLIC_DIR="$ROOT_DIR/public"
CONFIRM_FLAG="--confirm-local-production-deploy"

usage() {
  cat <<EOF
Usage: bash scripts/deploy.sh ${CONFIRM_FLAG}

Deploys public/ to the Cloudflare Pages project "letsrandomize".

This local path bypasses GitHub Actions environment approvals. Prefer pushing
to main (or workflow_dispatch) so quality checks and the production
environment gate run first.

Required:
  ${CONFIRM_FLAG}
      Acknowledge that this command can publish production without GitHub
      environment review.

Always runs "npm run check" and "npm run test:adsense" before deploying. There is no skip switch.
EOF
}

if [ "${1:-}" = "-h" ] || [ "${1:-}" = "--help" ]; then
  usage
  exit 0
fi

if [ "${1:-}" != "$CONFIRM_FLAG" ]; then
  echo "Refusing to deploy: local deploys bypass the GitHub production environment gate." >&2
  echo "Re-run with: bash scripts/deploy.sh ${CONFIRM_FLAG}" >&2
  echo "Or deploy via GitHub Actions on main / workflow_dispatch." >&2
  exit 2
fi

if [ ! -f "$PUBLIC_DIR/index.html" ]; then
  echo "Missing public/index.html" >&2
  exit 1
fi

echo "==> Running quality checks (npm run check)"
(
  cd "$ROOT_DIR"
  npm run check
)

echo "==> Running AdSense regression (npm run test:adsense)"
(
  cd "$ROOT_DIR"
  npm run test:adsense
)

if [ -f "$ROOT_DIR/.env" ]; then
  set -a
  # shellcheck disable=SC1091
  . "$ROOT_DIR/.env"
  set +a
elif [ -f "/Users/bluepha/seo-revenue-system/.env" ]; then
  set -a
  # shellcheck disable=SC1091
  . "/Users/bluepha/seo-revenue-system/.env"
  set +a
fi

echo "==> Quality checks passed; deploying public/ (bypasses GitHub environment approval)"
npx wrangler pages deploy "$PUBLIC_DIR" \
  --project-name="letsrandomize" \
  --commit-dirty=true
