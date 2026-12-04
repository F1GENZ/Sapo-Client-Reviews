/**
 * Runs `work` with an abort signal that fires after `ms`, and clears the timer as soon as `work`
 * settles. `AbortSignal.timeout` cannot be cleared: its timer stays pending until it fires, and a
 * pending timer keeps a Durable Object invocation open (and billed for duration) for the whole
 * timeout, long after the request answered. Read the response body inside `work` so the deadline
 * still covers it.
 */
export async function withDeadline<T>(ms: number, work: (signal: AbortSignal) => Promise<T>): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new DOMException('The operation was aborted due to timeout', 'TimeoutError')), ms);
  try {
    return await work(controller.signal);
  } finally {
    clearTimeout(timer);
  }
}
