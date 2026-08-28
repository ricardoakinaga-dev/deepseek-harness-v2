# Current security

English | [中文](security-current.zh.md)

The extension security declaration distinguishes trust and isolation, and parsing rejects the unsafe combination of `trust: untrusted` with `isolation: in-process`. The current VM host remains cooperative containment; it is not a substitute for process, syscall, network, resource, or descendant-lifetime isolation.

The local sandbox provider applies configured filesystem and subprocess policy with fail-closed admission where its platform primitive is unavailable. It does not yet prove hostile JavaScript, network denial, CPU or memory ceilings, descendant cleanup, or crash containment for every supported host.

Model output, tool arguments, dynamic source, remote messages, and imported files remain untrusted data. Approval, profile composition, self-modification, publication, retention, and privilege changes require their owning controls; prompt text cannot grant them. The detailed limits and current evidence are in [plugin extensions](../security/plugin-extensions.md), [defensive patterns](../defensive-patterns.md), and [Phase 3 isolation](../engineering/production-boundary/03-plugin-isolation.md).
