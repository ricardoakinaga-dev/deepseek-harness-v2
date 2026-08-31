import { describe, expect, it } from 'vitest'
import {
  ExecutionId,
  assertExecutionResult,
  classifyExecution,
  finishExecution,
  startExecution,
} from '@deepseek-ai/dsh-execution-result'

describe('execution-result', () => {
  it('keeps successful process facts independent from output text', () => {
    const result = finishExecution(startExecution('bash', 100, ExecutionId('exec-1')), {
      finishedAt: 125,
      exitCode: 0,
      stdout: 'timeout happened in a log line',
      stderr: 'failure is mentioned here',
    })

    expect(result).toMatchObject({
      executionStatus: 'completed',
      semanticStatus: 'success',
      failureCategory: null,
      retryable: false,
      durationMs: 25,
    })
    expect(result.stdout.text).toContain('timeout')
  })

  it('does not turn a zero exit code into semantic success after a timeout', () => {
    const result = finishExecution(startExecution('bash', 100, ExecutionId('exec-timeout')), {
      finishedAt: 150,
      exitCode: 0,
      timedOut: true,
    })

    expect(result.executionStatus).toBe('timed-out')
    expect(result.semanticStatus).toBe('failure')
    expect(result.failureCategory).toBe('TIMEOUT')
    expect(result.retryable).toBe(true)
  })

  it('keeps cancellation, signal, and command failure distinct', () => {
    expect(classifyExecution({ cancelled: true, exitCode: 0 })).toMatchObject({
      executionStatus: 'cancelled', failureCategory: 'CANCELLED', semanticStatus: 'failure',
    })
    expect(classifyExecution({ signal: 'SIGTERM', exitCode: null })).toMatchObject({
      executionStatus: 'signaled', failureCategory: 'SIGNAL_TERMINATION', semanticStatus: 'failure',
    })
    expect(classifyExecution({ exitCode: 17 })).toMatchObject({
      executionStatus: 'failed', failureCategory: 'COMMAND_FAILURE', semanticStatus: 'failure',
    })
  })

  it('preserves explicit producer categories and output truncation metadata', () => {
    const result = finishExecution(startExecution('vitest', 10, ExecutionId('exec-test')), {
      finishedAt: 30,
      transportStatus: 'ok',
      semanticStatus: 'failure',
      failureCategory: 'TEST_FAILURE',
      exitCode: 0,
      stdout: { text: 'tail', truncated: true, spillPath: '/tmp/test.log' },
      stderr: { text: '', truncated: false },
    })

    expect(result.failureCategory).toBe('TEST_FAILURE')
    expect(result.stdout).toEqual({ text: 'tail', truncated: true, spillPath: '/tmp/test.log' })
    expect(Object.isFrozen(result)).toBe(true)
    expect(Object.isFrozen(result.stdout)).toBe(true)
  })

  it('rejects false completion and invalid time arithmetic', () => {
    const valid = finishExecution(startExecution('tool', 10, ExecutionId('exec-valid')), { finishedAt: 11, exitCode: 0 })
    expect(() => { assertExecutionResult({ ...valid, timedOut: true }) }).toThrow(/timed-out/)
    expect(() => finishExecution(startExecution('tool', 10, ExecutionId('exec-time')), { finishedAt: 9 }))
      .toThrow(/must not precede/)
    expect(() => startExecution('  ')).toThrow(/non-empty/)
  })

  it('rejects contradictory lifecycle facts and never treats unknown transport as success', () => {
    expect(() => classifyExecution({ timedOut: true, cancelled: true })).toThrow(/timed-out and cancelled/)
    expect(finishExecution(startExecution('tool', 10, ExecutionId('exec-transport')), {
      finishedAt: 12,
      transportStatus: 'unknown',
      exitCode: 0,
    })).toMatchObject({
      executionStatus: 'transport-failed',
      semanticStatus: 'unknown',
      failureCategory: 'TOOL_PROTOCOL_ERROR',
    })
    expect(() => ExecutionId('')).toThrow(/non-empty/)
    expect(() => finishExecution(startExecution('tool', 10, ExecutionId('exec-no-facts')), { finishedAt: 11 }))
      .toThrow(/explicit terminal fact/)
  })

  it('keeps an explicit semantic failure category separate from process completion', () => {
    expect(finishExecution(startExecution('pnpm', 10, ExecutionId('exec-build')), {
      finishedAt: 11,
      exitCode: 0,
      failureCategory: 'BUILD_FAILURE',
    })).toMatchObject({
      executionStatus: 'completed',
      semanticStatus: 'failure',
      failureCategory: 'BUILD_FAILURE',
    })
  })

  it('keeps completed lifecycle separate from partial semantic results', () => {
    expect(finishExecution(startExecution('tool', 10, ExecutionId('exec-partial')), {
      finishedAt: 11,
      exitCode: 0,
      semanticStatus: 'partial',
    })).toMatchObject({
      executionStatus: 'completed',
      semanticStatus: 'partial',
      failureCategory: 'TOOL_EXECUTION_ERROR',
    })
    const valid = finishExecution(startExecution('tool', 10, ExecutionId('exec-null-exit')), {
      finishedAt: 11,
      exitCode: 0,
    })
    expect(() => { assertExecutionResult({ ...valid, exitCode: null }) }).toThrow('exitCode 0')
  })
})
