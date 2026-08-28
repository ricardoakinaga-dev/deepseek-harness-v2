/**
 * URL validation and content-type classification for the local HTTP(S) fetch
 * provider — the pure, network-free half. The provider's `fetch()` composes
 * these with transport (redirect following, byte caps, decoding).
 *
 * @module @deepseek-ai/dsh-web-fetch-http/policy
 */

import { WebError } from '@deepseek-ai/dsh-web'
import { isIP } from 'node:net'
import type { LookupAddress } from 'node:dns'

/** The body kinds this provider decodes. */
export type FetchableKind = 'html' | 'text'

/** A DNS result whose address family has been checked against its text form. */
export interface ResolvedAddress {
  /** A bare IPv4 or IPv6 address, never a hostname. */
  readonly address: string
  /** The address family reported by the parser. */
  readonly family: 4 | 6
}

/**
 * Destination policy resolved by the plugin configuration. Host allowlists
 * use exact normalized hostnames; CIDR entries use the address family they
 * declare. Metadata endpoints remain blocked regardless of the broad private
 * network setting.
 */
export interface EgressPolicy {
  /** Permit public addresses after DNS validation. Defaults to true. */
  readonly allowPublicInternet: boolean
  /** Permit private RFC1918/ULA/CGNAT addresses after DNS validation. */
  readonly allowPrivateNetworks: boolean
  /** Exact hostnames allowed when `allowedHosts` is non-empty. */
  readonly allowedHosts: readonly string[]
  /** Exact hostnames rejected before DNS resolution. */
  readonly blockedHosts: readonly string[]
  /** Address ranges explicitly allowed after the hard safety checks. */
  readonly allowedCidrs: readonly string[]
  /** Address ranges rejected before the allow decision. */
  readonly blockedCidrs: readonly string[]
}

/** Partial, serializable form accepted by plugin configuration. */
export interface EgressPolicyInput {
  /** Permit public addresses; defaults to true. */
  allowPublicInternet?: boolean
  /** Permit private RFC1918, CGNAT, and IPv6 ULA addresses; defaults to false. */
  allowPrivateNetworks?: boolean
  /** Exact hostnames admitted when the list is non-empty. */
  allowedHosts?: string[]
  /** Exact hostnames rejected before DNS resolution. */
  blockedHosts?: string[]
  /** Address ranges explicitly admitted after hard safety checks. */
  allowedCidrs?: string[]
  /** Address ranges rejected before the allow decision. */
  blockedCidrs?: string[]
}

/** Default policy: public internet only, with private and special destinations denied. */
export const DEFAULT_EGRESS_POLICY: EgressPolicy = Object.freeze({
  allowPublicInternet: true,
  allowPrivateNetworks: false,
  allowedHosts: Object.freeze([]),
  blockedHosts: Object.freeze([]),
  allowedCidrs: Object.freeze([]),
  blockedCidrs: Object.freeze([]),
})

/**
 * Resolve and validate the serializable egress policy at plugin construction.
 * @param input - configured policy fields, or an already resolved policy.
 * @returns the normalized immutable egress policy.
 */
export function resolveEgressPolicy(input: EgressPolicyInput | EgressPolicy = {}): EgressPolicy {
  const allowPublicInternet = readBoolean('allowPublicInternet', input.allowPublicInternet, DEFAULT_EGRESS_POLICY.allowPublicInternet)
  const allowPrivateNetworks = readBoolean('allowPrivateNetworks', input.allowPrivateNetworks, DEFAULT_EGRESS_POLICY.allowPrivateNetworks)
  const allowedHosts = normalizeHostList('allowedHosts', input.allowedHosts)
  const blockedHosts = normalizeHostList('blockedHosts', input.blockedHosts)
  const allowedCidrs = normalizeCidrList('allowedCidrs', input.allowedCidrs)
  const blockedCidrs = normalizeCidrList('blockedCidrs', input.blockedCidrs)
  return Object.freeze({
    allowPublicInternet,
    allowPrivateNetworks,
    allowedHosts: Object.freeze(allowedHosts),
    blockedHosts: Object.freeze(blockedHosts),
    allowedCidrs: Object.freeze(allowedCidrs),
    blockedCidrs: Object.freeze(blockedCidrs),
  })
}

