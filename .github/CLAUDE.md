# .github/

GitHub-specific configuration: CI workflow and pull-request template.

## Conventions

- `workflows/ci.yml` is **§22.6 verbatim** with three annotated
  divergences: (1) a `pnpm coverage:report` step is inserted between
  `pnpm test` and the Codecov upload (§22.6's block omits it; the
  Codecov action needs the merged `./coverage/lcov.info` produced by
  `scripts/coverage-merge.ts`); (2) Phase 2 Task 2 adds a `pnpm docs:gate`
  step after `pnpm docs:check` — the gate that regenerates
  `docs/primitives/ta/<id>.md` and byte-compares against the committed
  tree; (3) Phase 4 Task 13 adds `pnpm hover:check` after `pnpm docs:gate`
  to regenerate the language-service hover registry and fail on drift;
  (4) the skills-folder task set adds a `pnpm skills:gate` step after
  `pnpm hover:check` — regenerates
  `skills/chartlang-coding/references/primitives.md` from `ta.*`/`draw.*`
  JSDoc and byte-diffs against the committed file (repo tooling);
  (4b) the examples-full-coverage task set adds a `pnpm examples:coverage` step
  after `pnpm examples:gate` — the per-primitive coverage gate that fails when a
  `docs/primitives/**` page has no example credit. It is **fully enforcing**
  (`target ⊆ covered`, no allowlist — the catalogue covers every primitive)
  (repo tooling);
  (4c) the timezone task set adds a `pnpm tz:gate` step after
  `pnpm skills:gate`: it proves on every Node leg that the runtime's timezone
  table is untampered (`compiler:version:gate`, its local neighbour, is not a
  CI step) (repo tooling);
  (4d) the live-bar task set adds a `pnpm worker-boot:gate` step before
  `pnpm tz:gate`: the built `worker-boot.js` names the workspace's own runtime,
  core and adapter-kit (repo tooling);
  (5) the landing-site task set adds
  `pnpm --filter chartlang-site typecheck` + `… build` steps (after the
  conformance block, before `pnpm bench:ci`) so a broken marketing site
  fails the matrix, plus a separate `e2e-site` job (Ubuntu, Node 22 —
  `apps/site` requires `engines.node` `>=22` for the SSR adapter,
  `needs: test`, own `e2e-site-${{ github.ref }}` concurrency group)
  that installs Chromium, builds `apps/site`, runs its Playwright suite,
  and uploads `apps/site/playwright-report/` on failure. The `e2e-site`
  job builds the site's workspace dependencies first via
  `pnpm --filter "chartlang-site^..." build` — unlike the `test` job it
  never runs the repo-wide `pnpm build`, so without this step the site's
  vite/rolldown build can't resolve workspace deps (e.g.
  `@invinite-org/chartlang-language-service`) whose `dist/` is missing.
- **GitHub Pages is retired.** The old `workflows/docs.yml` (VitePress
  build → Pages deploy) is deleted; docs deploy from `main` via the
  Netlify GitHub App, and `pnpm docs:build` in the `test` job is the
  only docs CI gate. Pages must be disabled at the repo level manually
  (no public API); previews + production deploys for both Netlify sites
  are posted by the Netlify GitHub App, so no `netlify-*` workflow
  exists here.
- The `ci-gate` job (`name: CI Gate`) is the **single required status
  check** in the branch ruleset, replacing the four `Test (os / Node n)`
  matrix contexts. The `test` job is skipped on the
  `changeset-release/main` PR (`if: github.head_ref != …`), which leaves
  per-matrix checks perpetually "Expected" and blocks merge. `ci-gate`
  runs with `if: always()`, `needs: [test, e2e-site]`, and passes only
  when **both** `needs.test.result` and `needs.e2e-site.result` are
  `success` **or** `skipped`, failing if either is `failure`/`cancelled`.
  E2E must gate here: `e2e-site` is `needs: test`, so on the release-merge
  push (where `test` is skipped) `e2e-site` is skipped too and the gate
  still passes. If you rename the job or its matrix legs, update the
  ruleset's required contexts to match.
