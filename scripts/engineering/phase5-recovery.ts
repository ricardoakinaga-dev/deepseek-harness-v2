/** Execute a keyless, local-process cold-recovery fixture for Phase 5. */

import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { Agent } from '@deepseek-ai/dsh-agent'
import {
  createWorkflowRecoveryCheckpoint,
  createWorkflowRecoveryEnvelope,
  decodeWorkflowControlRecord,
  WorkflowCapabilityRef,
  WorkflowControlId,
  WorkflowController,
  WorkflowIdempotencyKey,
  WorkflowLeaseId,
  WorkflowOperationId,
  WorkflowOwnerId,
  WorkflowParentRef,
  WorkflowProviderRef,
  WorkflowRecovery,
  WorkflowRecoveryStepRegistry,
  WorkflowRunId,
  WorkflowStepId,
  WorkflowSessionRef,
  serializeWorkflowRecoveryEnvelope,
} from '../../packages/workflow/workflow/src/index.ts'
import type {
  WorkflowControlPersistence,
  WorkflowEngine,
  WorkflowJsonValue,
  WorkflowRecoveryEnvelope,
  WorkflowRecoveryOperationInput,
  WorkflowRun,
  WorkflowStartRequest,
} from '../../packages/workflow/workflow/src/index.ts'
import { FileWorkflowControlPersistence } from '../../packages/workflow/workflow-control-file/src/index.ts'
import { currentWorktreeIdentity, FINGERPRINT_ALGORITHM } from './state-of-the-art-check.ts'

/** Version of the Phase 5 recovery fixture report. */
export const PHASE5_RECOVERY_REPORT_VERSION = 1 as const

/** Stable program name emitted by the recovery fixture. */
export const PHASE5_RECOVERY_PROGRAM = 'phase5-cold-workflow-recovery' as const

/** Default machine-readable cold-recovery evidence path. */
export const DEFAULT_PHASE5_RECOVERY_OUTPUT = 'artifacts/engineering/phase5/recovery/restart.json' as const

/** Exit code used by the writer child to model controlled process death. */
export const PHASE5_RECOVERY_CONTROLLED_DEATH_EXIT = 37 as const

/** Report from the real child-process recovery fixture. */
export interface Phase5RecoveryReport {
  readonly schemaVersion: typeof PHASE5_RECOVERY_REPORT_VERSION
  readonly program: typeof PHASE5_RECOVERY_PROGRAM
  readonly status: 'reattached' | 'refused'
  readonly writerExitCode: number | null
  readonly recoveryExitCode: number | null
  readonly persistedControlState: string
  readonly recoveryState: string
  readonly recoveryGeneration: number | null
  readonly capturedAt: string
  readonly commit: string
  readonly worktreeFingerprint: string
  readonly fingerprintAlgorithm: typeof FINGERPRINT_ALGORITHM
  readonly limitations: readonly string[]
}

const CONTROL_ID = WorkflowControlId('phase5-recovery-control')
const WORKFLOW_ID = WorkflowRunId('phase5-recovery-workflow')
const OPERATION_ID = WorkflowOperationId('phase5-recovery-operation')
const IDEMPOTENCY_KEY = WorkflowIdempotencyKey('phase5-recovery-idempotency')
const STEP_ID = WorkflowStepId('phase5.recover')
const REQUEST: WorkflowStartRequest = {
  script: 'return null',
  meta: { name: 'phase5-recovery', description: 'local cold recovery fixture' },
  parent: { id: 'phase5-recovery-parent' } as Agent,
  runId: WORKFLOW_ID,
}
const IDENTITY = {
  controlId: CONTROL_ID,
  workflowId: WORKFLOW_ID,
  sessionRef: WorkflowSessionRef('phase5-session-reference'),
  parentRef: WorkflowParentRef('phase5-parent-reference'),
  capabilityRef: WorkflowCapabilityRef('phase5-workflow-capability'),
  providerRef: WorkflowProviderRef('phase5-local-provider'),
} as const

function operation(overrides: Partial<WorkflowRecoveryOperationInput> = {}): WorkflowRecoveryOperationInput {
  return {
    kind: 'registered',
    operationId: OPERATION_ID,
    idempotencyKey: IDEMPOTENCY_KEY,
    idempotent: true,
    settlement: 'pending',
    value: null,
    ...overrides,
  }
}