const ALWAYS_BLOCKED_IPV4_RANGES: readonly (readonly [number, number])[] = [
  [ipv4(0, 0, 0, 0), ipv4(0, 255, 255, 255)],
  [ipv4(127, 0, 0, 0), ipv4(127, 255, 255, 255)],
  [ipv4(169, 254, 0, 0), ipv4(169, 254, 255, 255)],
  [ipv4(192, 0, 0, 0), ipv4(192, 0, 0, 255)],
  [ipv4(192, 0, 2, 0), ipv4(192, 0, 2, 255)],
  [ipv4(192, 31, 196, 0), ipv4(192, 31, 196, 255)],
  [ipv4(192, 52, 193, 0), ipv4(192, 52, 193, 255)],
  [ipv4(192, 88, 99, 0), ipv4(192, 88, 99, 255)],
  [ipv4(192, 175, 48, 0), ipv4(192, 175, 48, 255)],
  [ipv4(198, 18, 0, 0), ipv4(198, 19, 255, 255)],
  [ipv4(198, 51, 100, 0), ipv4(198, 51, 100, 255)],
  [ipv4(203, 0, 113, 0), ipv4(203, 0, 113, 255)],
  [ipv4(224, 0, 0, 0), ipv4(255, 255, 255, 255)],
]

const PRIVATE_IPV4_RANGES: readonly (readonly [number, number])[] = [
  [ipv4(10, 0, 0, 0), ipv4(10, 255, 255, 255)],
  [ipv4(100, 64, 0, 0), ipv4(100, 127, 255, 255)],
  [ipv4(172, 16, 0, 0), ipv4(172, 31, 255, 255)],
  [ipv4(192, 168, 0, 0), ipv4(192, 168, 255, 255)],
]

const CLOUD_METADATA_IPV4 = new Set([
  ipv4(100, 100, 100, 200),
  ipv4(168, 63, 129, 16),
  ipv4(169, 254, 169, 253),
  ipv4(169, 254, 169, 254),
])

/**
 * Validate every address returned for one hostname before a connection is
 * attempted. A single blocked result rejects the complete set, including a
 * mixed public/private answer, so a resolver cannot choose a permissive arm.
 *
 * @param addresses - all A/AAAA results for one hostname.
 * @param policy - egress policy applied to every resolved address.
 * @param hostname - optional hostname used for explicit-host exceptions.
 * @returns normalized addresses safe for the provider's pinned transport.
 */
export function validateResolvedAddresses(
  addresses: readonly LookupAddress[],
  policy: EgressPolicy = DEFAULT_EGRESS_POLICY,
  hostname?: string,
): readonly ResolvedAddress[] {
  if (addresses.length === 0) {
    throw new WebError('destination did not resolve to an address', 'WEB_PROVIDER_ERROR')
  }
  const normalized: ResolvedAddress[] = []
  for (const candidate of addresses) {
    const parsed = parseIpAddress(candidate.address)
    if (parsed === undefined || parsed.family !== candidate.family) {
      throw new WebError('destination resolution returned an invalid address', 'WEB_PROVIDER_ERROR')
    }
    if (!isAllowedParsedIp(parsed, policy, hostname !== undefined && isExplicitlyAllowedHostname(hostname, policy))) {
      throw blockedDestination()
    }
    normalized.push({ address: stripIpv6Brackets(candidate.address), family: parsed.family })
  }
  return normalized
}

/**
 * Return whether an address is private, special-use, multicast, unspecified,
 * a known cloud metadata endpoint, or syntactically invalid. This function is
 * also used for the connected peer, not only for DNS results.
 *
 * @param address - a bare or bracketed IPv4/IPv6 address.
 * @param policy - egress policy applied to the address.
 * @param hostname - optional hostname used for explicit-host exceptions.
 * @returns true when the address must not receive an HTTP request.
 */
export function isBlockedIpAddress(
  address: string,
  policy: EgressPolicy = DEFAULT_EGRESS_POLICY,
  hostname?: string,
): boolean {
  const parsed = parseIpAddress(address)
  const explicitHost = hostname !== undefined && isExplicitlyAllowedHostname(hostname, policy)
  return parsed === undefined || !isAllowedParsedIp(parsed, policy, explicitHost)
}

