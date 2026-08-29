# @deepseek-ai/dsh-workflow-control-file

English | [中文](README.zh.md)

Local JSON persistence provider and registry for the host-side `WorkflowController` from [`@deepseek-ai/dsh-workflow`](../workflow/README.md). The package is a provider sibling, so the workflow Service Definition remains independent of Node filesystem APIs.

## Provider contract

`FileWorkflowControlPersistence` stores one versioned workflow-control record per file. `load()` returns a parsed record or `null` only when the file is absent. `save(record, expected)` acquires the repository's cross-process writer lock, re-reads the file, and rejects a stale expectation with `WORKFLOW_FENCED` before using atomic rename to publish the next JSON document. `withExclusive(operation)` holds that same lock for the transaction callback; the workflow controller uses it to fence a competing owner through `running` publication and synchronous engine start.

`FileWorkflowControlRegistry` is the Cordis provider for `ctx.workflowControlRegistry`. Its `open(id)` maps one branded control id to a private JSON file, `list()` validates and returns canonical records in deterministic order, and `requestCancel(id, reason?)` records an operator cancellation without using the live owner's token. The base bundle mounts this registry at `$DSH_HOME/workflow-controls`.

New files and created parent directories request `0600` and `0700` permissions. Existing POSIX records with group or other permission bits, symbolic links, non-regular paths, malformed JSON, and non-object JSON are rejected. The provider does not treat an unreadable or malformed existing file as an empty workflow.

The provider proves durable local record reopen, conditional replacement, registry discovery, and owner-independent cancellation intent. It does not provide fsync-backed power-loss durability, distributed consensus, lock orphan recovery, session-event integration, live-run rehydration, encryption, key management, or exactly-once external effects. A product composition must supply those policies before exposing workflow resume or claiming restart recovery; the storage-only `workflow status` and `workflow cancel` commands do not rehydrate a worker.

## Model Experience

### Host workflow control

#### What the model sees

The provider reaches the model only through the host-side `WorkflowController`; it performs no model request.

#### Token effect

No direct token effect; the controller and its consumer own model request assembly.

#### KV Cache effect

No direct invalidation; the workflow controller owns request identity and persistence semantics.

## Known Limitations and Deferred Work

- **Local registry** — `FileWorkflowControlPersistence` owns one file and the registry enumerates control records, but it does not discover session lineage or reconstruct workflow runs.
- **Local coordination** — file locking protects writers that use this provider on one shared filesystem; it is not a cross-host consensus protocol.
- **Crash recovery** — a record can be reopened, but a live worker and its parent Agent are not reconstructed from the file.

See the [workflow service definition](../workflow/README.md) for the controller record and lifecycle contract.
