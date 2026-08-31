# Agent Note: Keep rejected upstream evidence addressable

Status: implemented

English | [中文](2026-08-31-upstream-rejection-evidence-binding.zh.md)

## Problem

Risk or merge-driver rejection wrote the immutable analysis artifacts but left the durable rejected state without their directory. A later report operation therefore could not load the analysis that caused the rejection. The conflict bundle also omitted paths named only in merge-driver diagnostics.

## Decision

Rejected states bind to the integration evidence directory just like analyzed states. Merge simulation parses Git conflict lines and the configured translation-pairing driver's content and structural diagnostics, and conflict evidence stores the parsed paths together with the simulation output.

## Alternatives considered

**Leave rejected evidence discoverable only by directory scan.** Rejected: the state record is the operation's authoritative lookup and must identify the exact evidence.

**Persist only Git's index-conflict paths.** Rejected: merge drivers can reject an input before Git creates an index conflict, so their diagnostics are part of the merge result.

## Consequences

`report` can inspect a rejected integration without guessing its directory, and operators receive the merge-driver diagnostics needed for manual reconciliation. Candidate creation remains blocked when the risk or simulated merge violates policy.
