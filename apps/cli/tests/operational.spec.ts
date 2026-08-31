import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  collectProfileList,
  runAgentClone,
  runAgentCreate,
  runAgentEdit,
  runAgentInspect,
  runAgentList,
  runAgentRemove,
  runAgentRun,
  runAgentResume,
  runAgentValidate,
  runProfileInspect,
  runProfileList,
  runSessionDelete,
  runSessionExport,
  runSessionFork,
  runSessionInspect,
  runSessionList,
  runSessionQuality,
  runSessionResume,
  runSessionTimeline,
  runSessionVerify,
  runVersion,
  projectWorkflowSession,
  runWorkflowInspect,
  runWorkflowList,
  runWorkflowCancel,
  runWorkflowStatus,
  runWorkflowValidate,
  runWorkflowRun,
} from '../src/operational.ts'
import { CLI_EXIT_CODES } from '../src/exit-codes.ts'

const originalHome = process.env.DSH_HOME

afterEach(() => {
  if (originalHome === undefined) delete process.env.DSH_HOME
  else process.env.DSH_HOME = originalHome
  vi.restoreAllMocks()
})

function home(): string {
  const value = mkdtempSync(join(tmpdir(), 'dsh-operational-'))
  process.env.DSH_HOME = value
  return value
}

function profile(homeDir: string, name: string, manifest: string): string {
  const dir = join(homeDir, 'profiles', name)
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, 'package.json'), manifest)
  return dir
}

/** Seed one documented raw JSONL artifact so each session command uses the real persistence service. */
function seedSession(homeDir: string, id: string): void {
  const sessionDir = join(homeDir, 'sessions', '_no-cwd', id)
  mkdirSync(sessionDir, { recursive: true })
  const events = [
    { type: 'turn/start', seq: 0, time: 1000, data: { turn: 1 } },
    { type: 'tool-workflow/run-start', seq: 1, time: 1001, data: { runId: 'run-1', name: 'batch' } },
    {
      type: 'tool-workflow/agent-start',
      seq: 2,
      time: 1002,
      data: { runId: 'run-1', seq: 1, label: 'one', childId: 'child-1' },
    },
    { type: 'tool-workflow/agent-end', seq: 3, time: 1003, data: { runId: 'run-1', seq: 1, outcome: 'completed' } },
    { type: 'tool-workflow/run-end', seq: 4, time: 1004, data: { runId: 'run-1', stopReason: 'completed' } },
    { type: 'turn/end', seq: 5, time: 1005, data: { turn: 1, reason: { kind: 'completed' } } },
  ]
  writeFileSync(join(sessionDir, 'session.jsonl'), [
    JSON.stringify({ type: 'session', version: 0, id, createdAt: 1000, delegationDepth: 0 }),
    ...events.map(event => JSON.stringify(event)),
    '',
  ].join('\n'))
}

/** Seed a durable workflow prefix whose owning turn is still open on disk. */
function seedIncompleteWorkflowSession(homeDir: string, id: string): void {
  const sessionDir = join(homeDir, 'sessions', '_no-cwd', id)
  mkdirSync(sessionDir, { recursive: true })
  const events = [
    { type: 'turn/start', seq: 0, time: 2000, data: { turn: 1 } },
    { type: 'step/start', seq: 1, time: 2001, data: { turn: 1, step: 1 } },
    { type: 'tool-workflow/run-start', seq: 2, time: 2002, data: { runId: 'run-incomplete', name: 'batch' } },
    {
      type: 'tool-workflow/agent-start',
      seq: 3,
      time: 2003,
      data: { runId: 'run-incomplete', seq: 1, label: 'one', childId: 'child-1' },
    },
  ]
  writeFileSync(join(sessionDir, 'session.jsonl'), [
    JSON.stringify({ type: 'session', version: 0, id, createdAt: 2000, delegationDepth: 0 }),
    ...events.map(event => JSON.stringify(event)),
    '',
  ].join('\n'))
}

