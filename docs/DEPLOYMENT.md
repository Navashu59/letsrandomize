# Deployment

> Updated: 2026-12-10

## Current Status

| Field | Value |
|---|---|
| Cloudflare Pages project | `letsrandomize` |
| Cloudflare Git Provider | `No` |
| GitHub-triggered deploy | `Yes, via GitHub Actions` |
| Publish directory | `public` |
| Production domain | `letsrandomize.org` |
| Production gate | Quality job must pass; deploy job uses GitHub Environment `production` |
| Initial GitHub Actions verified deploy | `https://6aadc505.letsrandomize.pages.dev` |
| Initial GitHub Actions run | `26499580253` |
| Latest content deploy verified | 2026-05-27, commit `bedcb06`, deploy `https://5ffa9d4b.letsrandomize.pages.dev` |

Cloudflare currently does not use its native Git provider for this project. The project was created as a Direct Uploads Pages project, and Cloudflare API returned this restriction on 2026-05-27:

```text
You cannot update the `source` object in a Direct Uploads project.
```

To avoid changing domains or recreating the production Pages project, GitHub now deploys to the existing `letsrandomize` project through GitHub Actions and Wrangler.

The first real content update from this independent repository was verified on 2026-05-27: `/tools/list-randomizer/` was updated in commit `bedcb06`, deployed by GitHub Actions run `26500918688`, and confirmed live on `https://letsrandomize.org/tools/list-randomizer/`.

The old monorepo source at `/Users/bluepha/seo-revenue-system/sites/random-generators` has been downgraded to historical fallback/reference only. The monorepo `scripts/deploy-all.sh --site letsrandomize` command now skips that old source and prints this repository as the canonical deploy path.

## Active Deploy Path

On every push to `main` (and on `workflow_dispatch`), GitHub Actions runs:

1. **Quality check** — static file presence + `npm run check`
2. **Deploy** — only if quality succeeds; job targets Environment `production`

```text
GitHub: Navashu59/letsrandomize
Cloudflare project: letsrandomize
Publish directory: public
Production branch: main
Workflow: .github/workflows/deploy-cloudflare-pages.yml
Jobs: quality -> deploy (needs: quality, environment: production)
```

Required GitHub repository secrets:

- `CLOUDFLARE_API_TOKEN`
- `CLOUDFLARE_ACCOUNT_ID`

PR preview deploys are not provided by this workflow (deploy triggers are `main` push and `workflow_dispatch` only). The separate `Content quality` workflow still runs on pull requests.

## Owner settings required for the production approval gate

Repository settings are not changed by this branch. After merging the workflow change, configure:

1. **Environment `production`**
   - Settings → Environments → New environment → name exactly `production`
   - Required reviewers: add the repo owner (and any other approvers)
   - Optional but recommended: Deployment branches → Selected branches → `main` only
2. **Branch protection / ruleset for `main` (recommended)**
   - Require a pull request before merging
   - Require status checks to pass: at least `Content quality` / `audit` (and after merge, consider `Quality check` from the deploy workflow on `main`)
   - Restrict who can push / bypass

Until required reviewers are configured on `production`, the deploy job still waits only on the quality job (environment exists as a label once first used / created; without reviewers there is no human approval pause).

## Manual Deploy (bypasses GitHub environment approval)

From this repository root:

```bash
bash scripts/deploy.sh --confirm-local-production-deploy
```

The script always runs `npm run check` first, then deploys `public/` to the `letsrandomize` Cloudflare Pages project. Without the confirmation flag it refuses to run. Prefer the GitHub Actions path so environment reviewers see the deploy.

## Pre-Deploy Checks

- `public/index.html` exists
- `public/sitemap.xml` exists
- `public/robots.txt` exists
- `public/_redirects` exists
- `npm run check` passes (content audit, generator data audit, random engine unit tests)
- no secrets are present
- `.env` is local-only and ignored by git

## Local gate simulation (no production deploy)

```bash
bash scripts/simulate-deploy-gate.sh pass
bash scripts/simulate-deploy-gate.sh fail
```

These mirror the quality → deploy dependency without calling Wrangler or dispatching workflows.
