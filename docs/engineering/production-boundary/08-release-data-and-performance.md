# Phase 3 release trust, durable data, and performance

English | [中文](08-release-data-and-performance.zh.md)

Release readiness combines byte identity, supply-chain evidence, durable-data handling, and measured runtime budgets. Checksum records are useful integrity evidence; they are not signatures and do not establish publisher identity.

## Release trust

The established release tools own package families, packed artifact manifests, SBOM, provenance, and verification. The next extension must bind the same commit, lockfile, build profile, platform artifact, Web output, and verification run before promotion. Signing should use an established Sigstore or repository signing integration with a documented trust root; custom cryptography is out of scope.

## Durable data classes

| Class | Examples | Required control |
|---|---|---|
| Canonical session data | Prompts, tool arguments, model results, event envelopes | Access policy, integrity verification, export warning, and deliberate deletion. |
| Operational projections | Lists, timelines, indexes, telemetry, workflow views | Rebuildable from canonical data or explicitly marked as derived. |
| Credentials and authorization | Keys, tokens, provider references, approval facts | Never implicit in child environments or model-visible output; use the credential seam. |
| Release evidence | Checksums, SBOM, provenance, attestations | Bind to commit and artifact bytes; verify before publication. |

Encryption at rest, key storage, rotation, backup, restore, RPO, RTO, and legal deletion require an explicit deployment policy and mature key-management choice. Until that policy exists, the audit must not imply confidentiality for plaintext canonical logs.

## Performance bar

Measure CLI cold and warm startup, first provider request, session append/load, workflow admission, cancellation-to-settlement, shutdown, Web history rendering, bundle raw/gzip/Brotli, parse/evaluation, and long-run resource slopes. Reports include p50/p95/p99, RSS, heap, event-loop delay, active resources, persisted bytes, and error rate. Compare with a same-host historical baseline whose parameters and commit are validated; do not invent universal thresholds.

## Built Web evidence

After a build, [`scripts/quality/web-asset-budget.ts`](../../../scripts/quality/web-asset-budget.ts) inventories every file under `apps/web/dist` and records raw bytes plus gzip and Brotli sizes for selected text assets.

```sh
pnpm run build
pnpm run quality:web-assets --write artifacts/engineering/performance/web-assets.json
```

The local budgets target the initial `assets/index-*.js` and `assets/index-*.css` entries, so Vite hash changes do not require a script edit. Vendor, language, font, map, and other emitted files remain visible in the sorted inventory even when they are outside those two budgets. A missing build or missing initial entry fails closed, and an over-budget diagnostic names the selector, file, metric, observed bytes, and limit.

The report is deterministic for the same output and compression settings and is written below an ignored artifact directory when `--write` is supplied. These ceilings detect regressions in this local build lane; they do not guarantee network transfer, parse time, rendering time, or performance on another host.

## Promotion rule

A release artifact is promotable only when its bytes, evidence, provenance, platform lane, and verification command refer to the same immutable output. A current local build may repair freshness evidence, but cannot create a signature, native platform proof, or production data policy.
