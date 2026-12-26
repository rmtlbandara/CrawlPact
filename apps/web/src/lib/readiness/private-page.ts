/** Headers for a page behind a private link. Every one of them is safe to set on a 404 too. */
export function privatePage(headers: Headers): void {
  headers.set("Cache-Control", "private, no-store");
  headers.set("Referrer-Policy", "no-referrer");
  headers.set("X-Robots-Tag", "noindex, nofollow, noarchive");
}
