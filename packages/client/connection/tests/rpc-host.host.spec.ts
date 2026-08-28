/** Host-side lease ownership and approval lifecycle for Connection RPC. */

import { Context } from '@deepseek-ai/cordis'
import { describe, expect, it, vi } from 'vitest'
import type { RpcResult } from '@deepseek-ai/dsh-host-apiproxy/api'
import { HostConnectionService, type HostDownlinkLease } from '../src/rpc-host.ts'

const API = '/api' as const

function success(value: unknown): RpcResult<unknown> {
  return { ok: true, value }
}

function failure(message = 'business failure'): RpcResult<unknown> {
  return { ok: false, error: { code: 'internal', message, details: {} } }
}

function payload(requestId: unknown): unknown {
  return { args: { requestId } }
}

function dispatch(
  service: HostConnectionService,
  lease: HostDownlinkLease,
  endpoint: string,
  value: unknown,
): Promise<RpcResult<unknown>> {
  return service.dispatchHostDownlink(
    lease,
    lease.capability,
    API,
    endpoint,
    value,
    new AbortController().signal,
  )
}

async function expectFailure(promise: Promise<RpcResult<unknown>>, fragment: string): Promise<void> {
  const result = await promise
  expect(result.ok).toBe(false)
  if (result.ok) return
  expect(result.error.message).toContain(fragment)
}

