# Engineering evidence scripts

English | [中文](README.zh.md)

This directory owns repository-local engineering controls that do not boot the product.

## State-of-the-Art evidence gate

Run `pnpm run state-of-the-art:check` to validate the thirteen bilingual Phase-0 documents, the bilingual final audit, `artifacts/engineering/evidence.json`, and `artifacts/engineering/readiness.json`.

The check binds both JSON records and every recorded artifact to the current Git commit and the content fingerprint of the non-ignored worktree. It reports the lead-supplied readiness classification and command statuses; it does not calculate scores or invoke tests, builds, providers, benchmarks, or release commands.

Create a fresh pair with `pnpm run state-of-the-art:check -- write --input <results.json>`. The input must contain explicit command results, timestamps, sanitized evidence references, artifact paths, skipped-category reasons, and one claim for each readiness category. Use `--force` only when intentionally replacing a pair after collecting fresh results.

Use `pnpm run state-of-the-art:check -- update --input <update.json>` to replace command records by id, add artifact paths, replace skipped-category records, or replace the readiness claims for an otherwise current pair. Updates refuse a stale pair; record a new complete pair with `write --force` after the checkout changes.

Generated records live under the ignored `artifacts/engineering/` directory and are safe to recreate. The input file is never copied into the generated records, and credential-looking command or evidence text is rejected.
