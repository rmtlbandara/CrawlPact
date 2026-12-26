import { base64UrlToBytes, bytesToBase64Url } from "./base64url";

/**
 * Large JSON values that are always read whole are stored compressed, about a quarter of their size
 * (storage plan, docs/operations/SCAN_CAPACITY_BUDGET.md §7). The stored text is a JSON string that
 * holds gzip in base64url, so it is still valid JSON for the column checks. SQL cannot look inside.
 */
export async function pipeBytes(
  bytes: Uint8Array<ArrayBuffer>,
  stream: CompressionStream | DecompressionStream,
): Promise<Uint8Array<ArrayBuffer>> {
  const body = new Response(bytes).body!.pipeThrough(stream as TransformStream);
  return new Uint8Array(await new Response(body).arrayBuffer());
}

export async function packJson(json: string): Promise<string> {
  const bytes = await pipeBytes(new TextEncoder().encode(json), new CompressionStream("gzip"));
  return JSON.stringify(bytesToBase64Url(bytes));
}

export async function unpackJson<T>(stored: string): Promise<T> {
  const value: unknown = JSON.parse(stored);
  if (typeof value !== "string") return value as T;
  const bytes = await pipeBytes(base64UrlToBytes(value), new DecompressionStream("gzip"));
  return JSON.parse(new TextDecoder().decode(bytes)) as T;
}
