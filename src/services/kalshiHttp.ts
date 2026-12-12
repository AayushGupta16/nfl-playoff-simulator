import axios, { type AxiosRequestConfig, type AxiosResponse } from 'axios';

const sleep = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms));

const jitter = (ms: number) => {
  // +/- 20% jitter to avoid thundering herd retries
  const delta = ms * 0.2;
  return Math.max(0, Math.floor(ms + (Math.random() * 2 - 1) * delta));
};

const parseRetryAfterMs = (value: unknown): number | undefined => {
  if (typeof value !== 'string') return undefined;

  // Spec allows either seconds or an HTTP-date.
  const asSeconds = Number(value);
  if (Number.isFinite(asSeconds)) return Math.max(0, Math.floor(asSeconds * 1000));

  const asDate = Date.parse(value);
  if (!Number.isFinite(asDate)) return undefined;

  return Math.max(0, asDate - Date.now());
};

class SimpleRateLimiter {
  private readonly queue: Array<() => void> = [];
  private active = 0;
  private nextStart = 0;
  private readonly maxConcurrent: number;
  private readonly minTimeMs: number;

  constructor(maxConcurrent: number, minTimeMs: number) {
    this.maxConcurrent = maxConcurrent;
    this.minTimeMs = minTimeMs;
  }

  schedule<T>(fn: () => Promise<T>): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      const run = async () => {
        this.active++;
        const now = Date.now();
        const start = Math.max(now, this.nextStart);
        this.nextStart = start + this.minTimeMs;
        if (start > now) await sleep(start - now);

        try {
          const result = await fn();
          resolve(result);
        } catch (e) {
          reject(e);
        } finally {
          this.active--;
          this.pump();
        }
      };

      this.queue.push(() => void run());
      this.pump();
    });
  }

  private pump() {
    while (this.active < this.maxConcurrent && this.queue.length > 0) {
      const job = this.queue.shift();
      job?.();
    }
  }
}

// At most two requests in flight, with starts spaced by 200 ms.
const kalshiLimiter = new SimpleRateLimiter(2, 200);

export async function kalshiGet<T = unknown>(
  url: string,
  config?: AxiosRequestConfig,
  options?: { retries?: number }
): Promise<AxiosResponse<T>> {
  const retries = options?.retries ?? 2;

  return await kalshiLimiter.schedule(async () => {
    let attempt = 0;
    while (true) {
      try {
        return await axios.get<T>(url, { timeout: 5000, ...config });
      } catch (err) {
        if (!axios.isAxiosError(err)) throw err;
        const status = err?.response?.status;
        const retryAfterHeader =
          err?.response?.headers?.['retry-after'] ?? err?.response?.headers?.['Retry-After'];

        const isRetryable =
          status === 429 || status === 502 || status === 503 || status === 504 || err?.code === 'ECONNABORTED';

        if (!isRetryable || attempt >= retries) throw err;

        const retryAfterMs = parseRetryAfterMs(retryAfterHeader);
        const backoffMs = jitter(Math.min(10_000, 500 * Math.pow(2, attempt)));
        const waitMs = retryAfterMs !== undefined ? Math.max(retryAfterMs, 250) : backoffMs;

        if (waitMs > 10000) throw err;
        attempt++;
        await sleep(waitMs);
      }
    }
  });
}


