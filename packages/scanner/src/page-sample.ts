import { safeFetch } from "./safe-fetch";
import type { SafeFetchOptions, SafeFetchResult } from "./safe-fetch";

export type PageSampleOptions = SafeFetchOptions & {
  /** Budget for the whole sample, not per page. */
  totalTimeoutMs?: number;
  concurrency?: number;
};

export type SampledPage = { url: string; result: SafeFetchResult | null };

const HARD_PAGE_CAP = 40;

/**
 * Fetches a caller-chosen, bounded list of pages through the safe-fetch chokepoint. Every page and
 * redirect is validated there. A page the time budget did not reach has a null result, which
 * callers must treat as not checked, never as a failure.
 */
export async function fetchPageSample(
  urls: readonly string[],
  options: PageSampleOptions = {},
): Promise<SampledPage[]> {
  const list = urls.slice(0, HARD_PAGE_CAP);
  const deadline = Date.now() + (options.totalTimeoutMs ?? 25_000);
  const pages: SampledPage[] = list.map((url) => ({ url, result: null }));
  let next = 0;
  const worker = async () => {
    while (next < pages.length) {
      const page = pages[next++]!;
      const remaining = deadline - Date.now();
      if (remaining <= 0) return;
      page.result = await safeFetch(page.url, {
        ...options,
        maxBodyBytes: options.maxBodyBytes ?? 524_288,
        timeoutMs: Math.min(options.timeoutMs ?? 8_000, remaining),
      });
    }
  };
  await Promise.all(
    Array.from({ length: Math.min(options.concurrency ?? 4, list.length) }, worker),
  );
  return pages;
}
