## Summary

<!-- 1–3 bullets describing the change. -->

## Checklist

- [ ] Tests added / updated (§16 — coverage stays at 100%).
- [ ] Docs added / updated (§17 — JSDoc on new exports, package
      README, `docs/` page if a new concept).
- [ ] Changeset added (`pnpm changeset`).
- [ ] For new `ta.*` primitives: all 5 files from §16.6, a warmup rule in
      `packages/compiler/src/analysis/taWarmup.ts`, and a case in
      `packages/conformance/src/warmupAudit.test.ts`.
- [ ] For new drawing kinds: schema variant added to
      `packages/core/src/drawings/schema.ts` AND canvas2d-adapter
      render support AND conformance scenario.
- [ ] CI green (test, lint, coverage, conformance, bench, docs).
