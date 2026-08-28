/**
 * URL validation and content-type classification for the local HTTP(S) fetch
 * provider — the pure, network-free half. The provider's `fetch()` composes
 * these with transport (redirect following, byte caps, decoding).
 *
 * @module @deepseek-ai/dsh-web-fetch-http/policy
 */

import { WebError } from '@deepseek-ai/dsh-web'
import { isIP } from 'node:net'

/** The body kinds this provider decodes. */
export type FetchableKind = 'html' | 'text'

/**
 * Validate a request URL against the transport hygiene the provider enforces
 * before any network access: http(s) only, no embedded credentials, and a
 * bounded length. Destination classification is separate because host names
 * require asynchronous DNS resolution.
 *
 * @param input - the raw URL string from the fetch request.
 * @param maxUrlLength - inclusive upper bound on `input`'s length.
 * @returns the parsed `URL`.
 */
export function validateFetchUrl(input: string, maxUrlLength: number): URL {
  if (input.length > maxUrlLength) {
    throw new WebError(`URL exceeds the maximum length of ${maxUrlLength}`, 'WEB_INVALID_URL')
  }
  let url: URL
  try {
    url = new URL(input)
  } catch (error: unknown) {
    throw new WebError(`invalid URL: ${input}`, 'WEB_INVALID_URL', { cause: error })
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new WebError(`unsupported URL scheme "${url.protocol}" (only http and https are allowed)`, 'WEB_INVALID_URL')
  }
  if (url.username.length > 0 || url.password.length > 0) {
    throw new WebError('credentials in URLs are not allowed', 'WEB_BLOCKED_URL')
  }
  return url
}

/**
 * Return whether an IP address is suitable for the public-fetch provider.
 * Special-use IPv4 and IPv6 ranges are rejected, including IPv4-mapped IPv6
 * addresses. The caller must still resolve host names and validate every
 * returned address; this function does not perform DNS.
 *
 * @param address - a literal IPv4 or IPv6 address without a URL port.
 * @returns `true` for an address outside the blocked special-use ranges.
 */
export function isPublicIp(address: string): boolean {
  const normalized = address.toLowerCase().replace(/^\[|\]$/g, '')
  const family = isIP(normalized)
  if (family === 4) return isPublicIpv4(normalized)
  if (family !== 6) return false

  const words = parseIpv6(normalized)
  if (words === undefined || words.length !== 8) return false
  const [w0, w1, w2, w3, w4, w5, w6, w7] = words as [number, number, number, number, number, number, number, number]
  if (w0 === 0 && w1 === 0 && w2 === 0 && w3 === 0 && w4 === 0 && w5 === 0 && w6 === 0 && (w7 === 0 || w7 === 1)) return false
  // IPv4-compatible addresses (`::a.b.c.d`) are obsolete, but URL parsers
  // and resolvers still accept them. Treat the embedded destination as the
  // address that would be reached instead of classifying the IPv6 spelling as
  // public. The all-zero prefix also covers `::/96` itself.
  if (w0 === 0 && w1 === 0 && w2 === 0 && w3 === 0 && w4 === 0 && w5 === 0) {
    return false
  }
  if ((w0 & 0xfe00) === 0xfc00) return false // fc00::/7, unique local
  if ((w0 & 0xffc0) === 0xfe80) return false // fe80::/10, link-local
  if ((w0 & 0xff00) === 0xff00) return false // ff00::/8, multicast
  if (w0 === 0x2001 && w1 === 0x0db8) return false // documentation
  if (w0 === 0x2001 && (w1 === 0x0000 || w1 === 0x0002 || w1 === 0x0010 || (w1 & 0xfff0) === 0x0020)) return false
  if (w0 === 0x2002) return false // 6to4 relay addresses are not a public origin
  if (w0 === 0x3fff && (w1 & 0xf000) === 0) return false // 3fff::/20, documentation
  if ((w0 & 0xffc0) === 0xfec0) return false // fec0::/10, deprecated site-local
  if (w0 === 0x0064 && w1 === 0xff9b) return false // 64:ff9b::/96, NAT64 well-known prefix

  // IPv4-mapped addresses carry an ordinary IPv4 destination and inherit its
  // policy. Keep this separate from the translated prefix below.
  if (w0 === 0 && w1 === 0 && w2 === 0 && w3 === 0 && w4 === 0 && w5 === 0xffff) {
    return isPublicIpv4(`${w6 >>> 8}.${w6 & 0xff}.${w7 >>> 8}.${w7 & 0xff}`)
  }

  // ::ffff:0:0/96 carries a translated destination, whose route is not
  // inferable from the literal alone.
  if (w0 === 0 && w1 === 0 && w2 === 0 && w3 === 0 && w4 === 0xffff && w5 === 0) {
    // `::ffff:0:0/96` is the IPv4-translated prefix, not an ordinary mapped
    // IPv4 literal. Refuse the whole prefix instead of trying to infer which
    // translator or route will interpret its final 32 bits.
    return false
  }
  return true
}

/** Return whether a dotted IPv4 address is outside special-use ranges. */
function isPublicIpv4(address: string): boolean {
  const octets = address.split('.').map(Number)
  if (octets.length !== 4 || octets.some(octet => !Number.isInteger(octet) || octet < 0 || octet > 255)) return false
  const [a, b, c] = octets as [number, number, number, number]
  if (a === 0 || a === 10 || a === 127 || a >= 224) return false
  if (a === 100 && b >= 64 && b <= 127) return false
  if (a === 169 && b === 254) return false
  if (a === 172 && b >= 16 && b <= 31) return false
  if (a === 192 && b === 0 && c === 0) return false
  if (a === 192 && b === 0 && c === 2) return false
  if (a === 192 && b === 168) return false
  if (a === 192 && b === 88 && c === 99) return false
  if (a === 198 && b >= 18 && b <= 19) return false
  if (a === 198 && b === 51 && c === 100) return false
  if (a === 203 && b === 0 && c === 113) return false
  return true
}

/** Parse an IPv6 literal into eight 16-bit words, accepting one embedded IPv4 tail. */
function parseIpv6(address: string): number[] | undefined {
  const pieces = address.split('::')
  if (pieces.length > 2) return undefined
  const leftPart = pieces[0] ?? ''
  const rightPart = pieces[1] ?? ''
  const left = leftPart === '' ? [] : parseIpv6Words(leftPart.split(':'))
  const right = pieces.length === 1 || rightPart === '' ? [] : parseIpv6Words(rightPart.split(':'))
  if (left === undefined || right === undefined) return undefined
  if (pieces.length === 1) return left.length === 8 ? left : undefined
  const gap = 8 - left.length - right.length
  return gap > 0 ? [...left, ...Array.from({ length: gap }, () => 0), ...right] : undefined
}

/** Parse the colon-separated non-compressed half of an IPv6 address. */
function parseIpv6Words(parts: string[]): number[] | undefined {
  const words: number[] = []
  for (const [index, part] of parts.entries()) {
    if (part.includes('.')) {
      if (index !== parts.length - 1) return undefined
      const octets = part.split('.').map(Number)
      if (octets.length !== 4 || octets.some(octet => !Number.isInteger(octet) || octet < 0 || octet > 255)) return undefined
      const [first, second, third, fourth] = octets
      if (first === undefined || second === undefined || third === undefined || fourth === undefined) return undefined
      words.push((first << 8) | second, (third << 8) | fourth)
      continue
    }
    if (!/^[0-9a-f]{1,4}$/i.test(part)) return undefined
    words.push(Number.parseInt(part, 16))
  }
  return words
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