/**
 * Return whether a hostname is a well-known local-name alias that can be
 * rejected without consulting DNS.
 *
 * @param hostname - URL hostname without a port.
 * @returns true for localhost aliases.
 */
export function isBlockedHostname(hostname: string): boolean {
  const normalized = hostname.toLowerCase().replace(/\.$/, '')
  return normalized === 'localhost'
    || normalized.endsWith('.localhost')
    || normalized === 'localhost.localdomain'
    || normalized === 'ip6-localhost'
    || normalized === 'ip6-loopback'
}

/**
 * Check that a connected peer is the validated address selected for the
 * request. IPv4-mapped IPv6 peers compare equal to their IPv4 address after
 * normalization, while a different or blocked peer fails closed.
 *
 * @param expected - the address selected from the validated DNS result.
 * @param actual - the socket's reported remote address.
 * @param policy - egress policy applied to both peer addresses.
 * @param hostname - optional hostname used for explicit-host exceptions.
 * @returns true only when the peer is the same allowed IP address.
 */
export function isAllowedPeerAddress(
  expected: ResolvedAddress,
  actual: string | undefined,
  policy: EgressPolicy = DEFAULT_EGRESS_POLICY,
  hostname?: string,
): boolean {
  if (actual === undefined) return false
  const expectedParsed = parseIpAddress(expected.address)
  const actualParsed = parseIpAddress(actual)
  if (expectedParsed === undefined || actualParsed === undefined) return false
  const explicitHost = hostname !== undefined && isExplicitlyAllowedHostname(hostname, policy)
  if (!isAllowedParsedIp(expectedParsed, policy, explicitHost)) return false
  if (!isAllowedParsedIp(actualParsed, policy, explicitHost)) return false
  return sameParsedIp(expectedParsed, actualParsed)
}

/**
 * Validate a request URL against the basic transport hygiene the provider
 * enforces before any network access: http(s) only, no embedded credentials,
 * bounded length, and direct local/special IP destinations blocked. Returns
 * the parsed `URL`. Throws {@link WebError} otherwise. Hostname resolution is
 * asynchronous and is enforced by the provider before its transport runs.
 *
 * @param input - the raw URL string from the fetch request.
 * @param maxUrlLength - inclusive upper bound on `input`'s length.
 * @param policy - egress policy applied to the URL's direct destination.
 * @returns the parsed `URL`.
 */
export function validateFetchUrl(
  input: string,
  maxUrlLength: number,
  policy: EgressPolicy = DEFAULT_EGRESS_POLICY,
): URL {
  if (input.length > maxUrlLength) {
    throw new WebError(`URL exceeds the maximum length of ${maxUrlLength}`, 'WEB_INVALID_URL')
  }
  let url: URL
  try {
    url = new URL(input)
  } catch (error: unknown) {
    throw new WebError('invalid URL', 'WEB_INVALID_URL', { cause: error })
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new WebError(`unsupported URL scheme "${url.protocol}" (only http and https are allowed)`, 'WEB_INVALID_URL')
  }
  if (url.username.length > 0 || url.password.length > 0) {
    throw new WebError('credentials in URLs are not allowed', 'WEB_BLOCKED_URL')
  }
  const hostname = stripIpv6Brackets(url.hostname)
  if (isBlockedHostname(hostname) || !isAllowedHostname(hostname, policy)
    || (isIP(hostname) !== 0 && isBlockedIpAddress(hostname, policy, hostname))) {
    throw blockedDestination()
  }
  return url
}

/**
 * Two URLs are same-origin when scheme, hostname, and port match. A redirect
 * that crosses origins is refused so each new origin requires a fresh tool call
 * (and thus a fresh provider/permission decision).
 *
 * @param a - one of the two URLs to compare.
 * @param b - the other URL to compare.
 * @returns true when `a` and `b` share scheme, hostname, and port.
 */
export function isSameOrigin(a: URL, b: URL): boolean {
  return a.protocol === b.protocol && a.hostname === b.hostname && a.port === b.port
}

/**
 * Classify a response `Content-Type` into a decodable body kind, or `undefined`
 * for an unsupported (e.g. binary) type. `text/html` and `application/xhtml+xml`
 * are `html`; other `text/*` plus a few structured text types are `text`.
 *
 * @param contentType - the raw `Content-Type` header, or `null` when the
 *   response carries none (unsupported).
 * @returns the decodable kind, or `undefined` for an unsupported type.
 */
