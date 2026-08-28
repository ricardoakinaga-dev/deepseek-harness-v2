# Testing map

English | [中文](testing-map.zh.md)

The repository has four complementary evidence classes:

| Class | Owns | Initial baseline |
| --- | --- | --- |
| Unit/integration | package behavior and lifecycle seams | 14,592 passing; one Oxlint contract failure |
| E2E | assembled CLI and real process behavior | 130 passing; one PTY shutdown timeout |
| Snapshot | keyless application transcripts and model-visible output | 122 passing; four failures |
| Coverage | repository-wide instrumented partitions | configured run is recorded separately because it was still active at baseline capture |

Snapshot fixtures must run a real assembled example. Package mocks do not replace transcript coverage. Coverage partitions need unique output ownership, bounded child lifetime, deterministic shard selection, and cleanup diagnostics. Test phase budgets distinguish loader startup, model/tool execution, idle waiting, and teardown; a failure must identify the phase and preserve the underlying stderr.

The canonical commands and subprocess launch modes are documented in [testing.md](../testing.md). The final release evidence records 100% statements, branches, functions, and lines on every instrumented source file selected by the coverage gate; the heavy correctness lane passed separately without instrumentation. The keyless snapshot and e2e totals are 126 / 2 and 131 / 73 respectively, with the release e2e worker pool forced to one for process-fixture isolation. The remaining performance and cross-platform observations are recorded as limitations in [final-audit.md](final-audit.md).