- The `detect` job emits `is_release_merge` in two stages. **Fast path:**
  it greps `github.event.head_commit.message` for `changeset-release/main`
  — the standard merge-commit subject names the branch and is available with
  zero API lag. **Fallback:** if the message doesn't match (squash/rebase
  merges drop the branch name), it queries the PR(s) associated with the
  pushed commit (`/commits/{sha}/pulls`) for `head.ref ==
  'changeset-release/main'`. That endpoint is **eventually-consistent** — for
  a few seconds after a merge it returns an empty array — so the fallback
  **polls (5 attempts × 5s)** instead of asking once; querying once at +3s
  lost the race and ran the full matrix on a release merge (observed
  2026-06-22). `test` skips its matrix on a push to `main` **only** when
  `is_release_merge` is true — the merge of the "Version Packages" PR, whose
  code was already tested on the PR that produced it. Every other push
  (feature merges) still runs the matrix. The job needs `pull-requests: read`
  and uses `GH_TOKEN: ${{ github.token }}`.
- The `release:` job at the bottom of `ci.yml` is live and runs only on
  `push` events to `main`. It is `needs: [test, e2e-site]`, and its `if`
  uses `always()` plus `needs.test.result` **and** `needs.e2e-site.result`
  `!= 'failure'/'cancelled'` so it still publishes when those jobs were
  **skipped** on the publish push, but never publishes when the matrix or
  the e2e suite actually ran and failed. (Before this guard, `release`
  was `needs: test` only and would publish even when `e2e-site` failed —
  the matrix had passed.) It uses `changesets/action@v1` to
  open/update the Version Packages PR (changesets present) and to publish
  `changeset publish` when none remain. Keep write permissions job-local
  and ensure `NPM_TOKEN` is configured in repo secrets before merging
  release PRs. Manual fallback is `pnpm publish:release` from a maintainer
  machine. It runs on **Node 22** (not 20): its `pnpm build` step builds
  every workspace project including `apps/site` + `apps/react-starter`,
  whose `engines.node` is `>=22`, so Node 20 emitted an "Unsupported
  engine" WARN for both on every release.
- **`changeset publish` is non-atomic, and that is safe to re-run.** It
  publishes packages one at a time; if one fails (e.g. an E403 because the
  `NPM_TOKEN` is scoped to `@invinite-org` and the package name is outside
  that scope), the already-published packages stay published, their git
  tags are pushed, and the job exits 1. **Recovery is just a normal push to
  `main`** — the next `changeset publish` skips every package whose version
  is already on npm and retries only the one that failed (observed
  2026-06-22: `create-chartlang` was unscoped, hit E403 while the 11
  `@invinite-org/*` packages published; renaming it to
  `@invinite-org/create-chartlang` and re-pushing published it cleanly). So
  do **not** bump versions or hand-edit changesets to recover from a partial
  publish — fix the underlying cause and push again. Note that a
  **first-ever** publish of a new package name takes a few minutes to appear
  on the registry read endpoint (`npm view`/registry GET returns 404 right
  after a successful publish); the publish log + the pushed
  `<name>@<version>` tag are the source of truth, not an immediate
  `npm view`.
- The **cross-repo dispatch** to the downstream invinite repo (Tasks 23-25)
  is a step **inside the `release` job**, not a separate workflow — so it is
  bound to an actual npm publish, never to a bare push. The
  `changesets/action@v1` step carries `id: changesets`; the "Notify invinite
  of new examples package" step runs only when
  `steps.changesets.outputs.published == 'true'` **and**
  `contains(steps.changesets.outputs.publishedPackages, '@invinite-org/chartlang-examples')`
  (so docs-only pushes and a merely-opened Version Packages PR never fire it).
  It parses the exact published version from `publishedPackages` (a JSON
  `[{name,version}]` array) and `gh api`-POSTs a `repository_dispatch` to
  **`outraday-org/invinite`** with `event_type: chartlang-examples-updated` and
  `client_payload: { package: "@invinite-org/chartlang-examples", version }`.
  invinite's receiver (Task 25) bumps the dep, re-syncs its template dialog,
  and opens a PR. **Secret:** `INVINITE_DISPATCH_TOKEN` — a fine-grained PAT /
  GitHub App token with `contents:write` + `actions:write` on
  `outraday-org/invinite` (do not reuse `NPM_TOKEN` / `GITHUB_TOKEN`; the
  default token can't dispatch cross-repo). **Fallback** (no cross-repo token):
  drop the dispatch step and let invinite consume the package via a scheduled
  Renovate/Dependabot bump — Task 25 supports both receiver shapes.
- `pull_request_template.md` is **§22.7 verbatim** — six checklist items.
  New checklist items go in `pull_request_template.md` first, then mirror here.

## Gate matrix

CI runs `ubuntu-latest` × `macos-latest` × Node `20` × `22`. Codecov upload
runs only on `ubuntu-latest` + Node 20 to avoid four duplicate uploads per
PR. All other gate steps run on every leg.
