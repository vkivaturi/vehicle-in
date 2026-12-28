export const SARVAM_API_TIMEOUT_MS = 5000; // 5s hard timeout per Sarvam API request
export const SARVAM_UI_LOCK_TIMEOUT_MS = 10000; // 10s hard ceiling for button processing lock

/**
 * Wraps any promise with a hard timeout so slow mobile networks never hang the UI indefinitely.
 */
export async function withTimeout<T>(
  promise: Promise<T>,
  timeoutMs: number,
  label: string
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | null = null;

  const timeoutPromise = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      reject(new Error(`${label} timed out after ${Math.round(timeoutMs / 1000)}s`));
    }, timeoutMs);
  });

  try {
    return await Promise.race([promise, timeoutPromise]);
  } finally {
    if (timer) {
      clearTimeout(timer);
    }
  }
}
