import { existsSync, mkdirSync, mkdtempSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  runSkillCreate,
  runSkillInspect,
  runSkillList,
  runSkillUnsupported,
  runSkillValidate,
} from '../src/skill-operations.ts'
import { CLI_EXIT_CODES } from '../src/exit-codes.ts'

const originalHome = process.env.DSH_HOME
const originalAgentsHome = process.env.DSH_AGENTS_HOME

afterEach(() => {
  if (originalHome === undefined) delete process.env.DSH_HOME
  else process.env.DSH_HOME = originalHome
  if (originalAgentsHome === undefined) delete process.env.DSH_AGENTS_HOME
  else process.env.DSH_AGENTS_HOME = originalAgentsHome
  vi.restoreAllMocks()
})

function home(): string {
  const value = mkdtempSync(join(tmpdir(), 'dsh-skill-operations-'))
  process.env.DSH_HOME = value
  process.env.DSH_AGENTS_HOME = mkdtempSync(join(tmpdir(), 'dsh-agents-operations-'))
  return value
}

function captureOutput(): string[] {
  const output: string[] = []
  vi.spyOn(process.stdout, 'write').mockImplementation((chunk) => {
    output.push(String(chunk))
    return true
  })
  return output
}

function writeSkill(homeDir: string, name: string, description: string): string {
  const directory = join(homeDir, 'skills', name)
  mkdirSync(directory, { recursive: true })
  writeFileForTest(join(directory, 'SKILL.md'), [
    '---',
    `name: ${name}`,
    `description: ${description}`,
    'whenToUse: when the review task needs this guidance',
    '---',
    '',
    '# Review',
    '',
    'Use the guidance.',
    '',
  ].join('\n'))
  return directory
}

function writeFileForTest(path: string, content: string): void {
  writeFileSync(path, content, { mode: 0o600 })
}

describe('skill operational commands', () => {
  it('lists, inspects, and validates skills through the existing local registry', async () => {
    const homeDir = home()
    const skillPath = writeSkill(homeDir, 'review-code', 'Review source code.')
    const output = captureOutput()

    expect(await runSkillList({ mode: 'skill-list', cwd: mkdtempSync(join(tmpdir(), 'dsh-skill-cwd-')), json: true }))
      .toBe(CLI_EXIT_CODES.success)
    expect(JSON.parse(output.join('')) as unknown).toMatchObject({
      schemaVersion: 1,
      operation: 'list',
      complete: true,
      skills: [{ name: 'review-code', description: 'Review source code.', source: 'user-dsh' }],
    })

    output.length = 0
    expect(await runSkillInspect({ mode: 'skill-inspect', name: 'review-code', cwd: skillPath, json: true }))
      .toBe(CLI_EXIT_CODES.success)
    const inspection: unknown = JSON.parse(output.join('')) as unknown
    expect(inspection).toMatchObject({
      operation: 'inspect',
      skill: { name: 'review-code', path: join(skillPath, 'SKILL.md') },
    })
    const inspectedSkill = (inspection as { skill?: { content?: unknown } }).skill
    expect(inspectedSkill?.content).toContain('# Review')

    output.length = 0
    expect(await runSkillValidate({ mode: 'skill-validate', name: 'review-code', cwd: skillPath, json: true }))
      .toBe(CLI_EXIT_CODES.success)
    expect(JSON.parse(output.join(''))).toMatchObject({
      operation: 'validate',
      valid: true,
      skills: [{ name: 'review-code', discovered: true, loaded: true, valid: true }],
    })
  })

  it('requires confirmation, previews, then safely creates a local scaffold', async () => {
    const homeDir = home()
    const output = captureOutput()

    expect(await runSkillCreate({
      mode: 'skill-create', name: 'new-skill', dryRun: false, yes: false, noInput: true, json: true,
    })).toBe(CLI_EXIT_CODES.validation)
    expect(JSON.parse(output.join(''))).toMatchObject({
      operation: 'create', supported: true, confirmed: false, noInput: true,
    })
    expect(existsSync(join(homeDir, 'skills', 'new-skill'))).toBe(false)

    output.length = 0
    expect(await runSkillCreate({
      mode: 'skill-create', name: 'new-skill', dryRun: true, yes: false, noInput: true, json: true,
    })).toBe(CLI_EXIT_CODES.success)
    expect(JSON.parse(output.join(''))).toMatchObject({ operation: 'create', dryRun: true, changed: false })
    expect(existsSync(join(homeDir, 'skills', 'new-skill'))).toBe(false)

    output.length = 0
    expect(await runSkillCreate({
      mode: 'skill-create', name: 'new-skill', description: 'A local skill.', dryRun: false, yes: true, noInput: true, json: true,
    })).toBe(CLI_EXIT_CODES.success)
    expect(JSON.parse(output.join(''))).toMatchObject({ operation: 'create', dryRun: false, changed: true })
    const skillDir = join(homeDir, 'skills', 'new-skill')
    expect(readFileSync(join(skillDir, 'SKILL.md'), 'utf8')).toContain('description: "A local skill."')
    expect(statSync(join(skillDir, 'SKILL.md')).mode & 0o077).toBe(0)
    expect(existsSync(join(skillDir, 'README.md'))).toBe(true)
    expect(existsSync(join(skillDir, '.validation', 'fixture.yml'))).toBe(true)
  })

  it('returns validation and security codes for invalid or unsupported operations', async () => {
    home()
    const output = captureOutput()
    expect(await runSkillCreate({
      mode: 'skill-create', name: '../unsafe', dryRun: true, yes: false, noInput: true, json: true,
    })).toBe(CLI_EXIT_CODES.validation)
    expect(JSON.parse(output.join(''))).toMatchObject({ valid: false, error: { category: 'validation', code: CLI_EXIT_CODES.validation } })

    output.length = 0
    expect(runSkillUnsupported({ mode: 'skill-unsupported', action: 'install', target: 'remote-skill', json: true }))
      .toBe(CLI_EXIT_CODES.security)
    expect(JSON.parse(output.join(''))).toMatchObject({ operation: 'install', supported: false, target: 'remote-skill' })
  })

  it('reports a missing inspected skill without fabricating a definition', async () => {
    home()
    const output = captureOutput()
    expect(await runSkillInspect({ mode: 'skill-inspect', name: 'missing-skill', cwd: process.cwd(), json: true }))
      .toBe(CLI_EXIT_CODES.notFound)
    expect(JSON.parse(output.join(''))).toMatchObject({
      operation: 'inspect', valid: false, error: { category: 'notFound', code: CLI_EXIT_CODES.notFound },
    })
  })
})
