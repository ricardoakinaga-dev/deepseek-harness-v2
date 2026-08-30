/**
 * Package-owned invariant companion for `@deepseek-ai/dsh-compaction-tool-result-pruner`.
 * @module @deepseek-ai/dsh-compaction-tool-result-pruner/invariant
 */

/* jscpd:ignore-start */
import type { Context } from '@deepseek-ai/cordis'
import { isReplacementSurfaceEvent } from '@deepseek-ai/dsh-session'
import type { Session, SessionEvent } from '@deepseek-ai/dsh-session'
import type { InvariantFailure, InvariantInstaller } from '@deepseek-ai/dsh-invariants'
import type {} from '@deepseek-ai/dsh-compaction'

const PACKAGE_NAME = '@deepseek-ai/dsh-compaction-tool-result-pruner'

/** Cordis companion plugin name. */
export const name = 'compaction-tool-result-pruner-invariant'
/** Services required before the companion can register. */
export const inject = ['invariants']

interface PendingPrune {
  readonly markerSeq: number
  readonly shadowedRange: { readonly start: number; readonly end: number }
  readonly shadowedSeqs: readonly number[]
}

interface PrunerTrace {
  pending: PendingPrune | undefined
}

type PrunerTransition =
  | { readonly kind: 'start'; readonly pending: PendingPrune }
  | { readonly kind: 'complete' }

/** Check one non-negative safe event sequence. */
function isEventSeq(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
}

/** Validate the shadow-price marker before its replacement can be committed. */
function validateMarker(
  event: SessionEvent<'compaction/prune'>,
  trace: PrunerTrace,
  fail: InvariantFailure,
): PrunerTransition {
  if (trace.pending !== undefined) {
    fail('compaction/prune must be followed by its tool/result replacement')
  }
  const { shadowedRange, shadowedSeqs, shadowedTokenCount } = event.data
  if (!isEventSeq(shadowedRange.start) || !isEventSeq(shadowedRange.end)) {
    fail('compaction/prune shadowedRange must contain non-negative safe integers')
  }
  if (shadowedSeqs.length === 0) fail('compaction/prune shadowedSeqs must be non-empty')
  if (shadowedSeqs[0] !== shadowedRange.start || shadowedSeqs.at(-1) !== shadowedRange.end) {
    fail('compaction/prune shadowedRange must match the first and last shadowedSeqs')
  }
  if (!Number.isSafeInteger(shadowedTokenCount) || shadowedTokenCount < 0) {
    fail('compaction/prune shadowedTokenCount must be a non-negative safe integer')
  }
  const seen = new Set<number>()
  for (const seq of shadowedSeqs) {
    if (!isEventSeq(seq)) fail('compaction/prune shadowedSeqs must contain non-negative safe integers')
    if (seen.has(seq)) fail('compaction/prune shadowedSeqs must not contain duplicates')
    seen.add(seq)
  }
  return {
    kind: 'start',
    pending: {
      markerSeq: event.seq,
      shadowedRange: { start: shadowedRange.start, end: shadowedRange.end },
      shadowedSeqs: [...shadowedSeqs],
    },
  }
}

/** Validate the exact replacement paired with one shadow-price marker. */
function validateReplacement(
  session: Session,
  event: SessionEvent<'tool/result'>,
  pending: PendingPrune,
  fail: InvariantFailure,
): PrunerTransition {
  if (!isReplacementSurfaceEvent(event)) {
    fail('compaction/prune must be followed immediately by a tool/result surface replacement')
  }
  if (event.surfaceOp.start !== pending.shadowedRange.start
    || event.surfaceOp.end !== pending.shadowedRange.end) {
    fail('tool-result replacement range does not match compaction/prune')
  }
  const sourceEventSeqs = event.sourceEventSeqs
  if (sourceEventSeqs === undefined
    || sourceEventSeqs.length !== pending.shadowedSeqs.length
    || sourceEventSeqs.some((seq, index) => seq !== pending.shadowedSeqs[index])) {
    fail('tool-result replacement sourceEventSeqs does not match compaction/prune')
  }
  if (pending.shadowedSeqs.length !== 1) {
    fail('tool-result pruning must replace exactly one shadowed result')
  }
  const originalSeq = pending.shadowedSeqs.at(0)
  if (!isEventSeq(originalSeq)) fail('compaction/prune must cite one safe original event sequence')
  const original = session.events[originalSeq]
  if (original?.type !== 'tool/result') {
    fail('compaction/prune must cite an existing tool/result')
  }
  if (event.data.message.source.callId !== original.data.message.source.callId) {
    fail('tool-result replacement must preserve the original tool call id')
  }
  if (pending.markerSeq !== event.seq - 1) {
    fail('tool-result replacement must be adjacent to compaction/prune')
  }
  return { kind: 'complete' }
}

/** Validate one pruner event without changing committed trace state. */
function validateEvent(
  session: Session,
  trace: PrunerTrace,
  event: SessionEvent,
  fail: InvariantFailure,
): PrunerTransition | undefined {
  if (event.type === 'compaction/prune') return validateMarker(event, trace, fail)
  if (trace.pending !== undefined) {
    if (event.type === 'tool/result') return validateReplacement(session, event, trace.pending, fail)
    fail('compaction/prune must be followed immediately by its tool/result replacement')
  }
  return undefined
}

/** Apply a validated event after the session publication has committed it. */
function applyTransition(trace: PrunerTrace, transition: PrunerTransition): void {
  trace.pending = transition.kind === 'start' ? transition.pending : undefined
}

/** Install the marker/replacement adjacency and provenance checks. */
const install: InvariantInstaller = Object.assign((ctx: Context, fail: InvariantFailure) => {
  const traces = new WeakMap<Session, PrunerTrace>()
  const staged = new WeakMap<SessionEvent, {
    session: Session
    trace: PrunerTrace
    transition: PrunerTransition | undefined
  }>()

  const seed = (session: Session): PrunerTrace => {
    const trace: PrunerTrace = { pending: undefined }
    traces.set(session, trace)
    for (const event of session.events) {
      const transition = validateEvent(session, trace, event, fail)
      if (transition !== undefined) applyTransition(trace, transition)
    }
    if (trace.pending !== undefined) {
      fail('session ends with an unmatched compaction/prune marker')
    }
    return trace
  }
  const traceFor = (session: Session): PrunerTrace => traces.get(session) ?? seed(session)

  for (const session of ctx.sessions.list()) seed(session)
  ctx.on('session/created', (session) => { seed(session) }, { global: true })
  ctx.on('session/event', (session, event) => {
    const candidate = staged.get(event)
    /* v8 ignore next 2 -- internal/dispatch stages the exact callback arguments. */
    if (candidate === undefined || candidate.session !== session) {
      return fail('pruner event published without pre-commit validation')
    }
    staged.delete(event)
    if (candidate.transition !== undefined) applyTransition(candidate.trace, candidate.transition)
  }, { global: true })
  ctx.on('internal/dispatch', (_mode, eventName, args) => {
    if (eventName !== 'session/event') return
    const [session, event] = args as [Session, SessionEvent]
    const trace = traceFor(session)
    const transition = validateEvent(session, trace, event, fail)
    staged.set(event, { session, trace, transition })
  }, { global: true })
}, { inject: ['sessions'] })

/**
 * Register this package's invariant companion.
 * @param ctx - Cordis context carrying the invariant service.
 * @returns the installed registration's disposer after setup succeeds.
 */
export const apply = (ctx: Context): Promise<() => void> =>
  Promise.resolve(ctx.invariants.register(PACKAGE_NAME, install))
/* jscpd:ignore-end */
