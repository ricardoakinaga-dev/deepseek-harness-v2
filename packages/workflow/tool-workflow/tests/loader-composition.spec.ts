import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import Loader from '@deepseek-ai/cordis-plugin-loader'
import Include from '@deepseek-ai/cordis-plugin-include'
import SystemPrompt from '@deepseek-ai/dsh-system-prompt'
import ToolRuntime from '@deepseek-ai/dsh-tools'
import SubagentRuntime from '@deepseek-ai/dsh-subagent'
import type { Agent } from '@deepseek-ai/dsh-agent'
import type { SubagentProvider } from '@deepseek-ai/dsh-subagent'
import WorkerThreadWorkflowEngine from '@deepseek-ai/dsh-workflow-worker-thread'
import FileWorkflowControlRegistry from '@deepseek-ai/dsh-workflow-control-file'
import { CallId } from '@deepseek-ai/dsh-llm'
import { Session, SessionId } from '@deepseek-ai/dsh-session'
import type { Context as CordisContext } from '@deepseek-ai/cordis'
import * as toolWorkflow from '../src/index.ts'

const roots: string[] = []
let context: Context | undefined

afterEach(async () => {
  await context?.fiber.dispose()
  context = undefined
  await Promise.all(roots.splice(0).map(root => rm(root, { recursive: true, force: true })))
})

/** A real Loader entry that supplies the worker engine's only external seam. */
const loaderProvider = {
  name: 'workflow-loader-provider',
  inject: ['subagents'],
  apply(ctx: CordisContext): void {
    const provider: SubagentProvider = {
      name: 'loader',
      capabilities: { outputSchema: true, depthLimit: true, toolFilter: true, persona: true },
      inheritsParentContext: false,
      start: () => Promise.reject(new Error('the loader fixture must not start a child')),
    }
    ctx.subagents.registerProvider(provider)
  },
}

/** Boot the worker, control provider, and model-facing consumer from YAML. */
async function bootComposition(root: string): Promise<Context> {
  const configPath = join(root, 'cordis.yml')
  await writeFile(configPath, [
    "- name: '@deepseek-ai/dsh-system-prompt'",
    "- name: '@deepseek-ai/dsh-tools'",
    "- name: '@deepseek-ai/dsh-subagent'",
    '- name: workflow-loader-provider',
    "- name: '@deepseek-ai/dsh-workflow-worker-thread'",
    '  config:',
    '    provider: loader',
    '    maxConcurrentAgents: 1',
    '    disposeGraceMs: 100',
    "- name: '@deepseek-ai/dsh-workflow-control-file'",
    '  config:',
    `    root: ${JSON.stringify(join(root, 'workflow-controls'))}`,
    "- name: '@deepseek-ai/dsh-tool-workflow'",
    '',
  ].join('\n'), { mode: 0o600 })

  const booted = new Context()
  booted.baseUrl = pathToFileURL(root).href + '/'
  await booted.plugin(Loader)
  booted.loader.builtins.include = Include
  booted.loader.internal = {
    version: 'v2',
    async import(specifier: string) {
      const modules = new Map<string, unknown>([
        ['@deepseek-ai/dsh-system-prompt', SystemPrompt],
        ['@deepseek-ai/dsh-tools', ToolRuntime],
        ['@deepseek-ai/dsh-subagent', SubagentRuntime],
        ['workflow-loader-provider', loaderProvider],
        ['@deepseek-ai/dsh-workflow-worker-thread', WorkerThreadWorkflowEngine],
        ['@deepseek-ai/dsh-workflow-control-file', FileWorkflowControlRegistry],
        ['@deepseek-ai/dsh-tool-workflow', toolWorkflow],
      ])
      const module = modules.get(specifier)
      if (module === undefined) throw new Error(`unexpected Loader import: ${specifier}`)
      return module
    },
  } as unknown as NonNullable<typeof booted.loader.internal>
  await booted.loader.create({ name: 'cordis:include', config: { path: pathToFileURL(configPath).href } })
  await booted.loader.await()
  return booted
}

describe('dsh-tool-workflow through a real cordis.yml Loader composition', () => {
  it('settles a controlled run through the real worker and file provider', async () => {
    const root = await mkdtemp(join(tmpdir(), 'dsh-tool-workflow-loader-'))
    roots.push(root)
    context = await bootComposition(root)
    const session = Session.create(SessionId('loader-controlled-session'))
    const parent = { id: session.id, options: {}, session } as unknown as Agent

    const result = await context.tools.execute({
      signal: new AbortController().signal,
      callId: CallId('loader-controlled-call'),
      name: 'workflow',
      arguments: {
        script: 'return { controlled: true }',
        meta: { name: 'loader-controlled', description: 'real composition' },
      },
      agent: parent,
    })

    expect(result.isError).toBe(false)
    if (result.isError) throw new Error('expected the real controlled workflow to succeed')
    expect(result.value).toMatchObject({ agentsStarted: 0, result: { controlled: true } })

    const registry = context.get('workflowControlRegistry') as FileWorkflowControlRegistry
    const records = await registry.list()
    expect(records).toHaveLength(1)
    expect(records[0]).toMatchObject({
      state: 'settled',
      result: { controlled: true },
    })
    expect(session.events.map(event => event.type)).toEqual([
      'tool-workflow/run-start',
      'tool-workflow/run-end',
    ])
    expect(session.events[0]).toMatchObject({
      type: 'tool-workflow/run-start',
      data: { controlId: records[0]!.id, name: 'loader-controlled' },
    })
  })

  it('settles cancellation through the real worker and file provider', async () => {
    const root = await mkdtemp(join(tmpdir(), 'dsh-tool-workflow-loader-cancel-'))
    roots.push(root)
    context = await bootComposition(root)
    const session = Session.create(SessionId('loader-cancel-session'))
    const parent = { id: session.id, options: {}, session } as unknown as Agent
    const signal = new AbortController()
    const pending = context.tools.execute({
      signal: signal.signal,
      callId: CallId('loader-cancel-call'),
      name: 'workflow',
      arguments: {
        script: 'await new Promise(() => {})\nreturn { unreachable: true }',
        meta: { name: 'loader-cancel', description: 'real cancellation' },
      },
      agent: parent,
    })

    await new Promise(resolve => setTimeout(resolve, 20))
    signal.abort('operator stop')
    const result = await pending
    expect(result.isError).toBe(true)
    expect((result.content[0] as { text: string }).text).toContain('cancelled')

    const registry = context.get('workflowControlRegistry') as FileWorkflowControlRegistry
    const records = await registry.list()
    expect(records).toHaveLength(1)
    expect(records[0]).toMatchObject({ state: 'settled', result: null })
    expect(session.events.map(event => event.type)).toEqual([
      'tool-workflow/run-start',
      'tool-workflow/run-end',
    ])
    expect(session.events[1]).toMatchObject({
      type: 'tool-workflow/run-end',
      data: { stopReason: 'cancelled' },
    })
  })
})
