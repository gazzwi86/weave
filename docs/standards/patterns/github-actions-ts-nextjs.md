---
type: Pattern
title: "CI — TypeScript / Next.js 15 (github-actions)"
description: "Golden GitHub Actions workflow for the Next.js 15 app: npm ci with cache, eslint, tsc --noEmit, vitest with coverage, playwright E2E, and a container build; the deploy step pushes the image and updates the single Fargate service via OIDC (id-token: write) with least privilege — never long-lived keys."
tags: [standards, patterns, ci, github-actions]
timestamp: 2026-07-01
resource: docs/standards/patterns/ci/github-actions-ts-nextjs.md
topic: ci
stack: github-actions
---

# CI — TypeScript / Next.js 15 (github-actions)

## Intent

The CI workflow for the Next.js 15 App Router app (TypeScript strict, npm,
Node 22 LTS), which runs as a single server container on AWS Fargate. On every
pull request it must: install with `npm ci` (lockfile, cached),
lint with **eslint** (`next/core-web-vitals` + `next/typescript` + sonarjs), assert
types with **`tsc --noEmit`**, run **vitest** with coverage, build with **`next
build`**, then run **playwright** E2E against the built app. None of these need AWS
credentials. Only the deploy step (build + push the container image, then update the
Fargate service) requests an OIDC token and assumes a least-privilege role. There are
**no long-lived AWS keys** in the repo. All third-party actions are
**pinned to a full commit SHA** (with a `# vX.Y` comment) by default.

```yaml
# .github/workflows/ci-web.yml
name: CI (Web)

on:
  pull_request:
  push:
    branches: [main]

permissions:
  contents: read

concurrency:
  group: ci-web-${{ github.ref }}
  cancel-in-progress: true

jobs:
  quality:
    name: Lint · Type · Unit · Build
    runs-on: ubuntu-latest
    permissions:
      contents: read   # no AWS access for lint/type/test/build
    steps:
      - uses: actions/checkout@34e114876b0b11c390a56381ad16ebd13914f8d5 # v4.3.1

      - name: Set up Node 22
        uses: actions/setup-node@49933ea5288caeca8642d1e84afbd3f7d6820020 # v4.4.0
        with:
          node-version: "22"
          cache: npm          # caches ~/.npm keyed on package-lock.json

      - name: Install dependencies (locked)
        run: npm ci

      # -- Lint ----------------------------------------------------------------
      - name: ESLint
        run: npm run lint -- --max-warnings=0

      # -- Type check ----------------------------------------------------------
      - name: Type-check
        run: npx tsc --noEmit

      # -- Unit / component tests ----------------------------------------------
      - name: Vitest + coverage
        run: npm run test -- --coverage --run
        env:
          CI: "true"

      # -- Build (also caches Next's compiler output) --------------------------
      - name: Next build
        run: npm run build
        env:
          NEXT_TELEMETRY_DISABLED: "1"

      - name: Cache Next build
        uses: actions/cache@0057852bfaa89a56745cba8c7296529d2fc39830 # v4.3.0
        with:
          path: ${{ github.workspace }}/.next/cache
          key: nextjs-${{ hashFiles('package-lock.json') }}-${{ hashFiles('**/*.[jt]s', '**/*.[jt]sx') }}
          restore-keys: |
            nextjs-${{ hashFiles('package-lock.json') }}-

  e2e:
    name: Playwright E2E
    needs: quality
    runs-on: ubuntu-latest
    permissions:
      contents: read
    steps:
      - uses: actions/checkout@34e114876b0b11c390a56381ad16ebd13914f8d5 # v4.3.1

      - name: Set up Node 22
        uses: actions/setup-node@49933ea5288caeca8642d1e84afbd3f7d6820020 # v4.4.0
        with:
          node-version: "22"
          cache: npm

      - name: Install dependencies (locked)
        run: npm ci

      - name: Install Playwright browsers
        run: npx playwright install --with-deps chromium

      # Build the real production server so Playwright hits the same artifact that ships,
      # not `next dev`. The Playwright webServer config runs `npm run start`.
      - name: Build
        run: npm run build
        env:
          NEXT_TELEMETRY_DISABLED: "1"

      - name: Run Playwright (webServer runs `npm run start`)
        run: npx playwright test

      - name: Upload Playwright report
        if: ${{ !cancelled() }}
        uses: actions/upload-artifact@ea165f8d65b6e75b540449e92b4886f43607fa02 # v4.6.2
        with:
          name: playwright-report
          path: playwright-report/
          retention-days: 7

  # Build the container image and roll it out to the single Fargate service. OIDC lives ONLY here.
  deploy:
    name: Deploy
    needs: [quality, e2e]
    if: github.ref == 'refs/heads/main'
    runs-on: ubuntu-latest
    environment: production   # protection rules (required reviewers) gate this
    permissions:
      id-token: write   # REQUIRED for OIDC
      contents: read
    steps:
      - uses: actions/checkout@34e114876b0b11c390a56381ad16ebd13914f8d5 # v4.3.1

      - name: Configure AWS credentials (OIDC)
        uses: aws-actions/configure-aws-credentials@7474bc4690e29a8392af63c5b98e7449536d5c3a # v4.3.1
        with:
          role-to-assume: ${{ vars.AWS_DEPLOY_ROLE_ARN }}   # arn:aws:iam::<acct>:role/app-deploy
          aws-region: ${{ vars.AWS_REGION }}
          role-session-name: gha-web-${{ github.run_id }}

      - name: Log in to ECR
        uses: aws-actions/amazon-ecr-login@062b18b96a7aae071d4dc9bbac6361b0a34a21a2 # v2.0.1

      - name: Build and push image
        env:
          ECR_REPOSITORY: ${{ vars.ECR_REPOSITORY }}
          IMAGE_TAG: ${{ github.sha }}
        run: |
          docker build -t "$ECR_REPOSITORY:$IMAGE_TAG" .
          docker push "$ECR_REPOSITORY:$IMAGE_TAG"

      - name: Update Fargate service (new task definition revision)
        run: |
          aws ecs update-service \
            --cluster "${{ vars.ECS_CLUSTER }}" \
            --service "${{ vars.ECS_SERVICE }}" \
            --force-new-deployment
```