export function classifyContentType(contentType: string | null): FetchableKind | undefined {
  const mime = (contentType ?? '').replace(/;.*$/s, '').trim().toLowerCase()
  if (mime === 'text/html' || mime === 'application/xhtml+xml') return 'html'
  if (mime.startsWith('text/')) return 'text'
  if (mime === 'application/json' || mime === 'application/xml' || mime.endsWith('+json') || mime.endsWith('+xml')) return 'text'
  return undefined
}

/**
 * Extract the `charset` parameter from a response `Content-Type`, lower-cased,
 * or `undefined` when absent. The provider feeds this label to `TextDecoder`
 * so a non-UTF-8 response is decoded with its declared encoding rather than
 * silently mangled into replacement characters.
 *
 * @param contentType - the raw `Content-Type` header, or `null` when the
 *   response carries none.
 * @returns the lower-cased charset label, or `undefined` when none is declared.
 */
export function parseCharset(contentType: string | null): string | undefined {
  const match = /;\s*charset\s*=\s*"?([^";]+)"?/i.exec(contentType ?? '')
  return match?.[1]?.trim().toLowerCase()
}

/**
 * Build a `TextDecoder` for the declared charset, falling back to UTF-8 when
 * none is declared. Throws {@link WebError} `WEB_UNSUPPORTED_CONTENT_TYPE` when
 * the label is present but not a charset `TextDecoder` recognizes — better to
 * fail loudly than return mojibake.
 *
 * @param charset - the declared charset label (from {@link parseCharset}), or
 *   `undefined` to default to UTF-8.
 * @returns a decoder for the declared (or defaulted) encoding.
 */
export function decoderForCharset(charset: string | undefined): TextDecoder {
  if (charset === undefined) return new TextDecoder('utf-8')
  try {
    return new TextDecoder(charset)
  } catch (error: unknown) {
    throw new WebError(`unsupported charset "${charset}"`, 'WEB_UNSUPPORTED_CONTENT_TYPE', { cause: error })
  }
}

/** Construct the one public error used for all blocked destination classes. */
function blockedDestination(): WebError {
  return new WebError('destination is blocked by the egress policy', 'WEB_BLOCKED_URL')
}

/** Convert an IPv4 tuple to an unsigned 32-bit value. */
function ipv4(a: number, b: number, c: number, d: number): number {
  return (((a * 256 + b) * 256 + c) * 256 + d) >>> 0
}

interface ParsedIp {
  readonly family: 4 | 6
  readonly bytes: Uint8Array
}

/** Parse an address without trusting a resolver-provided family label. */
function parseIpAddress(address: string): ParsedIp | undefined {
  const unbracketed = stripIpv6Brackets(address)
  const family = isIP(unbracketed)
  if (family === 4) {
    const bytes = parseIpv4Bytes(unbracketed)
    /* v8 ignore next -- node:net isIP only returns 4 for a parseable dotted IPv4 address. */
    return bytes === undefined ? undefined : { family: 4, bytes }
  }
  if (family === 6) {
    const bytes = parseIpv6Bytes(unbracketed)
    /* v8 ignore next -- node:net isIP only returns 6 for a parseable IPv6 address. */
    return bytes === undefined ? undefined : { family: 6, bytes }
  }
  return undefined
}

/** Remove URL-style brackets from an IPv6 address before socket use. */
function stripIpv6Brackets(address: string): string {
  return address.startsWith('[') && address.endsWith(']') ? address.slice(1, -1) : address
}

/** Parse a canonical IPv4 address into four bytes. */
function parseIpv4Bytes(address: string): Uint8Array | undefined {
  const parts = address.split('.')
  /* v8 ignore next -- node:net isIP has already accepted the four-part IPv4 grammar. */
  if (parts.length !== 4) return undefined
  const bytes = parts.map(part => Number(part))
  /* v8 ignore next -- node:net isIP has already accepted each decimal byte. */
  if (bytes.some(value => !Number.isInteger(value) || value < 0 || value > 255)) return undefined
  return Uint8Array.from(bytes)
}