function envelope(generation: number, operationInput: WorkflowRecoveryOperationInput): WorkflowRecoveryEnvelope {
  const checkpoint = createWorkflowRecoveryCheckpoint({
    generation,
    stepId: STEP_ID,
    stepVersion: 1,
    input: { marker: 'child-before-death' },
    operation: operationInput,
  })
  return createWorkflowRecoveryEnvelope({
    ...IDENTITY,
    checkpoint,
    settlement: {
      state: 'pending',
      operationId: operationInput.operationId,
      ...(operationInput.idempotencyKey === undefined ? {} : { idempotencyKey: operationInput.idempotencyKey }),
    },
  })
}

function testEngine(): WorkflowEngine {
  const run: WorkflowRun = {
    id: WorkflowRunId('phase5-engine-run'),
    meta: REQUEST.meta,
    result: Promise.resolve({ value: null, stopReason: 'completed', agentsStarted: 0 }),
    cancel: () => {},
    dispose: async () => {},
  }
  return { start: () => run } as unknown as WorkflowEngine
}

async function openController(persistence: WorkflowControlPersistence): Promise<WorkflowController> {
  const initial = envelope(0, operation())
  return WorkflowController.open(testEngine(), persistence, REQUEST, {
    id: CONTROL_ID,
    initialStep: serializeWorkflowRecoveryEnvelope(initial),
    leaseDurationMs: 100,
    maxAttempts: 2,
    createLeaseId: () => WorkflowLeaseId(`phase5-lease-${String(process.pid)}`),
  })
}

async function writeChild(filename: string): Promise<void> {
  const controller = await openController(new FileWorkflowControlPersistence(filename))
  const token = await controller.acquire(WorkflowOwnerId(`writer-${String(process.pid)}`))
  await controller.beginSideEffect(token, {
    operationId: OPERATION_ID,
    idempotencyKey: IDEMPOTENCY_KEY,
    idempotent: true,
  })
  const value: WorkflowJsonValue = { persistedBy: 'writer-child' }
  await controller.settleSideEffect(token, { operationId: OPERATION_ID, idempotencyKey: IDEMPOTENCY_KEY, value })
  const checkpoint = envelope(1, operation({ settlement: 'settled', value }))
  await controller.checkpoint(token, { nextStep: serializeWorkflowRecoveryEnvelope(checkpoint) })
  process.stdout.write(JSON.stringify({ state: (await controller.snapshot()).state, pid: process.pid }) + '\n')
  process.exitCode = PHASE5_RECOVERY_CONTROLLED_DEATH_EXIT
}

async function recoverChild(filename: string): Promise<void> {
  const controller = await openController(new FileWorkflowControlPersistence(filename))
  const registry = new WorkflowRecoveryStepRegistry()
  registry.register({
    id: STEP_ID,
    version: 1,
    execute: input => ({ kind: 'completed', value: { recovered: input, pid: process.pid } }),
  })
  const recovery = new WorkflowRecovery(controller, {
    identity: IDENTITY,
    registry,
    references: {
      capability: reference => reference === IDENTITY.capabilityRef,
      provider: reference => reference === IDENTITY.providerRef,
      session: reference => reference === IDENTITY.sessionRef,
      parent: reference => reference === IDENTITY.parentRef,
    },
  })
  const attached = await recovery.reattach(WorkflowOwnerId(`recovery-${String(process.pid)}`))
  if (attached.token === undefined) {
    process.stdout.write(JSON.stringify({ status: 'refused', state: attached.state, refusal: attached.refusal }) + '\n')
    process.exitCode = 2
    return
  }
  const result = await recovery.execute(attached.token)
  process.stdout.write(JSON.stringify({
    status: result.status,
    state: result.state,
    generation: result.record?.generation ?? null,
    refusal: result.refusal,
  }) + '\n')
  process.exitCode = result.status === 'settled' && result.state === 'completed' ? 0 : 2
}

function cleanEnvironment(): NodeJS.ProcessEnv {
  const environment: NodeJS.ProcessEnv = {}
  for (const [key, value] of Object.entries(process.env)) {
    if (!/(?:API_KEY|ACCESS_KEY|SECRET|TOKEN|PASSWORD|PRIVATE_KEY|CREDENTIAL)/iu.test(key)) environment[key] = value
  }
  return environment
}

