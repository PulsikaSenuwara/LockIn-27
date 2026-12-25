export const DEFAULT_UPLOAD_CONCURRENCY = 2;
export const MAX_UPLOAD_CONCURRENCY = 3;
export const DEFAULT_MAX_RETRIES = 3;
export const DEFAULT_RETRY_DELAYS_MS: readonly number[] = [1000, 2000, 4000] as const;

export interface UploadAttemptResult {
  error: unknown | null;
}

export interface FailedUploadItem<T> {
  item: T;
  storagePath: string;
  error: string;
  attempts: number;
}

export interface UploadQueueProgress {
  completed: number;
  total: number;
  currentPath: string;
}

export interface ThrottledUploadQueueOptions<T extends { storagePath: string }> {
  items: readonly T[];
  concurrency?: number;
  maxRetries?: number;
  retryDelaysMs?: readonly number[];
  initialCompletedCount?: number;
  totalCount?: number;
  uploadFn: (item: T) => Promise<UploadAttemptResult>;
  sleepFn?: (ms: number) => Promise<void>;
  onProgress?: (progress: UploadQueueProgress) => void;
}

export interface ThrottledUploadQueueResult<T> {
  succeeded: T[];
  failed: FailedUploadItem<T>[];
}

function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

function extractStatusCode(err: unknown): number | null {
  if (!err || typeof err !== 'object') return null;
  const record = err as Record<string, unknown>;
  const raw = record.statusCode ?? record.status;
  if (raw === null || raw === undefined || raw === '' || raw === 'null') return null;
  const num = typeof raw === 'number' ? raw : Number(raw);
  return Number.isFinite(num) ? num : null;
}

export function formatUploadErrorMessage(err: unknown): string {
  if (!err) return 'Upload failed.';
  if (typeof err === 'string') return err.trim() || 'Upload failed.';
  if (err instanceof Error) return err.message.trim() || 'Upload failed.';
  if (typeof err === 'object') {
    const rec = err as Record<string, unknown>;
    const msg =
      typeof rec.message === 'string' && rec.message.trim()
        ? rec.message.trim()
        : typeof rec.error === 'string' && rec.error.trim()
          ? rec.error.trim()
          : '';
    const status = extractStatusCode(err);
    if (msg) {
      return status !== null && !msg.includes(String(status)) ? `${msg} (${status})` : msg;
    }
    if (status !== null) return `Upload failed (HTTP ${status}).`;
  }
  return 'Network error while uploading file.';
}

/**
 * Classifies whether a storage upload error is transient and safe to retry:
 * - Network/CORS/fetch failures or null/0 HTTP status codes
 * - HTTP 408 (timeout), 429 (rate limit), or 5xx (server errors)
 * Deterministic auth/RLS/validation errors (400, 401, 403, 404, 413, 422) fail fast.
 */
export function isRetryableUploadError(err: unknown): boolean {
  if (!err) return false;
  const status = extractStatusCode(err);
  const message = formatUploadErrorMessage(err).toLowerCase();

  // Explicit non-retryable client/permission failures
  if (
    status !== null &&
    status >= 400 &&
    status < 500 &&
    status !== 408 &&
    status !== 429
  ) {
    return false;
  }

  if (
    /row-level security|permission denied|not authorized|unauthorized|forbidden|invalid jwt|payload too large|mime type/i.test(
      message,
    )
  ) {
    return false;
  }

  // Transient HTTP status codes or missing/null/0 status (CORS / dropped socket / fetch failure)
  if (status === null || status === 0 || status === 408 || status === 429 || status >= 500) {
    return true;
  }

  return /cors|network|failed to fetch|load failed|status code:\s*null|timeout|timed out|socket|reset|econn|too many requests|rate limit|bad gateway|service unavailable|gateway timeout/i.test(
    message,
  );
}

/**
 * Uploads a single item with up to `maxRetries` retry attempts using exponential backoff.
 */
export async function uploadItemWithRetry<T>(params: {
  item: T;
  uploadFn: (item: T) => Promise<UploadAttemptResult>;
  maxRetries?: number;
  retryDelaysMs?: readonly number[];
  sleepFn?: (ms: number) => Promise<void>;
}): Promise<{ ok: true; attempts: number } | { ok: false; error: string; attempts: number }> {
  const maxRetries = Math.max(0, params.maxRetries ?? DEFAULT_MAX_RETRIES);
  const delays = params.retryDelaysMs ?? DEFAULT_RETRY_DELAYS_MS;
  const sleep = params.sleepFn ?? defaultSleep;

  let lastError: unknown = null;

  for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
    try {
      const res = await params.uploadFn(params.item);
      if (!res?.error) {
        return { ok: true, attempts: attempt + 1 };
      }
      lastError = res.error;
    } catch (thrown) {
      lastError = thrown;
    }

    const canRetry = attempt < maxRetries && isRetryableUploadError(lastError);
    if (!canRetry) {
      return {
        ok: false,
        error: formatUploadErrorMessage(lastError),
        attempts: attempt + 1,
      };
    }

    const delayMs =
      delays[attempt] ?? delays[delays.length - 1] ?? 1000 * Math.pow(2, attempt);
    await sleep(delayMs);
  }

  return {
    ok: false,
    error: formatUploadErrorMessage(lastError),
    attempts: maxRetries + 1,
  };
}

/**
 * Runs a bounded-concurrency upload queue (default concurrency: 2, clamped to 1..3).
 * Never aborts remaining uploads on a single file failure so partial successes are preserved
 * for targeted "Retry failed files" resumption.
 */
export async function runThrottledUploadQueue<T extends { storagePath: string }>(
  options: ThrottledUploadQueueOptions<T>,
): Promise<ThrottledUploadQueueResult<T>> {
  const {
    items,
    uploadFn,
    onProgress,
    sleepFn,
    maxRetries = DEFAULT_MAX_RETRIES,
    retryDelaysMs = DEFAULT_RETRY_DELAYS_MS,
    initialCompletedCount = 0,
  } = options;

  const total = Math.max(options.totalCount ?? items.length, initialCompletedCount + items.length);
  const clampedConcurrency = Math.max(
    1,
    Math.min(MAX_UPLOAD_CONCURRENCY, Math.floor(options.concurrency ?? DEFAULT_UPLOAD_CONCURRENCY)),
  );

  if (items.length === 0) {
    return { succeeded: [], failed: [] };
  }

  const succeeded: T[] = [];
  const failed: FailedUploadItem<T>[] = [];
  let nextIndex = 0;
  let completedCount = initialCompletedCount;

  const worker = async (): Promise<void> => {
    while (true) {
      const currentIdx = nextIndex;
      if (currentIdx >= items.length) return;
      nextIndex += 1;

      const item = items[currentIdx];
      const result = await uploadItemWithRetry({
        item,
        uploadFn,
        maxRetries,
        retryDelaysMs,
        sleepFn,
      });

      if (result.ok) {
        succeeded.push(item);
        completedCount += 1;
        onProgress?.({
          completed: completedCount,
          total,
          currentPath: item.storagePath,
        });
      } else {
        failed.push({
          item,
          storagePath: item.storagePath,
          error: result.error,
          attempts: result.attempts,
        });
      }
    }
  };

  const workerCount = Math.min(clampedConcurrency, items.length);
  const workers: Promise<void>[] = [];
  for (let i = 0; i < workerCount; i += 1) {
    workers.push(worker());
  }

  await Promise.all(workers);

  return { succeeded, failed };
}
