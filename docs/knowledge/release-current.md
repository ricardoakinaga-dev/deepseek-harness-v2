# Current release state

English | [中文](release-current.zh.md)

Release tooling owns package versioning, packing, dependency notices, verification, and packed-install checks. The state-of-the-art gate binds its current documents and ignored evidence records to the checkout commit and non-ignored worktree fingerprint, while the production-boundary baseline also binds to the measured host.

The repository currently has no verified signing identity or production provenance attestation in this local run. SLSA-style provenance, artifact signature verification, backup and restore evidence, retention policy, and release promotion remain unavailable until their owning external authority and implementation are supplied.

The honest local classification stays at `MVP` when any required command is skipped, unavailable, stale, or failed. A valid evidence record is an integrity and freshness control, not proof that an unavailable platform or production environment has passed.
