/**
 * Small, dependency-free redaction primitives for values that cross a durable,
 * telemetry, or diagnostic output path. The caller keeps the live value; this
 * package only creates a safe copy for observation.
 *
 * Object keys known to carry credentials are replaced wholesale. Other strings
 * have common header, query-parameter, and JWT forms scrubbed. Unknown values
 * are retained only when they can be represented as ordinary JSON data; callers
 * that require a strict object projection should use {@link redactJsonObject}.
 *
 * @module @deepseek-ai/dsh-redaction
 */

/** Marker used in safe copies where the original value must not be retained. */
export const REDACTED_VALUE = '[REDACTED]'

/** Stable object used when a durable JSON projection cannot be trusted. */
export const REDACTED_JSON_OBJECT = '{"redacted":true}'

const SENSITIVE_KEY_WORDS = new Set([
  'apikey',
  'accesskey',
  'access token',
  'accesstoken',
  'authorization',
  'authtoken',
  'bearer',
  'clientsecret',
  'cookie',
  'credential',
  'credentials',
  'csrftoken',
  'jwt',
  'password',
  'passwd',
  'passphrase',
  'privatekey',
  'proxyauthorization',
  'refreshtoken',
  'secret',
  'sessiontoken',
  'signature',
  'token',
  'webhooksecret',
])

const SENSITIVE_ASSIGNMENT = new RegExp([
  String.raw`((?!(?:auth(?:orization)?|proxy-authorization)\s*:\s*(?:bearer|basic)\s+)`,
  String.raw`(?:api[_-]?key|access[_-]?token|auth(?:orization)?|bearer|cookie|credential|csrf[_-]?token|`,
  String.raw`jwt|password|passwd|passphrase|private[_-]?key|proxy[_-]?authorization|refresh[_-]?token|`,
  String.raw`secret|session[_-]?token|signature|token)\s*[=:]\s*)(["']?)([^\s"'&,;}\]]+)\2`,
].join(''), 'giu')
const SENSITIVE_HEADER =
  /((?:authorization|proxy-authorization)\s*:\s*(?:bearer|basic)\s+)([^\s,;]+)/giu
const SENSITIVE_URL_QUERY = new RegExp([
  String.raw`([?&](?:api[_-]?key|access[_-]?token|auth(?:orization)?|credential|password|passwd|`,
  String.raw`private[_-]?key|refresh[_-]?token|secret|session[_-]?token|signature|token)=)([^&#\s]+)`,
].join(''), 'giu')
const JWT = /\beyJ[a-zA-Z0-9_-]{8,}\.[a-zA-Z0-9_-]{8,}\.[a-zA-Z0-9_-]{8,}\b/gu
const OPAQUE_PROVIDER_KEY = /\b(?:sk|dsk|xoxb|ghp|AIza)[-_][a-zA-Z0-9_-]{8,}\b/gu

/**
 * Return whether an object key conventionally names a credential or bearer.
 * Matching is case-insensitive and ignores separators so `api_key` and
 * `apiKey` have the same treatment.
 *
 * @param key - property or attribute name.
 * @returns true when the key is sensitive.
 */
export function isSensitiveKey(key: string): boolean {
  const normalized = key.toLowerCase().replaceAll(/[^a-z0-9]/gu, '')
  if (SENSITIVE_KEY_WORDS.has(normalized)) return true
  return normalized.endsWith('token')
    || normalized.endsWith('secret')
    || normalized.endsWith('apikey')
    || normalized.endsWith('password')
    || normalized.endsWith('privatekey')
    || normalized.endsWith('authorization')
}

/**
 * Scrub common secret-bearing text forms without changing ordinary prose.
 * This is intentionally conservative: arbitrary opaque secrets with no
 * recognizable label cannot be discovered from text without corrupting useful
 * diagnostics.
 *
 * @param text - diagnostic, URL, or attribute text.
 * @returns text with recognized secret values replaced by {@link REDACTED_VALUE}.
 */
export function redactSensitiveText(text: string): string {
  return text
    .replace(SENSITIVE_HEADER, (_match: string, prefix: string, value: string) =>
      `${prefix}${isRedactionMarker(value) ? value : REDACTED_VALUE}`)
    .replace(SENSITIVE_ASSIGNMENT, (_match: string, prefix: string, quote: string, value: string) =>
      `${prefix}${quote}${isRedactionMarker(value) ? value : REDACTED_VALUE}${quote}`)
    .replace(SENSITIVE_URL_QUERY, (_match: string, prefix: string) => `${prefix}${REDACTED_VALUE}`)
    .replace(JWT, REDACTED_VALUE)
    .replace(OPAQUE_PROVIDER_KEY, REDACTED_VALUE)
}

/**
 * Create a recursively redacted JSON-compatible copy of a value.
 *
 * @param value - value crossing an observation path.
 * @returns a copy with sensitive keys and recognized strings scrubbed.
 */
export function redactSensitiveValue(value: unknown): unknown {
  return redactValue(value, new WeakSet<object>())
}

