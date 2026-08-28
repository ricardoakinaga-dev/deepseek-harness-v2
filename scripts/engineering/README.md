# Engineering evidence scripts

English | [中文](README.zh.md)

This directory owns repository-local engineering controls that do not boot the product.

## State-of-the-Art evidence gate

Run `pnpm run state-of-the-art:check` to validate the thirteen bilingual Phase-0 documents, the eleven bilingual Phase 3 production-boundary documents, the bilingual Phase 3 final audit, the five bilingual current-state knowledge documents, the top-level bilingual final audit, `artifacts/engineering/evidence.json`, and `artifacts/engineering/readiness.json`.

The check binds both JSON records and every recorded artifact to the current Git commit and the content fingerprint of the non-ignored worktree. It reports the lead-supplied readiness classification and command statuses; it does not calculate scores or invoke tests, builds, providers, benchmarks, or release commands.

Create a fresh pair with `pnpm run state-of-the-art:check -- write --input <results.json>`. The input must contain explicit command results, timestamps, sanitized evidence references, artifact paths, skipped-category reasons, and one claim for each readiness category. Use `--force` only when intentionally replacing a pair after collecting fresh results.

Use `pnpm run state-of-the-art:check -- update --input <update.json>` to replace command records by id, add artifact paths, replace skipped-category records, or replace the readiness claims for an otherwise current pair. Updates refuse a stale pair; record a new complete pair with `write --force` after the checkout changes.

Generated records live under the ignored `artifacts/engineering/` directory and are safe to recreate. The input file is never copied into the generated records, and credential-looking command or evidence text is rejected.

## Phase 3 production-boundary baseline

Run `pnpm run production-boundary:check` to validate `artifacts/engineering/production-boundary/baseline.json` and its `production-readiness.json` companion. The check requires all six Phase 3 workstreams, binds the records to the current commit, non-ignored worktree fingerprint, and host, verifies checksum-bound regular evidence files, and rejects stale records, invalid command states, duplicate IDs, and sensitive environment keys.

The baseline writer accepts an explicit sanitized JSON input through `pnpm run production-boundary:check -- write --input <results.json>`. Each result records its command, timestamps, duration, exit code, peak RSS, test or gate-assertion counts, skips, warnings, text evidence references, checksum-bound evidence files, and sanitized environment metadata. A passed result needs at least one successful assertion and a generated `test-log` or `report` under `artifacts/engineering/production-boundary/` containing its command marker; an existing source file cannot be relabeled as proof. `write` stages the baseline and readiness companion as one recoverable pair, and `--json` produces structured success and failure output. `MVP` is the highest honest local classification while provider, native-platform, signing, production, and other externally authorized evidence remains unavailable.

## Active Agent Note query

Run `pnpm run knowledge:notes` for a read-only, ephemeral query over active Agent Notes. Use `--query <text>`, `--lifecycle`, `--class`, and `--limit` to narrow the result; `--json` emits bounded metadata records with repository-relative note paths and no note bodies. The command reads the lifecycle/class tree directly, excludes the frozen archive, and never writes an index or changes a note.