describe('HostConnectionService Host-downlink leases', () => {
  it('rejects stale leases, non-protected endpoints, unavailable matchers, and invalid approval payloads', async () => {
    const service = new HostConnectionService(new Context(), [])
    const handler = vi.fn(async () => success({ accepted: true }))
    const remove = service.rpc.intercept(
      API,
      endpoint => endpoint === 'dynamicCordisRunner/resolveRequestRun',
      handler,
      { authority: 'loopback' },
    )
    const lease = service.openHostDownlink('trusted-host')
    const foreign = service.openHostDownlink('loopback')

    await expectFailure(service.dispatchHostDownlink(
      foreign,
      lease.capability,
      API,
      'dynamicCordisRunner/resolveRequestRun',
      payload('foreign'),
      new AbortController().signal,
    ), 'does not belong')

    await expectFailure(dispatch(service, lease, 'goals/create', {}), 'not registered')
    await expectFailure(dispatch(service, lease, 'dynamicCordisRunner/runHostHalf', payload('not-matched')), 'unavailable')
    await expectFailure(dispatch(service, lease, 'dynamicCordisRunner/resolveRequestRun', payload('authority')), 'requires loopback')

    await expectFailure(dispatch(service, foreign, 'dynamicCordisRunner/resolveRequestRun', null), 'valid request identity')
    await expectFailure(
      dispatch(service, foreign, 'dynamicCordisRunner/resolveRequestRun', { args: { requestId: 42 } }),
      'valid request identity',
    )
    expect(handler).not.toHaveBeenCalled()

    await remove()
    await expectFailure(dispatch(service, lease, 'dynamicCordisRunner/resolveRequestRun', payload('removed')), 'unavailable')
  })

  it('tracks, transfers, settles, and removes approval identities by lease', async () => {
    const service = new HostConnectionService(new Context(), [])
    let mode: 'accepted-start' | 'failed-start' | 'null-start' | 'failed-result' | 'accepted-resolution' | 'rejected-resolution' | 'null-resolution' | 'throw' = 'accepted-start'
    let closeDuringResolution = false
    let leaseA: HostDownlinkLease | undefined
    const handler = vi.fn(async (endpoint: string) => {
      if (mode === 'throw') throw new Error('handler failure')
      if (endpoint === 'dynamicCordisRunner/runHostHalf') {
        if (mode === 'failed-start') return success({ ok: false })
        if (mode === 'null-start') return success(null)
        if (mode === 'failed-result') return failure('start failed')
        return success({ ok: true })
      }
      if (closeDuringResolution) {
        if (leaseA === undefined) throw new Error('lease not initialized')
        service.closeHostDownlink(leaseA)
        closeDuringResolution = false
      }
      if (mode === 'rejected-resolution') return success({ accepted: false })
      if (mode === 'null-resolution') return success(null)
      if (mode === 'failed-result') return failure('resolution failed')
      return success({ accepted: true })
    })
    const remove = service.rpc.intercept(API, endpoint => endpoint.startsWith('dynamicCordisRunner/'), handler, {
      authority: 'trusted-host',
    })
    leaseA = service.openHostDownlink('trusted-host')
    const leaseB = service.openHostDownlink('trusted-host')

    // A run with a null requestId is not an approval operation.
    await expect(dispatch(service, leaseA, 'dynamicCordisRunner/runHostHalf', payload(null)))
      .resolves.toEqual(success({ ok: true }))
    await expect(dispatch(service, leaseA, 'dynamicCordisRunner/other', {}))
      .resolves.toEqual(success({ accepted: true }))

    await expect(dispatch(service, leaseA, 'dynamicCordisRunner/runHostHalf', payload('accepted')))
      .resolves.toEqual(success({ ok: true }))
    await expectFailure(
      dispatch(service, leaseB, 'dynamicCordisRunner/resolveRequestRun', payload('accepted')),
      'another Host socket',
    )

    mode = 'accepted-resolution'
    await expect(dispatch(service, leaseA, 'dynamicCordisRunner/resolveRequestRun', payload('accepted')))
      .resolves.toEqual(success({ accepted: true }))

    mode = 'failed-start'
    await expect(dispatch(service, leaseA, 'dynamicCordisRunner/runHostHalf', payload('failed')))
      .resolves.toEqual(success({ ok: false }))
    mode = 'null-start'
    await expect(dispatch(service, leaseA, 'dynamicCordisRunner/runHostHalf', payload('null')))
      .resolves.toEqual(success(null))
    mode = 'failed-result'
    await expect(dispatch(service, leaseA, 'dynamicCordisRunner/runHostHalf', payload('failed-result')))
      .resolves.toEqual(failure('start failed'))

    mode = 'throw'
    await expect(dispatch(service, leaseA, 'dynamicCordisRunner/runHostHalf', payload('throw')))
      .resolves.toMatchObject({ ok: false, error: { message: 'Host-downlink RPC handler failed' } })
    mode = 'accepted-start'
    await expect(dispatch(service, leaseA, 'dynamicCordisRunner/runHostHalf', payload('throw-resolution')))
      .resolves.toEqual(success({ ok: true }))
    mode = 'throw'
    await expect(dispatch(service, leaseA, 'dynamicCordisRunner/resolveRequestRun', payload('throw-resolution')))
      .resolves.toMatchObject({ ok: false, error: { message: 'Host-downlink RPC handler failed' } })
    service.closeHostDownlink(leaseA)
    leaseA = service.openHostDownlink('trusted-host')

    mode = 'rejected-resolution'
    await expect(dispatch(service, leaseA, 'dynamicCordisRunner/runHostHalf', payload('rejected')))
      .resolves.toEqual(success({ ok: true }))
    await expect(dispatch(service, leaseA, 'dynamicCordisRunner/resolveRequestRun', payload('rejected')))
      .resolves.toEqual(success({ accepted: false }))
    mode = 'null-resolution'
    await expect(dispatch(service, leaseA, 'dynamicCordisRunner/resolveRequestRun', payload('null-resolution')))
      .resolves.toEqual(success(null))
    mode = 'failed-result'
    await expect(dispatch(service, leaseA, 'dynamicCordisRunner/resolveRequestRun', payload('failed-resolution')))
      .resolves.toEqual(failure('resolution failed'))

    mode = 'accepted-resolution'
    closeDuringResolution = true
    await expect(dispatch(service, leaseA, 'dynamicCordisRunner/resolveRequestRun', payload('closed-during-handler')))
      .resolves.toEqual(success({ accepted: true }))

    // Keep one identity on each lease, then close A: the loop removes A's
    // entry and leaves B's entry for its own resolution.
    leaseA = service.openHostDownlink('trusted-host')
    await expect(dispatch(service, leaseA, 'dynamicCordisRunner/runHostHalf', payload('close-a')))
      .resolves.toEqual(success({ ok: true }))
    await expect(dispatch(service, leaseB, 'dynamicCordisRunner/runHostHalf', payload('close-b')))
      .resolves.toEqual(success({ ok: true }))
    service.closeHostDownlink(leaseA)
    await expect(dispatch(service, leaseB, 'dynamicCordisRunner/resolveRequestRun', payload('close-b')))
      .resolves.toEqual(success({ accepted: true }))

    await remove()
  })
})
