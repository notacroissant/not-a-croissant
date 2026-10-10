export const CONFIRM_TOKEN_WAIT_MS = 4_000;
export const CONFIRM_PAYMENT_WAIT_MS = 6_000;
export const CONFIRM_ORDER_WAIT_MS = 8_000;

/** Bound SDK operations that do not accept AbortSignal, and ignore their late
 * results. A caller can also abort a cancellable fetch when this wait ends. */
export function withConfirmationDeadline<T>(operation: Promise<T>, milliseconds: number, signal: AbortSignal): Promise<T> {
  return new Promise((resolve, reject) => {
    let done = false;
    const finish = (callback: () => void) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      signal.removeEventListener("abort", abort);
      callback();
    };
    const abort = () => finish(() => reject(new Error("Confirmation cancelled")));
    const timer = setTimeout(() => finish(() => reject(new Error("Confirmation timed out"))), milliseconds);
    signal.addEventListener("abort", abort, { once: true });
    operation.then(value => finish(() => resolve(value)), error => finish(() => reject(error)));
    if (signal.aborted) abort();
  });
}