/**
 * Redact a value and require the result to be a JSON object string. Invalid,
 * cyclic, or non-object inputs return the stable fail-closed placeholder.
 *
 * @param value - parsed or untrusted value to project.
 * @returns the original formatting when the parsed object needs no redaction,
 * otherwise a canonical safe JSON object string.
 */
export function redactJsonObject(value: unknown): string {
  const redacted = redactSensitiveValue(value)
  if (!isRecord(redacted)) return REDACTED_JSON_OBJECT
  return serializeJsonObject(redacted)
}

/**
 * Parse and redact a JSON object string. Malformed input never passes through.
 *
 * @param raw - raw JSON text from a model, process, or wire source.
 * @returns a safe JSON object string.
 */
export function redactJsonObjectText(raw: string): string {
  try {
    const parsed: unknown = JSON.parse(raw)
    if (!isRecord(parsed)) return REDACTED_JSON_OBJECT
    const redacted = redactSensitiveValue(parsed)
    if (JSON.stringify(parsed) === JSON.stringify(redacted)) return raw
    return serializeJsonObject(redacted as Record<string, unknown>)
  } catch {
    return REDACTED_JSON_OBJECT
  }
}

function redactValue(value: unknown, seen: WeakSet<object>): unknown {
  if (typeof value === 'string') return redactSensitiveText(value)
  if (value === null || typeof value === 'number' || typeof value === 'boolean') return value
  if (typeof value !== 'object') return REDACTED_VALUE
  seen.add(value)
  const output: unknown[] | Record<string, unknown> = Array.isArray(value) ? [] : {}
  const pending: Array<{ source: object; target: unknown[] | Record<string, unknown> }> = [{ source: value, target: output }]
  while (pending.length > 0) {
    const frame = pending.pop()
    /* v8 ignore next 2 -- the length guard guarantees a pending frame. */
    if (frame === undefined) continue
    if (Array.isArray(frame.source) && Array.isArray(frame.target)) {
      const source = frame.source as readonly unknown[]
      const target = frame.target
      for (let index = 0; index < source.length; index++) {
        target[index] = assignChild(source[index], target, pending, seen)
      }
      continue
    }
    const source = frame.source as Record<string, unknown>
    const target = frame.target as Record<string, unknown>
    for (const [key, item] of Object.entries(source)) {
      target[key] = isSensitiveKey(key)
        ? REDACTED_VALUE
        : assignChild(item, target, pending, seen)
    }
  }
  return output
}

function assignChild(
  value: unknown,
  _target: unknown[] | Record<string, unknown>,
  pending: Array<{ source: object; target: unknown[] | Record<string, unknown> }>,
  seen: WeakSet<object>,
): unknown {
  if (typeof value !== 'object' || value === null) return redactValue(value, seen)
  if (seen.has(value)) return REDACTED_VALUE
  seen.add(value)
  const child: unknown[] | Record<string, unknown> = Array.isArray(value) ? [] : {}
  pending.push({ source: value, target: child })
  return child
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isRedactionMarker(value: string): boolean {
  try {
    const decoded = decodeURIComponent(value)
    return decoded === REDACTED_VALUE
  } catch {
    return value === REDACTED_VALUE
  }
}

type SerializeTask =
  | { kind: 'value'; value: unknown }
  | { kind: 'text'; value: string }

function serializeJsonObject(value: Record<string, unknown>): string {
  const chunks: string[] = []
  const tasks: SerializeTask[] = [{ kind: 'value', value }]
  while (tasks.length > 0) {
    const task = tasks.pop()
    /* v8 ignore next 2 -- the length guard guarantees a pending serialization task. */
    if (task === undefined) continue
    if (task.kind === 'text') {
      chunks.push(task.value)
      continue
    }
    const current = task.value
    if (current === null) {
      chunks.push('null')
      continue
    }
    switch (typeof current) {
      case 'string':
        chunks.push(JSON.stringify(current))
        continue
      case 'boolean':
        chunks.push(current ? 'true' : 'false')
        continue
      case 'number':
        chunks.push(Number.isFinite(current) ? String(current) : 'null')
        continue
      case 'object':
        break
      /* v8 ignore next -- redaction converts every non-JSON leaf before serialization. */
      default:
        return REDACTED_JSON_OBJECT
    }
    if (Array.isArray(current)) {
      tasks.push({ kind: 'text', value: ']' })
      chunks.push('[')
      for (let index = current.length - 1; index >= 0; index--) {
        tasks.push({ kind: 'value', value: current[index] })
        if (index > 0) tasks.push({ kind: 'text', value: ',' })
      }
      continue
    }
    const object = current as Record<string, unknown>
    const keys = Object.keys(object)
    tasks.push({ kind: 'text', value: '}' })
    chunks.push('{')
    for (let index = keys.length - 1; index >= 0; index--) {
      // oxlint-disable-next-line typescript/no-non-null-assertion -- index is a valid position from Object.keys
      const key = keys[index]!
      tasks.push({ kind: 'value', value: object[key] })
      tasks.push({ kind: 'text', value: ':' })
      tasks.push({ kind: 'text', value: JSON.stringify(key) })
      if (index > 0) tasks.push({ kind: 'text', value: ',' })
    }
  }
  return chunks.join('')
}
