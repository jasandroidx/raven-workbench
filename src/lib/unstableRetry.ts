/**
 * The card API answers `503` with `unstable: true` while the card is being rewritten faster
 * than the server can scan it. That is an "ask again", not a "no card": the next request
 * usually reads a settled index. One retry after `Retry-After` keeps a page load that lands
 * inside a card copy from losing the Card panel for the rest of the session.
 *
 * A second `503` is returned to the caller, which decides what "unknown" means for its panel;
 * every other status is passed straight through.
 */

const MAX_RETRY_MS = 2_000;
const DEFAULT_RETRY_MS = 1_000;

export async function fetchRetryingUnknown(
  fetcher: typeof fetch,
  input: string,
  init?: RequestInit,
): Promise<Response> {
  const response = await fetcher(input, init);
  if (response.status !== 503) return response;
  const header = response.headers.get('retry-after');
  const seconds = header === null ? Number.NaN : Number(header);
  const wait = Number.isFinite(seconds)
    ? Math.min(MAX_RETRY_MS, Math.max(0, seconds * 1000))
    : DEFAULT_RETRY_MS;
  if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
  return fetcher(input, init);
}