/** Parse the IPv6 grammar accepted by `net.isIP`, including an IPv4 tail. */
function parseIpv6Bytes(address: string): Uint8Array | undefined {
  const halves = address.split('::')
  /* v8 ignore next -- node:net isIP has already accepted at most one compression marker. */
  if (halves.length > 2) return undefined
  const leftPart = halves[0] as string
  const rightPart = halves[1] as string
  const left = leftPart === '' ? [] : parseIpv6Groups(leftPart.split(':'))
  const right = halves.length === 2 && rightPart !== '' ? parseIpv6Groups(rightPart.split(':')) : []
  /* v8 ignore next -- node:net isIP has already accepted both IPv6 group lists. */
  if (left === undefined || right === undefined) return undefined
  const present = left.length + right.length
  const zeroGroups = halves.length === 2 ? 8 - present : 0
  /* v8 ignore next -- node:net isIP has already accepted the IPv6 group count. */
  if (zeroGroups < 0 || (halves.length === 1 && present !== 8) || (halves.length === 2 && zeroGroups === 0)) return undefined
  const groups = [...left, ...Array.from({ length: zeroGroups }, () => 0), ...right]
  /* v8 ignore next -- the validated group count expands to exactly eight groups. */
  if (groups.length !== 8) return undefined
  const bytes = new Uint8Array(16)
  groups.forEach((group, index) => {
    bytes[index * 2] = group >>> 8
    bytes[index * 2 + 1] = group & 0xff
  })
  return bytes
}

/** Parse IPv6 hextets, expanding a final dotted-quad into two groups. */
function parseIpv6Groups(groups: readonly string[]): number[] | undefined {
  const parsed: number[] = []
  for (const group of groups) {
    if (group.includes('.')) {
      const bytes = parseIpv4Bytes(group)
      /* v8 ignore next -- node:net isIP has already accepted the IPv4 tail. */
      if (bytes === undefined || group !== groups[groups.length - 1]) return undefined
      parsed.push(((bytes[0] as number) << 8) | (bytes[1] as number), ((bytes[2] as number) << 8) | (bytes[3] as number))
      continue
    }
    /* v8 ignore next -- node:net isIP has already accepted every IPv6 hextet. */
    if (!/^[0-9a-f]{1,4}$/i.test(group)) return undefined
    parsed.push(Number.parseInt(group, 16))
  }
  return parsed
}

/** Classify addresses that remain blocked even when private networks are enabled. */
function isHardBlockedParsedIp(parsed: ParsedIp): boolean {
  const first = parsed.bytes[0] as number
  const second = parsed.bytes[1] as number
  if (parsed.family === 4) return isHardBlockedIpv4(parsed.bytes)
  if (isIpv4Mapped(parsed.bytes)) return isHardBlockedIpv4(parsed.bytes.subarray(12))
  if (parsed.bytes.every(byte => byte === 0)) return true
  if (parsed.bytes.slice(0, 15).every(byte => byte === 0) && parsed.bytes[15] === 1) return true
  if (first === 0xfe && (second & 0xc0) === 0x80) return true
  if (first === 0xff) return true
  if (hasIpv6Prefix(parsed.bytes, [0x00, 0x64, 0xff, 0x9b, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00], 96)) return true
  if (hasIpv6Prefix(parsed.bytes, [0x00, 0x64, 0xff, 0x9b, 0x00, 0x01], 48)) return true
  if (hasIpv6Prefix(parsed.bytes, [0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00], 96)) return true
  if (hasIpv6Prefix(parsed.bytes, [0x01, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00], 64)) return true
  if (hasIpv6Prefix(parsed.bytes, [0x20, 0x01, 0x00, 0x01, 0x00, 0x00], 48)) return true
  if (hasIpv6Prefix(parsed.bytes, [0x20, 0x01, 0x0d, 0xb8], 32)) return true
  if (hasIpv6Prefix(parsed.bytes, [0x20, 0x01, 0x00, 0x00], 32)) return true
  if (hasIpv6Prefix(parsed.bytes, [0x20, 0x01, 0x00, 0x02, 0x00, 0x00], 48)) return true
  if (hasIpv6Prefix(parsed.bytes, [0x20, 0x01, 0x00, 0x10], 28)) return true
  if (hasIpv6Prefix(parsed.bytes, [0x20, 0x01, 0x00, 0x20], 28)) return true
  if (hasIpv6Prefix(parsed.bytes, [0x20, 0x02], 16)) return true
  if (hasIpv6Prefix(parsed.bytes, [0x3f, 0xff], 20)) return true
  return false
}

