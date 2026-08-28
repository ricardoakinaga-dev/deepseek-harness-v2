import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'
import { execa } from 'execa'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  readWorkflowInventory,
  renderInventory,
  runPluginInventory,
  type SessionInspectionInventory,
  type SessionInventory,
  type SkillInspectionInventory,
} from '../src/inventory.ts'

const homes: string[] = []
const repoRoot = fileURLToPath(new URL('../../../', import.meta.url))
const sourceBin = fileURLToPath(new URL('../src/bin.ts', import.meta.url))

afterEach(() => {
  vi.restoreAllMocks()
  for (const home of homes.splice(0)) rmSync(home, { recursive: true, force: true })
})

function makeHome(): string {
  const home = mkdtempSync(join(tmpdir(), 'dsh-inventory-'))
  homes.push(home)
  return home
}

describe('readWorkflowInventory', () => {
  it('reports the enabled workflow engine, not merely workflow-related rows', () => {
    expect(readWorkflowInventory('web', makeHome())).toMatchObject({
      profile: 'web',
      engineConfigured: false,
      configuredEntries: [
        { id: 'workflow-worker-thread', enabled: false },
        { id: 'tool-workflow', enabled: false },
        { id: 'ui-workflow-run', enabled: true },
      ],
    })
    expect(readWorkflowInventory('headless', makeHome())).toMatchObject({
      profile: 'headless',
      engineConfigured: true,
      configuredEntries: [
        { id: 'workflow-worker-thread', enabled: true },
        { id: 'tool-workflow', enabled: true },
      ],
    })
  })
})

describe('inventory rendering', () => {
  it('renders stable JSON and human session projections', () => {
    const value: SessionInventory = {
      schemaVersion: 1,
      storage: 'jsonl',
      root: '/tmp/home/sessions',
      sessions: [{ id: 'session-1', createdAt: 0, origin: 'subagent', agentPreset: 'standard' }],
    }
    expect(JSON.parse(renderInventory(value, 'json', 'agent', 'list'))).toEqual(value)
    expect(renderInventory(value, 'human', 'agent', 'list')).toContain(
      'Agents (1) [jsonl]:\n  - session-1 (1970-01-01T00:00:00.000Z origin=subagent preset=standard)\n',
    )
  })

  it('renders inspection, skill, and workflow human forms', () => {
    const session: SessionInspectionInventory = { schemaVersion: 1, storage: 'jsonl', session: { id: 's' } }
    expect(renderInventory(session, 'human', 'session', 'replay')).toBe('session replay:\n{\n  "id": "s"\n}\n')
    const skill: SkillInspectionInventory = { schemaVersion: 1, cwd: '/tmp', valid: false, skill: null }
    expect(renderInventory(skill, 'human', 'skill', 'validate')).toBe('Skill not found:\nnull\n')
    expect(renderInventory({ schemaVersion: 1, profile: 'web', engineConfigured: false, configuredEntries: [], note: 'note' }, 'human', 'workflow', 'list'))
      .toBe('Workflow engine: not configured\nnote\n')
  })
})

describe('runPluginInventory', () => {
  it('emits a safe missing-entry result and returns failure for inspection', () => {
    const stdout = vi.spyOn(process.stdout, 'write').mockReturnValue(true)
    expect(runPluginInventory('web', 'inspect', 'missing-plugin', 'json')).toBe(1)
    expect(JSON.parse(String(stdout.mock.calls[0]?.[0]))).toMatchObject({ valid: false, plugin: null })
  })
})

describe('source CLI inventory transcript', () => {
  it('captures a keyless workflow inventory projection', async () => {
    const home = makeHome()
    const result = await execa(process.execPath, [
      '--import', 'tsx/esm', sourceBin, 'workflow', 'list', '--profile', 'web', '--json',
    ], {
      cwd: repoRoot,
      env: { ...process.env, DSH_HOME: home },
      reject: false,
    })

    expect({
      exitCode: result.exitCode,
      stderr: result.stderr,
      inventory: JSON.parse(result.stdout) as unknown,
    }).toMatchInlineSnapshot(`
      {
        "exitCode": 0,
        "inventory": {
          "configuredEntries": [
            {
              "enabled": false,
              "id": "workflow-worker-thread",
              "module": "@deepseek-ai/dsh-workflow-worker-thread",
            },
            {
              "enabled": false,
              "id": "tool-workflow",
              "module": "@deepseek-ai/dsh-tool-workflow",
            },
            {
              "enabled": true,
              "id": "ui-workflow-run",
              "module": "@deepseek-ai/dsh-client-ui-workflow-run",
            },
          ],
          "engineConfigured": false,
          "note": "Workflow definitions are runtime scripts; execution remains owned by the configured workflow engine and is not started by this read-only command.",
          "profile": "web",
          "schemaVersion": 1,
        },
        "stderr": "",
      }
    `)
  }, 15_000)
})
