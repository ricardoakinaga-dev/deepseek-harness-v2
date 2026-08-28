# @deepseek-ai/dsh-extension-security

English | [中文](README.zh.md)

`@deepseek-ai/dsh-extension-security` validates the closed security metadata used by installable bundles and local skills, computes deterministic SHA-256 directory digests over published files (excluding package-manager `node_modules`), and checks profile integrity pins.

The helpers validate declarations and admission policy; in-process JavaScript can still access any authority available to its host. Untrusted executable extensions cannot declare `in-process`; `process` isolation is therefore metadata that the current bundle loader rejects until a real process provider exists.

## Model Experience

### Extension admission

#### What the model sees

There is no direct model-visible API. Validated `security` metadata decides whether a bundle or skill loads before its tools or instructions enter a session.

#### Token effect

Admission metadata consumes no model tokens; admitted extensions may add their own prompts, schemas, or results.

#### KV Cache effect

This package does not change cache keys or cache contents. The admitted extension's model-visible declarations determine any later cache effect.

## Known Limitations and Deferred Work

- Manifest validation and integrity pins do not sandbox in-process JavaScript or prove runtime behavior. A process-isolated provider and host-level capability enforcement remain required before untrusted executable extensions can be admitted.