/** Classify IPv4 private, special-use, multicast, and metadata ranges. */
function isHardBlockedIpv4(bytes: Uint8Array): boolean {
  const value = ipv4(bytes[0] as number, bytes[1] as number, bytes[2] as number, bytes[3] as number)
  return CLOUD_METADATA_IPV4.has(value) || ALWAYS_BLOCKED_IPV4_RANGES.some(([start, end]) => value >= start && value <= end)
}

/** Return true for RFC1918, CGNAT, and IPv6 ULA destinations. */
function isPrivateNetworkParsedIp(parsed: ParsedIp): boolean {
  if (parsed.family === 4) return isPrivateIpv4(parsed.bytes)
  if (isIpv4Mapped(parsed.bytes)) return isPrivateIpv4(parsed.bytes.subarray(12))
  return (((parsed.bytes[0] as number) & 0xfe) === 0xfc)
}

/** Classify the configurable IPv4 private ranges. */
function isPrivateIpv4(bytes: Uint8Array): boolean {
  const value = ipv4(bytes[0] as number, bytes[1] as number, bytes[2] as number, bytes[3] as number)
  return PRIVATE_IPV4_RANGES.some(([start, end]) => value >= start && value <= end)
}

/** Apply hard safety checks, CIDR overrides, and broad public/private policy. */
function isAllowedParsedIp(parsed: ParsedIp, policy: EgressPolicy, explicitHost: boolean): boolean {
  if (isHardBlockedParsedIp(parsed)) return false
  if (matchesCidrList(parsed, policy.blockedCidrs)) return false
  if (matchesCidrList(parsed, policy.allowedCidrs)) return true
  if (isPrivateNetworkParsedIp(parsed)) return policy.allowPrivateNetworks
  return explicitHost || policy.allowPublicInternet
}

/** Apply exact host allow/block lists before DNS resolution. */
function isAllowedHostname(hostname: string, policy: EgressPolicy): boolean {
  const normalized = normalizeHostname(hostname)
  if (policy.blockedHosts.includes(normalized)) return false
  return policy.allowedHosts.length === 0 || policy.allowedHosts.includes(normalized)
}

/** Return whether the exact host allowlist explicitly admits this hostname. */
function isExplicitlyAllowedHostname(hostname: string, policy: EgressPolicy): boolean {
  return policy.allowedHosts.includes(normalizeHostname(hostname))
}

/** Normalize a configured or URL hostname for exact policy comparisons. */
function normalizeHostname(hostname: string): string {
  return stripIpv6Brackets(hostname).toLowerCase().replace(/\.$/, '')
}

/** Read a boolean option without silently accepting a malformed config value. */
function readBoolean(name: string, value: boolean | undefined, fallback: boolean): boolean {
  if (value === undefined) return fallback
  if (typeof value !== 'boolean') throw new Error(`web-fetch-http: ${name} must be a boolean`)
  return value
}

/** Normalize and validate a configured exact-host list. */
function normalizeHostList(name: string, values: readonly string[] | undefined): string[] {
  if (values === undefined) return []
  if (!Array.isArray(values)) throw new Error(`web-fetch-http: ${name} must be an array`)
  return values.map((value, index) => {
    if (typeof value !== 'string') throw new Error(`web-fetch-http: ${name}[${index}] must be a string`)
    const normalized = normalizeHostname(value.trim())
    if (normalized.length === 0 || normalized.includes('*') || normalized.includes('/') || normalized.includes('@')) {
      throw new Error(`web-fetch-http: ${name}[${index}] must be an exact hostname`)
    }
    if (isIP(normalized) === 0) {
      try {
        const parsed = new URL(`http://${normalized}`)
        if (parsed.hostname !== normalized || parsed.port.length > 0) throw new Error('not an exact hostname')
      } catch {
        throw new Error(`web-fetch-http: ${name}[${index}] must be an exact hostname`)
      }
    }
    return normalized
  })
}

