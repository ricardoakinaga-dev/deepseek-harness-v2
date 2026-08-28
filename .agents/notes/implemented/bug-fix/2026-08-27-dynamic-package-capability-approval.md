# Agent Note: Gate dynamic package capabilities and host invocation ownership

Status: implemented

English | [中文](2026-08-27-dynamic-package-capability-approval.zh.md)

## Problem

Dynamic Cordis code can execute model-authored JavaScript in the Host process and can ask a browser page to load a Client half. A host-only definition previously bypassed the request-and-approval path, and a Client `host.call` invocation identified only the Plugin and activation, so a caller with another Agent scope could address a live handler if it obtained those opaque identifiers.

## Decision

Model-originated host-only activations use the same approval request as Client-bearing activations. `allowUnapprovedHostRuns` defaults to `false` and is reserved for explicit trusted compatibility or deterministic fixture configuration. The request carries `hasClientHalf`, so a browser page can approve a host-only activation without fetching nonexistent Client source; direct user runs remain their own authorization.

The `invoke` Remote method is Agent-scoped. The browser runner forwards the Agent identity associated with the loaded half, and the Host checks the registry ownership before comparing the activation id or dispatching the handler. Cross-Agent calls return a typed `not-owned` refusal and never execute the handler. Dynamic Host and Client guards also reject undeclared access to sensitive harness services; ordinary optional service reads retain their existing teaching behavior.

## Alternatives considered

**Require approval only when a Client half exists.** Rejected because Host code executes with process capabilities even when no browser contribution is present; the absence of a Client half is not a lower-risk execution mode.

**Authorize invocation with Plugin and run identifiers alone.** Rejected because those identifiers locate a process-local record but do not prove that the requesting Agent owns it.

**Remove all trusted host-only startup paths.** Rejected because explicitly composed local fixtures and non-model compatibility callers need a visible opt-in while the model-facing default remains fail-closed.

## Consequences

Dynamic package activation can now remain pending until a user decision, and existing trusted examples must state their compatibility opt-in. Browser-side host calls carry one additional scoped identity through the Remote API. Ownership failures are observable and teach the package author what was refused without leaking another Agent's handler result. This remains process-local capability mediation; `node:vm` and the Cordis scope system are not independent OS security boundaries.

The VM also disables string and WebAssembly code generation and protects host callables, service proxies, and returned objects with a sandbox-realm membrane. This closes ordinary `constructor`-based escapes through the VM globals, harness helpers, context façade, and injected-service methods. It does not turn in-process VM execution into process or OS isolation.

## Verification

Focused Host and Client runner suites cover approval for host-only packages, the no-Client approval path, sensitive undeclared service rejection, cross-Agent invocation refusal, stale runs, handler failures, and the existing load and teardown lifecycle. Generated Remote and inspection catalogs must be regenerated after the signature change.
