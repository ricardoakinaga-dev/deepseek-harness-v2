# Agent Note: Treat a missing profile inspection as invalid

Status: implemented

English | [中文](2026-08-28-profile-inspect-missing-is-invalid.zh.md)

## Problem

The boot-free `dsh profile inspect` command reused doctor checks and counted only checks with `error` severity. A profile that did not exist therefore returned a successful inspection even though no selected profile could be inspected.

## Decision

Profile inspection treats `report.profile.exists === false` as an invalid result for both `inspect` and `validate`. JSON output retains the profile descriptor and check list, sets `valid: false`, and uses the stable validation exit code. Existing malformed metadata diagnostics and human-readable output remain unchanged.

## Verification

The CLI operational suite covers a missing `web` profile and asserts the validation exit code and `valid: false` JSON result. Existing valid and malformed profile cases remain covered.

## Alternatives considered

**Treat inspection as discovery only.** Rejected because the selected profile name is an input to the command, and success without that referent makes automation report a state it did not inspect.

**Add a synthetic error check to the doctor list.** Rejected because profile existence is already represented by the profile descriptor; the inspection result can make the existing fact decisive without duplicating diagnostics.

## Consequences

Automation can distinguish an inspected profile from an absent one using the existing `valid` field and exit code. Profile listing remains a discovery operation and can still report an empty directory successfully.
