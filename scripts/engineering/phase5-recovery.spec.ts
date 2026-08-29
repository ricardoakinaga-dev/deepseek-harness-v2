import { describe, expect, it } from 'vitest'
import {
  PHASE5_RECOVERY_CONTROLLED_DEATH_EXIT,
  runPhase5RecoveryFixture,
} from './phase5-recovery.ts'

describe('phase 5 cold recovery fixture', () => {
  it('uses a real child process, persists locally, dies, and reattaches in a new process', async () => {
    const report = await runPhase5RecoveryFixture(process.cwd())

    expect(report).toMatchObject({
      schemaVersion: 1,
      program: 'phase5-cold-workflow-recovery',
      status: 'reattached',
      writerExitCode: PHASE5_RECOVERY_CONTROLLED_DEATH_EXIT,
      recoveryExitCode: 0,
      persistedControlState: 'admitted',
      recoveryState: 'completed',
      recoveryGeneration: 2,
    })
    expect(report.limitations.join(' ')).toContain('arbitrary VM recovery')
    expect(report.limitations.join(' ')).toContain('multi-host')
  }, 30_000)
})
