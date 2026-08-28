# Phase 3 native platform qualification

English | [中文](05-cross-platform-qualification.zh.md)

Platform support is a matrix of executed native lanes, not a property inferred from TypeScript branches or Wine. The current repository has Linux, Wine Windows, native Windows, and a macOS sandbox workflow, but evidence must be recorded per lane, architecture, runner image, and commit.

## Required lanes

| Lane | Required proof | Current local status |
|---|---|---|
| Linux x64 | Build, sandbox, subprocess tree, session persistence, workflow teardown, packed launch, and hostile fixtures | Available on the current host, subject to fresh execution. |
| Linux arm64 | Native build and packed smoke on the release target | Unavailable on this host. |
| Windows x64 | Native Node, ACL runner, process tree, path and line-ending behavior, packed launch | Unavailable on this host; Wine is diagnostic only. |
| macOS arm64 | Native Node, Seatbelt, subprocess, PTY, persistence, packed launch, and UI smoke | Unavailable on this host. |
| macOS x64 | Native compatibility and package/runtime smoke where the release supports it | Unavailable on this host. |

## Platform evidence

Each lane records OS build, architecture, Node and pnpm versions, runner image, selected sandbox mechanism, native binary checksums, command outcomes, resource limits, and skipped tests. A native lane must fail closed when its enforcement mechanism is missing or refuses the profile. A passing Linux run does not discharge a Windows ACL, macOS Seatbelt, signing, or notarization requirement.

## CI responsibilities

CI owns the matrix and the release artifact association. Pull-request jobs may provide fast compatibility signals, while release jobs must retain the complete native inventory. Emulation and diagnostic lanes are labelled separately and cannot satisfy a native readiness claim. Adding a platform requires a builder of record, a support-matrix entry, and hostile behavior evidence in the same change.