/** Seed the session/control pair produced by the assembled durable tool path. */
function seedControlledWorkflow(homeDir: string, sessionId: string, controlId: string): void {
  const sessionDir = join(homeDir, 'sessions', '_no-cwd', sessionId)
  mkdirSync(sessionDir, { recursive: true })
  const events = [
    { type: 'turn/start', seq: 0, time: 3000, data: { turn: 1 } },
    {
      type: 'tool-workflow/run-start',
      seq: 1,
      time: 3001,
      data: { runId: 'run-controlled', name: 'batch', controlId },
    },
    {
      type: 'tool-workflow/agent-start',
      seq: 2,
      time: 3002,
      data: { runId: 'run-controlled', seq: 1, label: 'one', childId: 'child-1' },
    },
  ]
  writeFileSync(join(sessionDir, 'session.jsonl'), [
    JSON.stringify({ type: 'session', version: 0, id: sessionId, createdAt: 3000, delegationDepth: 0 }),
    ...events.map(event => JSON.stringify(event)),
    '',
  ].join('\n'))

  const controlsDir = join(homeDir, 'workflow-controls')
  mkdirSync(controlsDir, { recursive: true, mode: 0o700 })
  const now = Date.now()
  writeFileSync(join(controlsDir, `${encodeURIComponent(controlId)}.json`), `${JSON.stringify({
    kind: 'workflow-control',
    version: 2,
    id: controlId,
    requestFingerprint: 'a'.repeat(64),
    state: 'running',
    ownerId: 'owner-1',
    leaseId: 'lease-1',
    generation: 1,
    acquiredAt: now,
    expiresAt: now + 60_000,
    heartbeatAt: now,
    nextStep: null,
    checkpoint: null,
    attempts: 1,
    maxAttempts: 3,
    cancellationReason: null,
    sideEffect: null,
    result: null,
  }, undefined, 2)}\n`, { mode: 0o600 })
}

describe('workflow projection', () => {
  it('reports an open in-process workflow as running', () => {
    const events = [
      { type: 'turn/start', seq: 0, time: 1000, data: { turn: 1 } },
      { type: 'step/start', seq: 1, time: 1001, data: { turn: 1, step: 1 } },
      { type: 'tool-workflow/run-start', seq: 2, time: 1002, data: { runId: 'run-live', name: 'batch' } },
      {
        type: 'tool-workflow/agent-start',
        seq: 3,
        time: 1003,
        data: { runId: 'run-live', seq: 1, label: 'one', childId: 'child-1' },
      },
    ]

    expect(projectWorkflowSession('session-live', events).workflows).toMatchObject([{
      id: 'run-live',
      status: 'running',
      agentsOpen: 1,
    }])
  })
})

describe('profile operational commands', () => {
  it('discovers only existing profile directories without initializing them', () => {
    const homeDir = home()
    const ready = profile(homeDir, 'ready', JSON.stringify({ dsh: { profile: { bundles: ['example'] } } }))
    writeFileSync(join(ready, 'cordis.patch.yml'), '[]\n')
    mkdirSync(join(homeDir, 'profiles', 'incomplete'), { recursive: true })
    profile(homeDir, 'invalid', '{')
    mkdirSync(join(homeDir, 'profiles', 'node_modules'), { recursive: true })

    const report = collectProfileList()

    expect(report.profiles.map(item => [item.name, item.status])).toEqual([
      ['incomplete', 'incomplete'],
      ['invalid', 'invalid'],
      ['ready', 'ready'],
    ])
    expect(report.profiles.find(item => item.name === 'ready')).toMatchObject({
      bundles: ['example'],
      patch: true,
      workspace: false,
    })
    expect(readdirSync(ready).sort()).toEqual(['cordis.patch.yml', 'package.json'])
  })

  it('returns a stable empty report when the home has no profiles directory', () => {
    home()
    expect(collectProfileList()).toEqual({
      schemaVersion: 1,
      home: '$DSH_HOME',
      profilesDirectory: false,
      profiles: [],
    })
  })

  it('uses doctor checks for profile inspection and fails validation on malformed metadata', () => {
    const homeDir = home()
    profile(homeDir, 'valid', JSON.stringify({ dsh: { profile: { bundles: [] } } }))
    profile(homeDir, 'broken', '{')
    const output: string[] = []
    vi.spyOn(process.stdout, 'write').mockImplementation((chunk) => {
      output.push(String(chunk))
      return true
    })

    expect(runProfileInspect({ mode: 'profile-inspect', profile: 'valid', operation: 'inspect', json: true })).toBe(0)
    expect(JSON.parse(output.join(''))).toMatchObject({
      schemaVersion: 1,
      operation: 'inspect',
      profile: { name: 'valid' },
      valid: true,
    })
    expect(runProfileInspect({ mode: 'profile-inspect', profile: 'broken', operation: 'validate', json: true }))
      .toBe(CLI_EXIT_CODES.validation)
  })

  it('fails inspection and validation when the selected profile is absent', () => {
    home()
    const output: string[] = []
    vi.spyOn(process.stdout, 'write').mockImplementation((chunk) => {
      output.push(String(chunk))
      return true
    })

    expect(runProfileInspect({ mode: 'profile-inspect', profile: 'web', operation: 'inspect', json: true }))
      .toBe(CLI_EXIT_CODES.validation)
    expect(JSON.parse(output.join(''))).toMatchObject({
      operation: 'inspect',
      valid: false,
      profile: { name: 'web', exists: false },
    })
  })

  it('renders profile list without booting a profile', () => {
    const homeDir = home()
    profile(homeDir, 'ready', JSON.stringify({ dsh: { profile: { bundles: [] } } }))
    const output: string[] = []
    vi.spyOn(process.stdout, 'write').mockImplementation((chunk) => {
      output.push(String(chunk))
      return true
    })

    expect(runProfileList({ mode: 'profile-list', json: false })).toBe(0)
    expect(output.join('')).toContain('ready')
    expect(existsSync(join(homeDir, 'profiles', 'ready', 'cordis.yml'))).toBe(false)
  })

  it('prints a version report without loading a profile', () => {
    const output: string[] = []
    vi.spyOn(process.stdout, 'write').mockImplementation((chunk) => {
      output.push(String(chunk))
      return true
    })

    expect(runVersion({ mode: 'version', json: true }, '1.2.3')).toBe(0)
    expect(JSON.parse(output.join(''))).toEqual({ schemaVersion: 1, version: '1.2.3' })
  })
})

