# Security Engineering

## Load when

Load when the change crosses a trust boundary, handles identity, authorization, credentials, secrets, personal or sensitive data, untrusted input/output, file/network access, privileged operations, tenancy, public endpoints, dependencies, abuse exposure, or a security-related incident or requirement.

## Purpose

Select contextual security questions and evidence from the actual assets, actors, boundaries, threats, and failure modes without imposing a giant universal checklist or claiming broad security from narrow tests.

## Questions answered

- Which assets, actors, trust boundaries, and abuse cases matter here?
- Where must authentication, authorization, validation, and output controls be enforced?
- Which secret, privacy, logging, dependency, and rate controls are relevant?
- What security evidence is sufficient for this scope and risk?
- When must the agent stop for human authority?

## Do not load when

Do not load for code with no plausible security exposure merely to produce ceremony. Do not treat this reference as a universal compliance standard or a substitute for a confirmed organization, legal, or regulatory policy.

## Security context

Start from observed and approved context:

1. assets and outcomes to protect;
2. actors, identities, roles, tenants, ownership, and privilege levels;
3. entry/exit points and trust boundaries;
4. sensitive data classification, purpose, retention, and allowed recipients;
5. attacker or misuse capabilities relevant to the boundary;
6. plausible abuse, partial failure, and recovery paths;
7. existing controls and current evidence;
8. confirmed policies and explicitly `UNKNOWN` obligations.

Use [Risk Engine](15-risk-engine.md) for scenario level, residual risk, and authority. Do not invent regulations, credentials, threat intelligence, or organizational policy.

## Contextual control areas

Select only applicable areas and connect each to a requirement, risk, threat, or acceptance criterion.

### Authentication and session

Confirm who or what establishes identity, credential/token lifecycle, session invalidation, expiration, replay resistance, recovery, and failure behavior. Authentication does not imply authorization. Do not log credentials or expose them in evidence.

### Authorization and privilege

Define and test `actor -> action -> resource -> conditions`. Cover allow and deny, ownership, cross-tenant access, state-dependent permission, administrative paths, delegation, revocation, default deny, and the actual enforcement point. UI hiding is not authorization.

### Input, output, and injection

Validate at trust boundaries with type, shape, size, encoding, allowed values, and safe error behavior. Consider SQL/command/template injection, cross-site scripting, cross-site request forgery, server-side request forgery, path traversal, unsafe deserialization, header/redirect manipulation, and resource exhaustion only where the technology and flow make them plausible.

Encode output for its destination. Error messages and APIs must not disclose secrets, internals, or unauthorized resource existence.

### Files, uploads, and network destinations

For file operations, constrain names, paths, extensions/content, size, storage location, permissions, lifecycle, scanning policy if confirmed, and serving behavior. Do not trust filename or MIME declaration alone. For outbound requests, constrain destinations and protocols, handle redirects/DNS behavior where material, enforce timeout/size limits, and prevent internal-resource access when relevant.

### Secrets and credentials

Use the project's approved secret mechanism. Never hard-code, print, persist in framework state, paste into tasks, or fabricate secret values. Credential handling is a canonical human-stop trigger; ask only for the authorization or delivery mechanism needed, not for unnecessary secret disclosure.

### Personal and sensitive data

Minimize collection, propagation, storage, logs, fixtures, and outputs. Use synthetic test data. Define access, redaction, retention, deletion, export, backup implications, and audit events from confirmed requirements. Privacy claims without policy/evidence remain `UNKNOWN`.

### Logging and audit trail

Security-relevant events need actor, action, resource, result, timestamp, and correlation as applicable. Protect log integrity and access; avoid tokens, passwords, full sensitive payloads, and excessive PII. Test both useful detection and redaction.

### Dependencies and supply chain

Inspect the actual manifest/lockfile, source, version, support status, permissions, build/install scripts, and project policy. A scanner finding is evidence to assess, not automatic exploitability or safety. Avoid adding a dependency when a maintained existing or standard-library solution is sufficient.

### Abuse resistance and availability

Consider rate/size limits, enumeration, replay, automation, privilege escalation, expensive work, concurrency, queue amplification, and safe degradation. Define observability and response linked to user or operational impact.

## Engineering checkpoints

### PRD/SPEC

Make actors, permissions, sensitive assets, trust boundaries, abuse cases, control ownership, error semantics, observability, and recovery explicit when they affect product or architecture. Security-relevant design decisions belong in SPEC/ADR, not only tests.

### Build

Inspect existing security patterns and project instructions. Enforce controls at the correct boundary, preserve unrelated protections, use safe defaults, and review the complete change surface including callers, consumers, config, deployment, logs, and data.

### Verification

Derive tests from concrete controls:

- allow and deny by actor/resource/condition;
- cross-tenant/ownership and revoked privilege;
- malformed, oversized, encoded, and boundary input;
- injection or destination constraints that are plausible for the stack;
- replay, rate, idempotency, and concurrency;
- secret/PII exposure in response, logs, errors, and artifacts;
- audit event and redaction;
- dependency/config failure and safe recovery.

Record scope, environment, procedure, result, artifacts, and limitations. A static scanner, absence of a finding, or one passing authorization test never proves “the system is secure.”

### Incident/Audit

Prioritize containment, credential or access revocation through authorized mechanisms, evidence preservation, impact assessment, and verified recovery. Avoid destructive “cleanup” that erases forensic evidence. Route findings through [Audit and Evolution](13-audit-evolution.md).

## Human decisions and safety

Stop before security-sensitive decisions outside approved design, credential handling, production-destructive response, uncertain data deletion, privilege expansion, or residual HIGH/CRITICAL acceptance. Provide options, evidence, reversibility, containment, and recommendation. Continue safe inspection or test preparation while awaiting a decision.

If the relevant policy or threat context cannot be discovered, label it `UNKNOWN`; do not replace it with generic “best practices” presented as a confirmed requirement.