/** Normalize and validate a configured CIDR list. */
function normalizeCidrList(name: string, values: readonly string[] | undefined): string[] {
  if (values === undefined) return []
  if (!Array.isArray(values)) throw new Error(`web-fetch-http: ${name} must be an array`)
  return values.map((value, index) => {
    if (typeof value !== 'string') throw new Error(`web-fetch-http: ${name}[${index}] must be a string`)
    const normalized = value.trim().toLowerCase()
    if (parseCidr(normalized) === undefined) throw new Error(`web-fetch-http: ${name}[${index}] must be a valid CIDR`)
    return normalized
  })
}

interface ParsedCidr {
  readonly address: ParsedIp
  readonly prefixLength: number
}

/** Parse one IPv4/IPv6 CIDR without accepting a host prefix or invalid length. */
function parseCidr(input: string): ParsedCidr | undefined {
  const parts = input.split('/')
  if (parts.length !== 2 || parts[0] === undefined || parts[1] === undefined || !/^\d+$/.test(parts[1])) return undefined
  const address = parseIpAddress(parts[0])
  if (address === undefined) return undefined
  const prefixLength = Number(parts[1])
  const max = address.family === 4 ? 32 : 128
  if (!Number.isInteger(prefixLength) || prefixLength < 0 || prefixLength > max) return undefined
  return { address, prefixLength }
}

/** Return whether an address belongs to any configured CIDR. */
function matchesCidrList(address: ParsedIp, cidrs: readonly string[]): boolean {
  return cidrs.some((cidr) => {
    const parsed = parseCidr(cidr)
    /* resolveEgressPolicy validates every configured CIDR before this path. */
    return parsed !== undefined && cidrContains(parsed, address)
  })
}

/** Compare one address against a parsed CIDR, including IPv4-mapped peers. */
function cidrContains(cidr: ParsedCidr, address: ParsedIp): boolean {
  const addressBytes = comparableCidrBytes(cidr.address, address)
  if (addressBytes === undefined) return false
  const prefixBytes = cidr.address.bytes
  const fullBytes = Math.floor(cidr.prefixLength / 8)
  for (let index = 0; index < fullBytes; index++) {
    if (addressBytes[index] !== prefixBytes[index]) return false
  }
  const remainingBits = cidr.prefixLength % 8
  return remainingBits === 0
    || (((addressBytes[fullBytes] as number) ^ (prefixBytes[fullBytes] as number)) >> (8 - remainingBits)) === 0
}

/** Select bytes in the CIDR family, translating IPv4-mapped IPv6 peers. */
function comparableCidrBytes(cidr: ParsedIp, address: ParsedIp): Uint8Array | undefined {
  if (cidr.family === address.family) return address.bytes
  if (cidr.family === 4 && address.family === 6 && isIpv4Mapped(address.bytes)) return address.bytes.subarray(12)
  return undefined
}

/** Return true for an IPv4-mapped IPv6 address. */
function isIpv4Mapped(bytes: Uint8Array): boolean {
  return bytes.slice(0, 10).every(byte => byte === 0) && bytes[10] === 0xff && bytes[11] === 0xff
}

/** Compare two parsed addresses, treating IPv4-mapped IPv6 as IPv4. */
function sameParsedIp(a: ParsedIp, b: ParsedIp): boolean {
  if (a.family === 4 && b.family === 4) return a.bytes.every((byte, index) => byte === b.bytes[index])
  if (a.family === 6 && b.family === 6) return a.bytes.every((byte, index) => byte === b.bytes[index])
  if (a.family === 6 && isIpv4Mapped(a.bytes) && b.family === 4) return a.bytes.subarray(12).every((byte, index) => byte === b.bytes[index])
  if (b.family === 6 && isIpv4Mapped(b.bytes) && a.family === 4) return b.bytes.subarray(12).every((byte, index) => byte === a.bytes[index])
  return false
}

/** Match a byte prefix of an IPv6 address. */
function hasIpv6Prefix(bytes: Uint8Array, prefix: readonly number[], bits: number): boolean {
  const fullBytes = Math.floor(bits / 8)
  for (let index = 0; index < fullBytes; index++) {
    if (bytes[index] !== prefix[index]) return false
  }
  const remainingBits = bits % 8
  return remainingBits === 0
    || ((bytes[fullBytes] as number) >> (8 - remainingBits)) === ((prefix[fullBytes] as number) >> (8 - remainingBits))
}