describe('session operational commands', () => {
  it('lists sessions through the configured JSONL service without a model or profile mutation', async () => {
    const homeDir = home()
    const profileDir = profile(homeDir, 'storage', JSON.stringify({
      dsh: { profile: { bundles: ['@deepseek-ai/dsh-base'] } },
    }))
    const output: string[] = []
    vi.spyOn(process.stdout, 'write').mockImplementation((chunk) => {
      output.push(String(chunk))
      return true
    })

    const code = await runSessionList({ mode: 'session-list', profile: 'storage', json: true })

    expect(code).toBe(0)
    expect(JSON.parse(output.join(''))).toEqual({
      schemaVersion: 1,
      profile: 'storage',
      backend: 'jsonl',
      sessions: [],
    })
    expect(existsSync(join(profileDir, 'cordis.yml'))).toBe(false)
    expect(existsSync(join(homeDir, 'sessions'))).toBe(false)
  })

  it('fails clearly instead of claiming an empty list for a missing profile', async () => {
    home()
    const output: string[] = []
    const errors: string[] = []
    vi.spyOn(process.stdout, 'write').mockImplementation((chunk) => {
      output.push(String(chunk))
      return true
    })
    vi.spyOn(process.stderr, 'write').mockImplementation((chunk) => {
      errors.push(String(chunk))
      return true
    })

    expect(await runSessionList({ mode: 'session-list', profile: 'missing', json: true })).toBe(CLI_EXIT_CODES.notFound)
    expect(JSON.parse(output.join(''))).toEqual({
      schemaVersion: 1,
      operation: 'session list',
      valid: false,
      error: { category: 'notFound', code: CLI_EXIT_CODES.notFound, message: 'profile "missing" does not exist; operational commands never initialize profiles' },
    })
    expect(errors).toEqual([])
  })

  it('reports not-run when a durable session has no quality run', async () => {
    const homeDir = home()
    const profileDir = profile(homeDir, 'storage', JSON.stringify({
      dsh: { profile: { bundles: ['@deepseek-ai/dsh-base'] } },
    }))
    writeFileSync(join(profileDir, 'cordis.patch.yml'), [
      '- id: session-persistence-jsonl',
      '  config:',
      "    root: !!js dshHomePath('sessions')",
      '    compression: none',
      '',
    ].join('\n'))
    seedSession(homeDir, 'session-quality-empty')
    const output: string[] = []
    vi.spyOn(process.stdout, 'write').mockImplementation((chunk) => {
      output.push(String(chunk))
      return true
    })

    expect(await runSessionQuality({
      mode: 'session-quality', profile: 'storage', session: 'session-quality-empty', json: true,
    })).toBe(CLI_EXIT_CODES.success)
    expect(JSON.parse(output.join(''))).toMatchObject({
      operation: 'quality',
      status: 'not-run',
      runs: [],
    })
  })

  it('uses the existing agent-preset registry for discovery without mounting preset rows', async () => {
    const homeDir = home()
    const profileDir = profile(homeDir, 'web', JSON.stringify({
      dsh: { profile: { bundles: ['@deepseek-ai/dsh-base', '@deepseek-ai/dsh-web-app'] } },
    }))
    const output: string[] = []
    vi.spyOn(process.stdout, 'write').mockImplementation((chunk) => {
      output.push(String(chunk))
      return true
    })

    expect(await runAgentList({ mode: 'agent-list', profile: 'web', json: true })).toBe(0)
    const list = JSON.parse(output.join('')) as { presets: { id: string }[]; defaultId: string }
    expect(list.defaultId).toBe('standard')
    expect(list.presets.map(preset => preset.id)).toContain('standard')
    expect(existsSync(join(profileDir, 'cordis.yml'))).toBe(false)

    output.length = 0
    expect(await runAgentInspect({ mode: 'agent-inspect', profile: 'web', preset: 'standard', json: true })).toBe(0)
    expect(JSON.parse(output.join(''))).toMatchObject({
      operation: 'inspect',
      preset: { id: 'standard', trust: 'system', isDefault: true },
    })
    expect(output.join('')).toContain('agent.cordis.yml')
  })

  it('creates and clones presets only through the copy API, while refusing edit', async () => {
    const homeDir = home()
    profile(homeDir, 'web', JSON.stringify({
      dsh: { profile: { bundles: ['@deepseek-ai/dsh-base', '@deepseek-ai/dsh-web-app'] } },
    }))
    const output: string[] = []
    vi.spyOn(process.stdout, 'write').mockImplementation((chunk) => {
      output.push(String(chunk))
      return true
    })

    expect(await runAgentCreate({
      mode: 'agent-create', profile: 'web', preset: 'coding', source: 'standard',
      dryRun: false, yes: false, noInput: true, json: true,
    })).toBe(CLI_EXIT_CODES.validation)
    expect(JSON.parse(output.join(''))).toMatchObject({
      operation: 'create', source: 'standard', target: 'coding', supported: true, confirmed: false, noInput: true,
    })
    expect(existsSync(join(homeDir, '.agent-presets', 'coding'))).toBe(false)

    output.length = 0
    expect(await runAgentCreate({
      mode: 'agent-create', profile: 'web', preset: 'coding', source: 'standard',
      dryRun: true, yes: false, noInput: true, json: true,
    })).toBe(CLI_EXIT_CODES.success)
    expect(JSON.parse(output.join(''))).toMatchObject({ operation: 'create', dryRun: true, changed: false })
    expect(existsSync(join(homeDir, '.agent-presets', 'coding'))).toBe(false)

    output.length = 0
    expect(await runAgentCreate({
      mode: 'agent-create', profile: 'web', preset: 'coding', source: 'standard', name: 'Coding',
      dryRun: false, yes: true, noInput: true, json: true,
    })).toBe(CLI_EXIT_CODES.success)
    expect(JSON.parse(output.join(''))).toMatchObject({ operation: 'create', source: 'standard', created: 'coding', changed: true })
    expect(existsSync(join(homeDir, '.agent-presets', 'coding', 'agent.cordis.yml'))).toBe(true)

    output.length = 0
    expect(await runAgentClone({
      mode: 'agent-clone', profile: 'web', source: 'coding', preset: 'coding-copy',
      dryRun: false, yes: true, noInput: true, json: true,
    })).toBe(CLI_EXIT_CODES.success)
    expect(JSON.parse(output.join(''))).toMatchObject({ operation: 'clone', source: 'coding', created: 'coding-copy', changed: true })
    expect(existsSync(join(homeDir, '.agent-presets', 'coding-copy', 'agent.cordis.yml'))).toBe(true)

    output.length = 0
    expect(runAgentEdit({
      mode: 'agent-edit', profile: 'web', preset: 'coding', dryRun: false, yes: true, noInput: true, json: true,
    })).toBe(CLI_EXIT_CODES.security)
    expect(JSON.parse(output.join(''))).toMatchObject({ operation: 'edit', target: 'coding', supported: false })
  })

  it('validates broken presets and removes only user presets through the service', async () => {
    const homeDir = home()
    profile(homeDir, 'web', JSON.stringify({
      dsh: { profile: { bundles: ['@deepseek-ai/dsh-base', '@deepseek-ai/dsh-web-app'] } },
    }))
    const broken = join(homeDir, '.agent-presets', 'broken')
    mkdirSync(broken, { recursive: true })
    writeFileSync(join(broken, 'agent.cordis.yml'), 'not: [valid\n')
    const custom = join(homeDir, '.agent-presets', 'custom')
    mkdirSync(custom, { recursive: true })
    writeFileSync(join(custom, 'agent.cordis.yml'), '[]\n')
    const output: string[] = []
    vi.spyOn(process.stdout, 'write').mockImplementation((chunk) => {
      output.push(String(chunk))
      return true
    })

    expect(await runAgentValidate({ mode: 'agent-validate', profile: 'web', preset: 'broken', json: true }))
      .toBe(CLI_EXIT_CODES.validation)
    expect(JSON.parse(output.join(''))).toMatchObject({ operation: 'validate', valid: false, validation: 'discovery' })
    output.length = 0
    expect(await runAgentRemove({ mode: 'agent-remove', profile: 'web', preset: 'custom', yes: false, json: true }))
      .toBe(CLI_EXIT_CODES.validation)
    expect(JSON.parse(output.join(''))).toMatchObject({ operation: 'remove', supported: true, confirmed: false, target: 'custom' })
    expect(existsSync(join(custom, 'agent.cordis.yml'))).toBe(true)
    output.length = 0
    expect(await runAgentRemove({ mode: 'agent-remove', profile: 'web', preset: 'custom', yes: false, dryRun: true, noInput: true, json: true })).toBe(0)
    expect(JSON.parse(output.join(''))).toEqual({ schemaVersion: 1, operation: 'remove', profile: 'web', removed: 'custom', dryRun: true, changed: false })
    expect(existsSync(join(custom, 'agent.cordis.yml'))).toBe(true)
    output.length = 0
    expect(await runAgentRemove({ mode: 'agent-remove', profile: 'web', preset: 'custom', yes: true, json: true })).toBe(0)
    expect(JSON.parse(output.join(''))).toEqual({ schemaVersion: 1, operation: 'remove', profile: 'web', removed: 'custom', dryRun: false, changed: true })
    expect(existsSync(custom)).toBe(false)
  })

  it('returns machine-readable refusals for agent/session/workflow lifecycle gaps', async () => {
    const output: string[] = []
    vi.spyOn(process.stdout, 'write').mockImplementation((chunk) => {
      output.push(String(chunk))
      return true
    })

    expect(runAgentResume({ mode: 'agent-resume', profile: 'web', session: 's-1', json: true })).toBe(CLI_EXIT_CODES.security)
    expect(JSON.parse(output.join(''))).toMatchObject({ operation: 'resume', supported: false, session: 's-1' })
    output.length = 0
    expect(runSessionFork({ mode: 'session-fork', profile: 'web', session: 's-1', json: true })).toBe(CLI_EXIT_CODES.security)
    expect(JSON.parse(output.join(''))).toMatchObject({ operation: 'fork', supported: false, session: 's-1' })
    output.length = 0
    expect(runSessionResume({ mode: 'session-resume', profile: 'web', session: 's-1', json: true })).toBe(CLI_EXIT_CODES.security)
    expect(JSON.parse(output.join(''))).toMatchObject({ operation: 'resume', supported: false, session: 's-1' })
    output.length = 0
    expect(await runAgentRun({ mode: 'agent-run', profile: 'web', args: ['task'], json: true })).toBe(CLI_EXIT_CODES.security)
    expect(JSON.parse(output.join(''))).toMatchObject({ operation: 'run', supported: false, profile: 'web' })
    output.length = 0
    expect(runWorkflowRun({ mode: 'workflow-run', profile: 'web', args: ['script.js'], json: true })).toBe(CLI_EXIT_CODES.security)
    expect(JSON.parse(output.join(''))).toMatchObject({ operation: 'run', supported: false, profile: 'web' })
  })

  it('requires confirmation before deleting a durable session', async () => {
    const output: string[] = []
    vi.spyOn(process.stdout, 'write').mockImplementation((chunk) => {
      output.push(String(chunk))
      return true
    })

    expect(await runSessionDelete({ mode: 'session-delete', profile: 'missing', session: 's-1', yes: false, json: true })).toBe(CLI_EXIT_CODES.validation)
    expect(JSON.parse(output.join(''))).toMatchObject({ operation: 'delete', supported: true, confirmed: false, target: 's-1' })
  })

  it('keeps missing-session diagnostics explicit for inspect, export, verify, and timeline', async () => {
    const homeDir = home()
    profile(homeDir, 'storage', JSON.stringify({
      dsh: { profile: { bundles: ['@deepseek-ai/dsh-base'] } },
    }))
    const output: string[] = []
    vi.spyOn(process.stdout, 'write').mockImplementation((chunk) => {
      output.push(String(chunk))
      return true
    })

    expect(await runSessionExport({ mode: 'session-export', profile: 'storage', session: 'missing', json: true })).toBe(CLI_EXIT_CODES.notFound)
    expect(JSON.parse(output.join(''))).toEqual({
      schemaVersion: 1,
      operation: 'session export',
      valid: false,
      error: { category: 'notFound', code: CLI_EXIT_CODES.notFound, message: 'session "missing" not found' },
    })
    output.length = 0
    expect(await runSessionVerify({ mode: 'session-verify', profile: 'storage', session: 'missing', json: true })).toBe(CLI_EXIT_CODES.notFound)
    expect(JSON.parse(output.join(''))).toMatchObject({
      operation: 'verify', valid: false, session: 'missing',
      error: { category: 'notFound', code: CLI_EXIT_CODES.notFound, message: 'session "missing" not found' },
    })
    output.length = 0
    expect(await runSessionTimeline({ mode: 'session-timeline', profile: 'storage', session: 'missing', json: true })).toBe(CLI_EXIT_CODES.notFound)
    expect(JSON.parse(output.join(''))).toEqual({
      schemaVersion: 1,
      operation: 'session timeline',
      valid: false,
      error: { category: 'notFound', code: CLI_EXIT_CODES.notFound, message: 'session "missing" not found' },
    })
  })

  it('uses the existing persistence service for export, verification, timeline, workflows, and deletion', async () => {
    const homeDir = home()
    const profileDir = profile(homeDir, 'storage', JSON.stringify({
      dsh: { profile: { bundles: ['@deepseek-ai/dsh-base'] } },
    }))
    writeFileSync(join(profileDir, 'cordis.patch.yml'), [
      '- id: session-persistence-jsonl',
      '  config:',
      "    root: !!js dshHomePath('sessions')",
      '    compression: none',
      '',
    ].join('\n'))
    seedSession(homeDir, 'session-1')
    const output: string[] = []
    vi.spyOn(process.stdout, 'write').mockImplementation((chunk) => {
      output.push(String(chunk))
      return true
    })

    expect(await runSessionExport({ mode: 'session-export', profile: 'storage', session: 'session-1', exportFormat: 'safe', json: true })).toBe(0)
    expect(JSON.parse(output.join(''))).toMatchObject({
      operation: 'export',
      format: 'safe',
      payloads: 'omitted',
      eventCount: 6,
    })
    expect(output.join('')).not.toContain('childId')

    output.length = 0
    expect(await runSessionExport({ mode: 'session-export', profile: 'storage', session: 'session-1', exportFormat: 'diagnostic', json: true })).toBe(0)
    const diagnostic = JSON.parse(output.join('')) as { operation: string; format: string; payloads: string; events: { seq: number }[] }
    expect(diagnostic).toMatchObject({ operation: 'export', format: 'diagnostic', payloads: 'omitted' })
    expect(diagnostic.events[0]?.seq).toBe(0)
    expect(output.join('')).not.toContain('childId')

    output.length = 0
    expect(await runSessionExport({ mode: 'session-export', profile: 'storage', session: 'session-1', exportFormat: 'raw', acknowledgeRaw: true, json: true })).toBe(0)
    expect(JSON.parse(output.join(''))).toMatchObject({
      operation: 'export',
      format: 'raw',
      acknowledged: true,
      filename: 'session.jsonl',
      session: { id: 'session-1' },
    })
    expect(output.join('')).toContain('tool-workflow/run-start')

    output.length = 0
    expect(await runSessionInspect({ mode: 'session-inspect', profile: 'storage', session: 'session-1', json: true })).toBe(0)
    expect(JSON.parse(output.join(''))).toMatchObject({ session: { id: 'session-1' }, eventCount: 6, lastSeq: 5 })

    output.length = 0
    expect(await runSessionVerify({ mode: 'session-verify', profile: 'storage', session: 'session-1', json: true })).toBe(0)
    expect(JSON.parse(output.join(''))).toMatchObject({ operation: 'verify', valid: true, eventCount: 6, lastSeq: 5 })

    output.length = 0
    expect(await runSessionTimeline({ mode: 'session-timeline', profile: 'storage', session: 'session-1', json: true })).toBe(0)
    const timeline = JSON.parse(output.join('')) as { operation: string; events: { seq: number; type: string }[] }
    expect(timeline.operation).toBe('timeline')
    expect(timeline.events.map(event => [event.seq, event.type])).toEqual([
      [0, 'turn/start'],
      [1, 'tool-workflow/run-start'],
      [2, 'tool-workflow/agent-start'],
      [3, 'tool-workflow/agent-end'],
      [4, 'tool-workflow/run-end'],
      [5, 'turn/end'],
    ])

    output.length = 0
    expect(await runWorkflowList({ mode: 'workflow-list', profile: 'storage', json: true })).toBe(0)
    expect(JSON.parse(output.join(''))).toMatchObject({
      workflows: [{ id: 'run-1', session: 'session-1', name: 'batch', agentsCompleted: 1, agentsOpen: 0, status: 'completed', stopReason: 'completed' }],
    })

    output.length = 0
    expect(await runWorkflowInspect({ mode: 'workflow-inspect', profile: 'storage', run: 'run-1', json: true })).toBe(0)
    const inspection = JSON.parse(output.join('')) as { workflow: { id: string; status: string }; events: { type: string }[] }
    expect(inspection.workflow).toMatchObject({ id: 'run-1', status: 'completed' })
    expect(inspection.events[0]?.type).toBe('tool-workflow/run-start')

    output.length = 0
    expect(await runWorkflowValidate({ mode: 'workflow-validate', profile: 'storage', run: 'run-1', json: true })).toBe(0)
    expect(JSON.parse(output.join(''))).toMatchObject({ operation: 'validate', valid: true })

    output.length = 0
    expect(await runSessionDelete({ mode: 'session-delete', profile: 'storage', session: 'session-1', dryRun: true, yes: false, noInput: true, json: true })).toBe(0)
    expect(JSON.parse(output.join(''))).toEqual({ schemaVersion: 1, operation: 'delete', profile: 'storage', backend: 'jsonl', deleted: 'session-1', dryRun: true, changed: false })

    output.length = 0
    expect(await runSessionDelete({ mode: 'session-delete', profile: 'storage', session: 'session-1', yes: true, json: true })).toBe(CLI_EXIT_CODES.security)
    expect(JSON.parse(output.join(''))).toMatchObject({
      schemaVersion: 1,
      operation: 'delete',
      profile: 'storage',
      session: 'session-1',
      supported: false,
    })
    output.length = 0
    expect(await runSessionList({ mode: 'session-list', profile: 'storage', json: true })).toBe(0)
    expect(JSON.parse(output.join(''))).toMatchObject({ sessions: [{ id: 'session-1' }] })
  })

  it('reports an incomplete workflow as interrupted after durable restart repair', async () => {
    const homeDir = home()
    const profileDir = profile(homeDir, 'storage', JSON.stringify({
      dsh: { profile: { bundles: ['@deepseek-ai/dsh-base'] } },
    }))
    writeFileSync(join(profileDir, 'cordis.patch.yml'), [
      '- id: session-persistence-jsonl',
      '  config:',
      "    root: !!js dshHomePath('sessions')",
      '    compression: none',
      '',
    ].join('\n'))
    seedIncompleteWorkflowSession(homeDir, 'session-incomplete')
    const output: string[] = []
    vi.spyOn(process.stdout, 'write').mockImplementation((chunk) => {
      output.push(String(chunk))
      return true
    })

    expect(await runWorkflowList({ mode: 'workflow-list', profile: 'storage', json: true })).toBe(0)
    expect(JSON.parse(output.join(''))).toMatchObject({
      workflows: [{
        id: 'run-incomplete',
        session: 'session-incomplete',
        status: 'interrupted',
        agentsOpen: 1,
      }],
    })

    output.length = 0
    expect(await runWorkflowInspect({ mode: 'workflow-inspect', profile: 'storage', run: 'run-incomplete', json: true })).toBe(0)
    expect(JSON.parse(output.join(''))).toMatchObject({
      workflow: { id: 'run-incomplete', status: 'interrupted', agentsOpen: 1 },
    })
  })

  it('joins the session projection to durable control status and writes operator cancellation intent', async () => {
    const homeDir = home()
    const profileDir = profile(homeDir, 'storage', JSON.stringify({
      dsh: { profile: { bundles: ['@deepseek-ai/dsh-base'] } },
    }))
    writeFileSync(join(profileDir, 'cordis.patch.yml'), [
      '- id: session-persistence-jsonl',
      '  config:',
      "    root: !!js dshHomePath('sessions')",
      '    compression: none',
      '',
    ].join('\n'))
    seedControlledWorkflow(homeDir, 'session-controlled', 'control-1')
    const output: string[] = []
    vi.spyOn(process.stdout, 'write').mockImplementation((chunk) => {
      output.push(String(chunk))
      return true
    })

    expect(await runWorkflowStatus({
      mode: 'workflow-status', profile: 'storage', run: 'run-controlled', json: true,
    })).toBe(0)
    expect(JSON.parse(output.join(''))).toMatchObject({
      operation: 'status',
      workflow: { id: 'run-controlled', controlId: 'control-1', status: 'interrupted' },
      control: { id: 'control-1', available: true, state: 'running', generation: 1, attempts: 1, maxAttempts: 3 },
    })

    output.length = 0
    expect(await runWorkflowCancel({
      mode: 'workflow-cancel', profile: 'storage', run: 'run-controlled', reason: 'operator stop', json: true,
    })).toBe(0)
    expect(JSON.parse(output.join(''))).toMatchObject({
      operation: 'cancel',
      session: 'session-controlled',
      run: 'run-controlled',
      controlId: 'control-1',
      state: 'cancelling',
      requested: true,
      reason: 'operator stop',
    })
    const saved = JSON.parse(readFileSync(join(homeDir, 'workflow-controls', 'control-1.json'), 'utf8')) as { state: string; cancellationReason: string }
    expect(saved).toMatchObject({ state: 'cancelling', cancellationReason: 'operator stop' })
  })

  it('lists durable workflows from existing session records and fails clearly for unknown runs', async () => {
    const homeDir = home()
    profile(homeDir, 'storage', JSON.stringify({
      dsh: { profile: { bundles: ['@deepseek-ai/dsh-base'] } },
    }))
    const output: string[] = []
    const errors: string[] = []
    vi.spyOn(process.stdout, 'write').mockImplementation((chunk) => {
      output.push(String(chunk))
      return true
    })
    vi.spyOn(process.stderr, 'write').mockImplementation((chunk) => {
      errors.push(String(chunk))
      return true
    })

    expect(await runWorkflowList({ mode: 'workflow-list', profile: 'storage', json: true })).toBe(0)
    expect(JSON.parse(output.join(''))).toEqual({
      schemaVersion: 1,
      operation: 'list',
      profile: 'storage',
      backend: 'jsonl',
      workflows: [],
    })
    output.length = 0
    expect(await runWorkflowInspect({ mode: 'workflow-inspect', profile: 'storage', run: 'run-1', json: true })).toBe(CLI_EXIT_CODES.notFound)
    expect(JSON.parse(output.join(''))).toEqual({
      schemaVersion: 1,
      operation: 'workflow inspect',
      valid: false,
      error: { category: 'notFound', code: CLI_EXIT_CODES.notFound, message: 'workflow run "run-1" was not found in the selected durable sessions' },
    })
    expect(errors).toEqual([])
    output.length = 0
    errors.length = 0
    expect(await runWorkflowValidate({ mode: 'workflow-validate', profile: 'storage', run: 'run-1', json: true })).toBe(CLI_EXIT_CODES.notFound)
    expect(JSON.parse(output.join(''))).toEqual({
      schemaVersion: 1,
      operation: 'workflow validate',
      valid: false,
      error: { category: 'notFound', code: CLI_EXIT_CODES.notFound, message: 'workflow run "run-1" was not found in the selected durable sessions' },
    })
    expect(errors).toEqual([])
  })

  it('reports orphan workflow records as session issues without attaching them to every run', async () => {
    const homeDir = home()
    const profileDir = profile(homeDir, 'storage', JSON.stringify({
      dsh: { profile: { bundles: ['@deepseek-ai/dsh-base'] } },
    }))
    writeFileSync(join(profileDir, 'cordis.patch.yml'), [
      '- id: session-persistence-jsonl',
      '  config:',
      "    root: !!js dshHomePath('sessions')",
      '    compression: none',
      '',
    ].join('\n'))
    seedSession(homeDir, 'session-1')
    appendFileSync(join(homeDir, 'sessions', '_no-cwd', 'session-1', 'session.jsonl'), `${JSON.stringify({
      type: 'tool-workflow/agent-end',
      seq: 6,
      time: 1006,
      data: { runId: 'orphan-run', seq: 1, outcome: 'failed' },
    })}\n`)
    const output: string[] = []
    vi.spyOn(process.stdout, 'write').mockImplementation((chunk) => {
      output.push(String(chunk))
      return true
    })

    expect(await runWorkflowList({ mode: 'workflow-list', profile: 'storage', json: true })).toBe(CLI_EXIT_CODES.validation)
    const listing = JSON.parse(output.join('')) as {
      workflows: { id: string }[]
      issues: { session: string; seq: number; detail: string }[]
    }
    expect(listing.workflows).toEqual([{ id: 'run-1', session: 'session-1', name: 'batch', startedAt: 1001, endedAt: 1004, status: 'completed', stopReason: 'completed', agentsStarted: 1, agentsCompleted: 1, agentsFailed: 0, agentsCancelled: 0, agentsOpen: 0 }])
    expect(listing.issues).toEqual([{
      session: 'session-1',
      seq: 6,
      detail: 'event 6: tool-workflow/agent-end references workflow run "orphan-run" before a matching start',
    }])

    output.length = 0
    expect(await runWorkflowValidate({ mode: 'workflow-validate', profile: 'storage', run: 'run-1', json: true })).toBe(CLI_EXIT_CODES.validation)
    expect(JSON.parse(output.join(''))).toMatchObject({
      operation: 'validate',
      valid: false,
      detail: 'event 6: tool-workflow/agent-end references workflow run "orphan-run" before a matching start',
      issues: [{ session: 'session-1', seq: 6 }],
    })
  })

  it('reports unknown tool-workflow records even when the durable event is marked ignorable', async () => {
    const homeDir = home()
    profile(homeDir, 'storage', JSON.stringify({
      dsh: { profile: { bundles: ['@deepseek-ai/dsh-base'] } },
    }))
    const profileDir = join(homeDir, 'profiles', 'storage')
    writeFileSync(join(profileDir, 'cordis.patch.yml'), [
      '- id: session-persistence-jsonl',
      '  config:',
      "    root: !!js dshHomePath('sessions')",
      '    compression: none',
      '',
    ].join('\n'))
    seedSession(homeDir, 'session-1')
    appendFileSync(join(homeDir, 'sessions', '_no-cwd', 'session-1', 'session.jsonl'), `${JSON.stringify({
      type: 'tool-workflow/future-record',
      seq: 6,
      time: 1006,
      ignorable: true,
      data: { runId: 'run-1', value: 'future' },
    })}\n`)
    const output: string[] = []
    vi.spyOn(process.stdout, 'write').mockImplementation((chunk) => {
      output.push(String(chunk))
      return true
    })

    expect(await runWorkflowValidate({ mode: 'workflow-validate', profile: 'storage', run: 'run-1', json: true }))
      .toBe(CLI_EXIT_CODES.validation)
    expect(JSON.parse(output.join(''))).toMatchObject({
      operation: 'validate',
      valid: false,
      issues: [{
        session: 'session-1',
        seq: 6,
        detail: 'event 6: unknown tool-workflow event type tool-workflow/future-record',
      }],
    })
  })
})
