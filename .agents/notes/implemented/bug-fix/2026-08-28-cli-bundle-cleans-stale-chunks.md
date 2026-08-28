# Agent Note: Clean stale CLI bundle chunks without removing compiler inputs

Status: implemented

English | [中文](2026-08-28-cli-bundle-cleans-stale-chunks.zh.md)

## Problem

The CLI package reads its entry graph from `lib/types` and publishes JavaScript directly from `lib`. Leaving `tsdown` cleaning disabled allowed hashed chunks from an earlier build to remain in the published directory.

## Decision

Configure the CLI `tsdown` entry to clean only `lib/*.js` and `lib/*.map` before writing the new bundle. The compiler-generated `lib/types` graph and TypeScript build metadata remain intact, while obsolete published chunks are removed.

## Verification

The CLI bundle build reported the expected 11 current JavaScript files after removing 37 stale files, and the built-bin suite remains the release smoke for the resulting package payload.

## Consequences

The CLI package no longer accumulates stale JavaScript or source maps across builds. A future change to the compiler output location must update the clean globs together with the `tsdown` entry.

## Alternatives considered

- **Clean the entire `lib` directory**: rejected because the TypeScript build emits the `lib/types` entry graph and build metadata there before `tsdown` runs.
- **Keep stale chunks and rely on package consumers to select current entries**: rejected because obsolete published files remain part of the package payload and can be loaded by an outdated or ambiguous import.
