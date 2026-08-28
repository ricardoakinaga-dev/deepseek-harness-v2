# Phase 3 plugin and extension isolation

English | [中文](03-plugin-isolation.zh.md)

The current dynamic Host runner uses `node:vm`, a guarded Context façade, approval events, and a realm membrane. These controls reduce accidental access and contain ordinary mistakes, but they do not establish an OS security boundary: approved code still runs in the harness process and can use the services made available to it.

## Trust levels

| Level | Meaning | Admission rule |
|---|---|---|
| `cooperative-vm` | In-process VM and membrane; suitable for first-party or reviewed code. | Explicitly labelled; never described as hostile-code isolation. |
| `confined-process` | Separate process with versioned IPC, scrubbed environment, resource limits, and tree-scoped teardown. | Requires a functional process runner and fail-closed handshake. |
| `native-os` | Process confinement backed by the host's supported kernel or OS mechanism. | Requires platform-specific hostile-fixture evidence. |
| `unavailable` | The selected level cannot be established on this host. | Refuse activation; do not silently downgrade. |

## Minimal extension

The extension point is the runner's Service Provider, not a second policy hidden inside the model tool. A process runner must receive an immutable package identity, an explicit capability manifest, and bounded budgets. IPC accepts only versioned JSON messages with request ids, message size limits, and a terminal handshake. It must not forward ambient credentials, arbitrary Context objects, or an unbounded file descriptor set.

The Host runner remains the owner of Cordis registration and session attribution. The isolated child may request declared operations; the Host validates ownership, policy, size, deadline, and cancellation before dispatching them. A child exit, protocol violation, deadline, or descendant that survives teardown is a failed activation. No handler or tool registration is published before the activation commit point.

## Acceptance evidence

- Filesystem, network, process visibility, descendant creation, deadline, output-size, signal, and crash fixtures run on each supported native host.
- A missing or failing runner produces a structured `unavailable` result and leaves no active fiber, handler, child, or pending request.
- IPC fuzz and replay tests reject unknown versions, duplicate responses, wrong run identities, oversized frames, malformed JSON, and late messages.
- The existing VM tests remain defense-in-depth tests; they do not raise the trust level by themselves.
