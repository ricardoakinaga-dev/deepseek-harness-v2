# State-of-the-art progress

English | [中文](state-of-the-art-progress.zh.md)

The pre-release tree now has a shared hardened egress transport, centralized redaction for durable projections and telemetry, fail-closed bundle and skill admission metadata, phase-bounded gate processes, deterministic snapshot harnesses, and boot-free CLI status, doctor, and read-only inventory commands.

The coverage gate passes 100% on every instrumented source file selected by its configuration; heavy compiler and subprocess suites run in a separate uninstrumented correctness lane. The final command matrix, measurements, security residuals, and migration requirements are recorded in [final-audit.md](final-audit.md).

Remaining release decisions are explicit: credentialed provider calls, Windows and Wine validation, a real process sandbox for untrusted plugins, live and mutating application-owned operations, and client chunk splitting remain outside the keyless Linux evidence.