function childResult(output: string): Record<string, unknown> {
  const lines = output.trim().split(/\r?\n/u)
  const last = lines.at(-1)
  if (last === undefined || last.length === 0) throw new Error('phase5 recovery child produced no JSON report')
  const value = JSON.parse(last) as unknown
  if (typeof value !== 'object' || value === null || Array.isArray(value)) throw new Error('phase5 recovery child report is not an object')
  return value as Record<string, unknown>
}

function spawnChild(mode: '--write' | '--recover', filename: string, repoRoot: string): { readonly status: number | null; readonly output: string } {
  const result = spawnSync(process.execPath, ['--import', 'tsx/esm', fileURLToPath(import.meta.url), mode, filename], {
    cwd: repoRoot,
    env: cleanEnvironment(),
    encoding: 'utf8',
    timeout: 30_000,
    maxBuffer: 1_000_000,
  })
  if (result.error !== undefined) throw result.error
  return { status: result.status, output: `${result.stdout}${result.stderr}` }
}

/** Run a real writer-child death followed by a real recovery-child reattach. */
export async function runPhase5RecoveryFixture(repoRoot = process.cwd()): Promise<Phase5RecoveryReport> {
  const scratch = mkdtempSync(join(tmpdir(), 'dsh-phase5-recovery-'))
  const filename = join(scratch, 'workflow-control.json')
  try {
    const writer = spawnChild('--write', filename, repoRoot)
    if (writer.status !== PHASE5_RECOVERY_CONTROLLED_DEATH_EXIT) {
      throw new Error(`phase5 recovery writer did not die with the controlled code (${String(writer.status)})`)
    }
    const persisted = decodeWorkflowControlRecord(JSON.parse(readFileSync(filename, 'utf8')) as unknown)
    await new Promise<void>((resolve) => { setTimeout(resolve, 150) })
    const recoveryChild = spawnChild('--recover', filename, repoRoot)
    const child = childResult(recoveryChild.output)
    const status = child.status
    const state = child.state
    const generation = child.generation
    const identity = currentWorktreeIdentity(resolve(repoRoot))
    return {
      schemaVersion: PHASE5_RECOVERY_REPORT_VERSION,
      program: PHASE5_RECOVERY_PROGRAM,
      status: status === 'reattached' || status === 'settled' ? 'reattached' : 'refused',
      writerExitCode: writer.status,
      recoveryExitCode: recoveryChild.status,
      persistedControlState: persisted.state,
      recoveryState: typeof state === 'string' ? state : 'unknown',
      recoveryGeneration: typeof generation === 'number' ? generation : null,
      capturedAt: new Date().toISOString(),
      commit: identity.commit,
      worktreeFingerprint: identity.worktreeFingerprint,
      fingerprintAlgorithm: FINGERPRINT_ALGORITHM,
      limitations: [
        'The fixture proves local JSON persistence and a controlled process restart only.',
        'It does not claim arbitrary VM recovery, multi-host ownership, distributed SQLite, or exactly-once external effects.',
      ],
    }
  } finally {
    rmSync(scratch, { recursive: true, force: true })
  }
}

async function main(): Promise<void> {
  const mode = process.argv[2]
  const filename = process.argv[3]
  if ((mode === '--write' || mode === '--recover') && filename !== undefined) {
    if (mode === '--write') await writeChild(filename)
    else await recoverChild(filename)
    return
  }
  const rawArgs = process.argv.slice(2)
  const args = rawArgs[0] === '--' ? rawArgs.slice(1) : rawArgs
  const outputIndex = args.indexOf('--output')
  if (outputIndex >= 0 && (outputIndex !== 0 || args[1] === undefined || args.length !== 2)) {
    throw new Error('phase5 recovery accepts only --output PATH')
  }
  if (outputIndex < 0 && args.length > 0) throw new Error('phase5 recovery accepts only --output PATH')
  const output = outputIndex < 0 ? DEFAULT_PHASE5_RECOVERY_OUTPUT : args[1]
  if (output === undefined) throw new Error('phase5 recovery output path is missing')
  const report = await runPhase5RecoveryFixture()
  mkdirSync(dirname(resolve(output)), { recursive: true })
  writeFileSync(resolve(output), `${JSON.stringify(report, null, 2)}\n`, 'utf8')
  process.stdout.write(`${JSON.stringify(report)}\n`)
}

if (import.meta.main) {
  void main().catch((error: unknown) => {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`)
    process.exitCode = 1
  })
}
