# Role Packets and Reports

## Contents

1. [Lead workstream record](#lead-workstream-record)
2. [Builder packet](#builder-packet)
3. [Builder evidence return](#builder-evidence-return)
4. [Critic packet](#critic-packet)
5. [Critic return](#critic-return)
6. [Integration Reviewer packet](#integration-reviewer-packet)
7. [Round history](#round-history)
8. [Final report](#final-report)

Keep packets task-local. Replace placeholders; do not send the instructional comments.

## Lead workstream record

```markdown
### <workstream>
- Local outcome:
- Bar IDs:
- Owner and file/subsystem boundary:
- Dependencies and integration contract:
- Baseline/reproduction:
- Required checks:
- Execution order: parallel-safe | sequential
```

## Builder packet

```markdown
You are the Builder for <workstream>.

Goal: <local outcome>
Quality criteria: <relevant frozen bar rows only>
Repository rules: <applicable rules>
Ownership: <allowed files/subsystem; preserve everything else>
Baseline or reproduction: <command/artifact>
Required evidence: <commands, requests, renders, metrics>
Safety constraints: <task-specific constraints>

Diagnose the root cause, implement the smallest coherent change, run the real
artifact where applicable, and return raw evidence. Do not grade or approve your
own work. Do not alter the Quality Bar.
```

## Builder evidence return

```markdown
Change:
- <files and behavior changed>

Root-cause evidence:
- <observation that distinguishes the cause from the symptom>

Verification:
- `<exact command or procedure>` → <exit/result>

Artifacts:
- <paths, URLs, screenshots, logs, metrics>

Known uncertainty:
- <missing or flaky evidence; do not issue PASS>
```

## Critic packet

Start a newly spawned, read-only agent rather than a transcript-inheriting fork. When the runtime cannot technically prevent writes, snapshot mutable workspace state before and after the review and disclose that limitation. Do not include the Builder return, rationale, prior scores, intended fix, or expected answer.

```markdown
You are the independent Critic. Do not edit any files.

Goal: <goal>
Frozen Quality Bar: <relevant criteria with IDs and targets>
Applicable rules: <repository and safety rules>
Artifact to inspect: <running URL, files, endpoints, screenshots, test artifacts>
Reproduction commands: <commands the Critic may run safely>
Environment facts: <only what inspection requires>

Inspect the real artifact and raw results. Compare each criterion directly with
the bar. When a reference exists, use an unlabeled or blind A/B comparison where
practical. Identify the largest meaningful remaining gap first. Treat suggested
causes as hypotheses. Return APPROVE, REJECT, or BLOCKED; do not fix the work.
```

## Critic return

```markdown
Decision: APPROVE | REJECT | BLOCKED

Largest gap:
- Bar IDs:
- Observed evidence:
- Severity: critical | high | medium | low
- Confidence: high | medium | low
- Reproduction/artifact:

Criterion results:
| ID | Status | Actual evidence | Target | Confidence |
| --- | --- | --- | --- | --- |

Missing or invalid evidence:
- <what cannot be concluded>

Secondary gaps:
- <only material gaps, ordered>
```

## Integration Reviewer packet

```markdown
You are the fresh Integration Reviewer. Do not redesign the system and do not
edit files unless the Lead explicitly assigns a later smoothing pass.

Inspect the complete integrated artifact against <bar IDs>. Look for conflicting
interfaces, incomplete wiring, duplicate rules, divergent error/state behavior,
visual inconsistency, and regressions across workstreams. Run <integrated checks>.
Return the largest integration gap, exact evidence, affected boundaries, and an
APPROVE/REJECT/BLOCKED decision.
```

Route any integration fix to a Builder and submit the changed result to fresh criticism.

## Round history

Append only a concise decision record to `.gauntlet/state.md`:

```markdown
### Round <NN> — <workstream>

Gap:
<largest material gap and bar IDs>

Evidence:
<command/artifact and observed result>

Root cause:
<confirmed cause or explicitly unresolved hypothesis>

Change:
<smallest coherent fix>

Retest:
<targeted and regression results>

Critic:
<fresh critic decision and evidence>

Next largest gap:
<gap or stop reason>
```

Do not paste full logs, transcripts, or repeated scorecards into history. Link artifacts instead.

## Final report

Use these exact headings and keep the report concise:

```markdown
## Gauntlet Result

**Goal**

<final scoped goal>

**Quality Bar**

<required criteria and final status; summarize advisory criteria>

**Rounds**

<count and one-line progression>

**Major gaps discovered**

<ordered material gaps, including those still open>

**Major improvements**

<observable changes, not effort claims>

**Verification performed**

<exact checks and key results; identify unavailable checks>

- Final Critic: <fresh/read-only separation, decision, confidence, and largest residual gap>

**Remaining limitations**

<known risks, blockers, uncertainty, and next largest gap>

**Final verdict**

PASS | CONDITIONAL PASS | FAIL
```

Never convert a resource stop, missing environment, or unexecuted test into a PASS.