**Why:** `npm ci` installs exactly the lockfile and fails on drift; `cache: npm`
in `setup-node` restores `~/.npm` keyed on `package-lock.json`, and the separate
`.next/cache` cache speeds rebuilds. `--max-warnings=0` makes lint warnings fail
the gate. `tsc --noEmit` type-checks without emitting JS. Playwright runs against
the real production build (its `webServer` config boots the app), matching the E2E
standard (Page Object Model, `data-testid` selectors, axe checks). The deploy step
builds one container image and rolls the single Fargate service forward — there is
no static bundle to sync and no CDN invalidation.

**Security:**
- **OIDC, not static keys.** The deploy job exchanges its OIDC token for a
  short-lived STS session via `configure-aws-credentials@v4`. No
  `AWS_ACCESS_KEY_ID` secret exists.
- **`id-token: write` is scoped to the deploy job only.** Default workflow
  permission is `contents: read`; lint/type/test/build/E2E cannot mint AWS creds.
- **Least-privilege role.** The deploy role grants only `ecr:*` on the app's one
  repository and `ecs:UpdateService`/`DescribeServices` on the one cluster/service;
  its trust policy restricts `sub` to
  `repo:<org>/<repo>:environment:production`.
- **Environment protection.** `environment: production` applies GitHub Environment
  protection rules (required reviewers, branch/wait-timer restrictions) before the
  deploy runs; combined with `if: github.ref == 'refs/heads/main'`.
- **SHA-pinned actions (default).** Every third-party `uses:` is pinned to a
  full 40-char commit SHA with a trailing `# vX.Y` comment (e.g.
  `actions/checkout@34e114876b0b11c390a56381ad16ebd13914f8d5 # v4.3.1`), so a
  re-tagged or compromised release cannot silently change behaviour — critical
  because the deploy job holds `id-token: write` and can mint AWS STS credentials.
  A floating tag (`@v4`) is a mutable pointer and is not used here. Renovate/Dependabot
  bumps the SHA and the comment together. `NEXT_TELEMETRY_DISABLED` avoids leaking
  build metadata.

**Anti-patterns:**
- Storing AWS keys as repo/environment secrets — use OIDC.
- `id-token: write` or `contents: write` at the workflow top level — grant per job.
- `npm install` in CI instead of `npm ci` — non-deterministic, mutates the lockfile.
- Deploying without an `environment:` (skips protection rules) or without the
  `main`-branch guard.
- Skipping `--max-warnings=0` / letting `tsc` be `continue-on-error` — soft gates.
- Running Playwright against `next dev` instead of the production build — masks
  build-only failures.
- Hardcoding the ECR repository, cluster, or service name in the workflow — use `vars`.
