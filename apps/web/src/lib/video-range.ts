/**
 * Workers static assets answer every request with the whole file. Safari does not play a video
 * without byte ranges (RFC 9110 §14), and other browsers cannot jump ahead. This adds a single range
 * to our own small MP4 files. Several ranges, or a range we cannot read, get the whole file.
 */
export async function withVideoRange(request: Request, response: Response): Promise<Response> {
  if (response.status !== 200 || response.headers.get("Content-Type") !== "video/mp4")
    return response;
  const headers = new Headers(response.headers);
  headers.set("Accept-Ranges", "bytes");
  const match = /^bytes=(\d*)-(\d*)$/i.exec(request.headers.get("Range") ?? "");
  const ifRange = request.headers.get("If-Range");
  if (
    request.method !== "GET" ||
    !match ||
    (!match[1] && !match[2]) ||
    // RFC 9110 §13.1.5: a weak ETag never matches here.
    (ifRange && (ifRange.startsWith("W/") || ifRange !== headers.get("ETag")))
  )
    return new Response(response.body, { status: 200, headers });

  const file = await response.arrayBuffer();
  const size = file.byteLength;
  // "-500" is the last 500 bytes.
  const start = match[1] ? Number(match[1]) : Math.max(0, size - Number(match[2]));
  const end = match[1] && match[2] ? Math.min(Number(match[2]), size - 1) : size - 1;
  headers.delete("Content-Length");
  if (match[1] && match[2] && Number(match[2]) < start)
    return new Response(file, { status: 200, headers });
  if (start >= size) {
    headers.set("Content-Range", `bytes */${size}`);
    return new Response(null, { status: 416, headers });
  }
  headers.set("Content-Range", `bytes ${start}-${end}/${size}`);
  return new Response(file.slice(start, end + 1), { status: 206, headers });
}
