/** Shared deadline and quarantine primitive for quality-workload cleanup. */

/** Error reported when cleanup has not settled by its caller-owned deadline. */
export class TeardownTimeoutError extends Error {
  /** Construct a timeout diagnostic with the operation label and budget. */
  constructor(label: string, timeoutMs: number) {
    super(`${label} exceeded ${String(timeoutMs)} ms teardown deadline`)
    this.name = 'TeardownTimeoutError'
  }
}

/**
 * Await cleanup only through its explicit deadline.
 *
 * The action remains owned by its original promise after a timeout. Callers
 * must quarantine any resources that could be touched by that pending action;
 * this function never reports unfinished cleanup as settled.
 * @param label - resource owner or cleanup phase being observed.
 * @param action - cleanup operation to start and observe.
 * @param timeoutMs - maximum wait before returning a timeout failure.
 * @returns when the action settles before the deadline.
 */
export async function boundedTeardown(
  label: string,
  action: () => Promise<void> | undefined,
  timeoutMs: number,
): Promise<void> {
  const operation = Promise.resolve().then(action)
  // A timed-out disposer may reject after the caller has quarantined its
  // resources; observe that rejection without pretending it completed.
  void operation.catch(() => undefined)
  let timer: ReturnType<typeof setTimeout> | undefined
  const deadline = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => { reject(new TeardownTimeoutError(label, timeoutMs)) }, timeoutMs)
  })
  try {
    await Promise.race([operation, deadline])
  } finally {
    if (timer !== undefined) clearTimeout(timer)
  }
}

/** Narrow an unknown failure to a cleanup deadline failure. */
export function isTeardownTimeout(error: unknown): error is TeardownTimeoutError {
  return error instanceof TeardownTimeoutError
}
