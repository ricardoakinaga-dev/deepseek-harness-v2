/** Client routing for ordinary HTTP RPC and Host-downlink-only endpoints. */

import { describe, expect, it } from 'vitest'
import { createWebConnectionRpc } from '../src/client/rpc.ts'

describe('createWebConnectionRpc', () => {
  it('refuses a protected endpoint when no capability-bound Host transport exists', async () => {
    let sent = false
    const rpc = createWebConnectionRpc(async () => {
      sent = true
      return Response.json({})
    })

    await expect(rpc.call('/api', 'dynamicCordisRunner/runHostHalf', { args: {} }))
      .rejects.toThrow('Host-downlink transport unavailable')
    expect(sent).toBe(false)
  })

  it('keeps authorization snapshots page-bound when no Host transport exists', async () => {
    let sent = false
    const rpc = createWebConnectionRpc(async () => {
      sent = true
      return Response.json({})
    })

    await expect(rpc.call('/api', 'authorization.list', {}))
      .rejects.toThrow('Host-downlink transport unavailable')
    expect(sent).toBe(false)
  })
})
