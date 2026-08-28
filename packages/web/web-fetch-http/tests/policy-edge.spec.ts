import type { LookupAddress } from 'node:dns'
import { describe, expect, it } from 'vitest'
import {
  isAllowedPeerAddress,
  isBlockedHostname,
  isBlockedIpAddress,
  resolveEgressPolicy,
  validateFetchUrl,
  validateResolvedAddresses,
} from '../src/policy.ts'

const PUBLIC_IPV4 = '93.184.216.34'
const PUBLIC_IPV6 = '2001:4860:4860::8888'

describe('web-fetch-http policy edge cases', () => {
  it.each([
    '0.0.0.1',
    '10.255.255.255',
    '100.64.0.1',
    '100.127.255.254',
    '127.0.0.2',
    '169.254.0.1',
    '172.16.0.1',
    '172.31.255.254',
    '192.0.0.1',
    '192.0.2.1',
    '192.31.196.1',
    '192.52.193.1',
    '192.88.99.1',
    '192.168.1.1',
    '192.175.48.1',
    '198.18.0.1',
    '198.51.100.1',
    '203.0.113.1',
    '224.0.0.1',
    '255.255.255.255',
    '::',
    '::1',
    '::2',
    '100::1',
    '2001::1',
    '2001:1::1',
    '2001:2::1',
    '2001:10::1',
    '2001:20::1',
    '2001:db8::1',
    '2002::1',
    '3fff::1',
    'fc00::1',
    'fe80::1',
    'ff02::1',
    '::ffff:127.0.0.1',
    '64:ff9b::7f00:1',
    '64:ff9b:1::c0a8:1',
  ])('blocks special destination %s', (address) => {
    expect(isBlockedIpAddress(address)).toBe(true)
  })

  it('accepts public IPv4, IPv6, full-form IPv6, and IPv4-tail addresses', () => {
    expect(isBlockedIpAddress(PUBLIC_IPV4)).toBe(false)
    expect(isBlockedIpAddress(PUBLIC_IPV6)).toBe(false)
    expect(isBlockedIpAddress('2001:4860:4860:0000:0000:0000:0000:8888')).toBe(false)
    expect(isBlockedIpAddress('::ffff:93.184.216.34')).toBe(false)
    expect(isBlockedIpAddress('not-an-ip')).toBe(true)
  })

  it.each([
    'localhost',
    'LOCALHOST',
    'service.localhost',
    'service.localhost.',
    'localhost.localdomain',
    'ip6-localhost',
    'ip6-loopback',
  ])('blocks local hostname alias %s', (hostname) => {
    expect(isBlockedHostname(hostname)).toBe(true)
  })

  it.each(['example.com', 'localhost.example', 'example.localhostx'])('allows non-local hostname %s', (hostname) => {
    expect(isBlockedHostname(hostname)).toBe(false)
  })

  it('validates public literal IPv6 URLs and rejects local aliases before DNS', () => {
    expect(validateFetchUrl(`https://[${PUBLIC_IPV6}]/path`, 2048).protocol).toBe('https:')
    expect(() => validateFetchUrl('http://api.localhost/', 2048))
      .toThrow(expect.objectContaining({ code: 'WEB_BLOCKED_URL' }))
  })

  it('rejects empty and family-mismatched resolver answers, and normalizes brackets', () => {
    expect(() => validateResolvedAddresses([]))
      .toThrow(expect.objectContaining({ code: 'WEB_PROVIDER_ERROR' }))
    expect(() => validateResolvedAddresses([{ address: PUBLIC_IPV4, family: 6 }]))
      .toThrow(expect.objectContaining({ code: 'WEB_PROVIDER_ERROR' }))
    expect(validateResolvedAddresses([
      { address: `[${PUBLIC_IPV6}]`, family: 6 },
    ])).toEqual([{ address: PUBLIC_IPV6, family: 6 }])
  })

  it('compares IPv4, IPv6, mapped peers, and missing or malformed peer values', () => {
    expect(isAllowedPeerAddress({ address: PUBLIC_IPV4, family: 4 }, PUBLIC_IPV4)).toBe(true)
    expect(isAllowedPeerAddress({ address: PUBLIC_IPV6, family: 6 }, PUBLIC_IPV6)).toBe(true)
    expect(isAllowedPeerAddress({ address: `::ffff:${PUBLIC_IPV4}`, family: 6 }, PUBLIC_IPV4)).toBe(true)
    expect(isAllowedPeerAddress({ address: PUBLIC_IPV4, family: 4 }, `::ffff:${PUBLIC_IPV4}`)).toBe(true)
    expect(isAllowedPeerAddress({ address: PUBLIC_IPV4, family: 4 }, undefined)).toBe(false)
    expect(isAllowedPeerAddress({ address: PUBLIC_IPV4, family: 4 }, 'not-an-ip')).toBe(false)
    expect(isAllowedPeerAddress({ address: 'not-an-ip', family: 4 }, PUBLIC_IPV4)).toBe(false)
    expect(isAllowedPeerAddress({ address: PUBLIC_IPV4, family: 4 }, PUBLIC_IPV6)).toBe(false)
    expect(isAllowedPeerAddress({ address: '127.0.0.1', family: 4 }, '127.0.0.1')).toBe(false)
  })

  it('rejects invalid and mixed DNS answers without returning a permissive subset', () => {
    const mixed: readonly LookupAddress[] = [
      { address: PUBLIC_IPV4, family: 4 },
      { address: '192.168.1.1', family: 4 },
    ]
    expect(() => validateResolvedAddresses(mixed))
      .toThrow(expect.objectContaining({ code: 'WEB_BLOCKED_URL' }))
    expect(() => validateResolvedAddresses([{ address: 'not-an-ip', family: 4 }]))
      .toThrow(expect.objectContaining({ code: 'WEB_PROVIDER_ERROR' }))
  })

  it('resolves exact host and CIDR policy with secure precedence', () => {
    const policy = resolveEgressPolicy({
      allowPublicInternet: false,
      allowedHosts: ['allowed.example.'],
      allowedCidrs: ['93.184.216.0/24', '2001:4860:4860::/48'],
      blockedCidrs: ['93.184.216.34/32'],
    })
    expect(validateFetchUrl('https://allowed.example/', 2048, policy).hostname).toBe('allowed.example')
    expect(() => validateFetchUrl('https://other.example/', 2048, policy))
      .toThrow(expect.objectContaining({ code: 'WEB_BLOCKED_URL' }))
    expect(() => validateResolvedAddresses([{ address: PUBLIC_IPV4, family: 4 }], policy, 'allowed.example'))
      .toThrow(expect.objectContaining({ code: 'WEB_BLOCKED_URL' }))
    expect(validateResolvedAddresses([{ address: '93.184.216.35', family: 4 }], policy))
      .toEqual([{ address: '93.184.216.35', family: 4 }])
  })

  it('compares IPv4 CIDRs with mapped IPv6 answers and rejects other families', () => {
    const policy = resolveEgressPolicy({ allowPublicInternet: false, allowedCidrs: ['93.184.216.0/24'] })
    expect(validateResolvedAddresses([
      { address: `::ffff:${PUBLIC_IPV4}`, family: 6 },
    ], policy)).toEqual([{ address: `::ffff:${PUBLIC_IPV4}`, family: 6 }])
    expect(() => validateResolvedAddresses([{ address: PUBLIC_IPV6, family: 6 }], policy))
      .toThrow(expect.objectContaining({ code: 'WEB_BLOCKED_URL' }))
  })

  it('allows explicitly configured private ranges but never loopback or metadata', () => {
    const policy = resolveEgressPolicy({
      allowPrivateNetworks: true,
      allowedCidrs: ['192.168.0.0/16', '169.254.169.254/32'],
    })
    expect(isBlockedIpAddress('192.168.1.10', policy)).toBe(false)
    expect(validateResolvedAddresses([{ address: '192.168.1.10', family: 4 }], policy))
      .toEqual([{ address: '192.168.1.10', family: 4 }])
    expect(isBlockedIpAddress('127.0.0.1', policy)).toBe(true)
    expect(isBlockedIpAddress('169.254.169.254', policy)).toBe(true)
    expect(() => validateResolvedAddresses([{ address: '169.254.169.254', family: 4 }], policy))
      .toThrow(expect.objectContaining({ code: 'WEB_BLOCKED_URL' }))
  })

  it('fails loud on malformed host and CIDR policy entries', () => {
    expect(() => resolveEgressPolicy({ allowedHosts: ['*.example.com'] }))
      .toThrow(/allowedHosts\[0\] must be an exact hostname/)
    expect(() => resolveEgressPolicy({ allowedHosts: ['127.0.0.1:80'] }))
      .toThrow(/allowedHosts\[0\] must be an exact hostname/)
    expect(resolveEgressPolicy({ allowedHosts: [PUBLIC_IPV4] }).allowedHosts).toEqual([PUBLIC_IPV4])
    expect(() => resolveEgressPolicy({ allowedHosts: [123 as unknown as string] }))
      .toThrow(/allowedHosts\[0\] must be a string/)
    expect(() => resolveEgressPolicy({ allowedHosts: ['blocked.example'], blockedHosts: ['blocked.example'] }))
      .not.toThrow()
    expect(() => validateFetchUrl('https://blocked.example/', 2048, resolveEgressPolicy({ blockedHosts: ['blocked.example'] })))
      .toThrow(expect.objectContaining({ code: 'WEB_BLOCKED_URL' }))
    expect(() => resolveEgressPolicy({ allowPublicInternet: 'yes' as unknown as boolean }))
      .toThrow(/allowPublicInternet must be a boolean/)
    expect(() => resolveEgressPolicy({ allowedHosts: 'example.com' as unknown as string[] }))
      .toThrow(/allowedHosts must be an array/)
    expect(() => resolveEgressPolicy({ allowedCidrs: ['192.168.1.0/33'] }))
      .toThrow(/allowedCidrs\[0\] must be a valid CIDR/)
    expect(() => resolveEgressPolicy({ allowedCidrs: [123 as unknown as string] }))
      .toThrow(/allowedCidrs\[0\] must be a string/)
    expect(() => resolveEgressPolicy({ allowedCidrs: '93.184.216.0/24' as unknown as string[] }))
      .toThrow(/allowedCidrs must be an array/)
    expect(() => resolveEgressPolicy({ allowedCidrs: ['not-a-cidr'] }))
      .toThrow(/allowedCidrs\[0\] must be a valid CIDR/)
    expect(() => resolveEgressPolicy({ allowedCidrs: ['not-an-ip/24'] }))
      .toThrow(/allowedCidrs\[0\] must be a valid CIDR/)
  })

  it('applies non-byte-aligned CIDR prefixes', () => {
    const policy = resolveEgressPolicy({ allowPublicInternet: false, allowedCidrs: ['93.184.216.0/25'] })
    expect(validateResolvedAddresses([{ address: '93.184.216.100', family: 4 }], policy))
      .toEqual([{ address: '93.184.216.100', family: 4 }])
  })
})
