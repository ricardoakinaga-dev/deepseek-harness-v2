import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { parseDshArgs, type DshInvocation } from '../src/args.ts'
import { runUpdateV2Command } from '../src/update-v2.ts'
import { CLI_EXIT_CODES } from '../src/exit-codes.ts'
import type { UpdateV2Result } from '@deepseek-ai/dsh-upstream-reconciliation'

const upstream = vi.hoisted(() => {
  class MockUpdateV2Error extends Error {
    readonly code: string
    readonly details: Readonly<Record<string, string | number | boolean | null>>

    constructor(code: string, message: string, details: Readonly<Record<string, string | number | boolean | null>> = {}) {
      super(message)
      this.name = 'UpdateV2Error'
      this.code = code
      this.details = details
    }
  }

  return {
    runUpdateV2: vi.fn(),
    renderUpdateV2Result: vi.fn(),
    UpdateV2Error: MockUpdateV2Error,
  }
})

vi.mock('@deepseek-ai/dsh-upstream-reconciliation', () => upstream)

const parse = (argv: string[]) => parseDshArgs(argv, '1.2.3')

function parseUpdateV2(argv: string[]): Extract<DshInvocation, { mode: 'update-v2' }> {
  const invocation = parse(argv)
  if (invocation.mode !== 'update-v2') throw new Error(`expected update-v2 invocation, got ${invocation.mode}`)
  return invocation
}

function captureOutput(): { readonly stdout: () => string; readonly stderr: () => string } {
  let stdout = ''
  let stderr = ''
  vi.spyOn(process.stdout, 'write').mockImplementation((chunk) => {
    stdout += String(chunk)
    return true
  })
  vi.spyOn(process.stderr, 'write').mockImplementation((chunk) => {
    stderr += String(chunk)
    return true
  })
  return { stdout: () => stdout, stderr: () => stderr }
}

function result(operation: UpdateV2Result['operation'] = 'status', blocked = false): UpdateV2Result {
  return {
    schemaVersion: 1,
    operation,
    status: blocked ? 'REJECTED' : 'NO_STATE',
    root: '/repo',
    currentHead: null,
    branch: null,
    dirty: false,
    latestKnownUpstream: null,
    commitsBehind: null,
    updateAvailable: null,
    customInvariantVersion: null,
    activeInvariantCount: null,
    message: blocked ? 'candidate rejected' : 'no persisted reconciliation state',
    blocked,
    integrationId: null,
    report: null,
    validation: null,
    evidence: null,
  }
}

beforeEach(() => {
  upstream.runUpdateV2.mockReset()
  upstream.renderUpdateV2Result.mockReset().mockReturnValue('rendered\n')
})

afterEach(() => { vi.restoreAllMocks() })

describe('update-v2 CLI parser', () => {
  it('selects one operation and forwards service options', () => {
    expect(parse([
      'update-v2', '--rollback', 'refs/heads/old', '--root', '/repo', '--upstream', 'https://example.test/upstream.git',
      '--ref', 'refs/heads/main', '--yes', '--no-input', '--json',
    ])).toEqual({
      mode: 'update-v2',
      operation: 'rollback',
      rollbackRef: 'refs/heads/old',
      root: '/repo',
      upstreamUrl: 'https://example.test/upstream.git',
      upstreamRef: 'refs/heads/main',
      yes: true,
      noInput: true,
      json: true,
    })
    expect(parse(['update-v2', '--resume', 'integration-1'])).toEqual({
      mode: 'update-v2',
      operation: 'resume',
      integrationId: 'integration-1',
      yes: false,
      noInput: false,
      json: false,
    })
    expect(parse(['update-v2', '--verify-candidate'])).toEqual({
      mode: 'update-v2',
      operation: 'verify-candidate',
      yes: false,
      noInput: false,
      json: false,
    })
    expect(parse(['update-v2', '--rollback'])).toEqual({
      mode: 'update-v2',
      operation: 'rollback',
      yes: false,
      noInput: false,
      json: false,
    })
    expect(parse(['update-v2'])).toEqual({
      mode: 'update-v2',
      operation: 'run',
      yes: false,
      noInput: false,
      json: false,
    })
  })
})

describe('update-v2 CLI adapter', () => {
  it('passes the parsed request to the service and renders human output', async () => {
    const serviceResult = result('status')
    upstream.runUpdateV2.mockResolvedValue(serviceResult)
    const output = captureOutput()

    await expect(runUpdateV2Command(parseUpdateV2(['update-v2', '--status', '--root', '/repo']))).resolves.toBe(CLI_EXIT_CODES.success)

    expect(upstream.runUpdateV2).toHaveBeenCalledWith({
      operation: 'status',
      root: '/repo',
      yes: false,
      noInput: false,
    })
    expect(output.stdout()).toBe('rendered\n')
    expect(output.stderr()).toBe('')
  })

  it('prints one JSON object to stdout and maps typed security errors', async () => {
    const error = new upstream.UpdateV2Error('UPSTREAM_CRITICAL_FINDING', 'protected path changed', { path: 'src/core' })
    upstream.runUpdateV2.mockRejectedValue(error)
    const output = captureOutput()

    await expect(runUpdateV2Command(parseUpdateV2(['update-v2', '--check', '--json']))).resolves.toBe(CLI_EXIT_CODES.security)

    expect(JSON.parse(output.stdout())).toEqual({
      schemaVersion: 1,
      operation: 'check',
      valid: false,
      error: {
        category: 'security',
        code: CLI_EXIT_CODES.security,
        message: 'protected path changed',
        domainCode: 'UPSTREAM_CRITICAL_FINDING',
        details: { path: 'src/core' },
      },
    })
    expect(output.stderr()).toBe('')
  })
})
