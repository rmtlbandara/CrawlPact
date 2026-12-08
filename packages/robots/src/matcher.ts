/**
 * Bounded robots.txt path-pattern matching (RFC 9309 §2.2.2–2.2.3).
 *
 * Replaces the original `new RegExp("^" + pattern.replace("*", ".*"))`
 * matcher, which backtracked catastrophically: a 12-wildcard pattern
 * against a 40-character path took ~56 s of CPU in a unit test
 * (2026-12-08). Any fetched robots.txt is attacker-controlled input, so the
 * matcher must be linear-ish in practice and never build a regex.
 *
 * Algorithm: split the pattern on `*` into literal segments. The first
 * segment must be a prefix of the path; each later segment is found
 * leftmost-first after the previous one (greedy leftmost placement is
 * optimal for `*`-only globs); an end-anchored (`$`) pattern additionally
 * pins its last segment to the end of the path. Worst case is
 * O(path × pattern) via `indexOf`, with no exponential backtracking.
 *
 * Semantics are identical to the old regex for every input (proved by the
 * randomized equivalence test in matcher.test.ts): `*` matches any
 * sequence including the empty one, matching is case-sensitive, an
 * unanchored pattern is a prefix match, and an anchored one must consume
 * the whole path.
 */
export function patternMatches(pattern: string, anchored: boolean, path: string): boolean {
  const segments = pattern.split("*");
  const first = segments[0]!;
  if (!path.startsWith(first)) return false;

  if (segments.length === 1) {
    return anchored ? path.length === first.length : true;
  }

  const last = segments[segments.length - 1]!;
  let cursor = first.length;
  let end = path.length;

  if (anchored) {
    if (end - cursor < last.length) return false;
    if (!path.endsWith(last)) return false;
    end -= last.length;
  }

  // Middle segments (and, when unanchored, the last segment too).
  const middleEnd = anchored ? segments.length - 1 : segments.length;
  for (let index = 1; index < middleEnd; index += 1) {
    const segment = segments[index]!;
    if (segment.length === 0) continue;
    const found = path.indexOf(segment, cursor);
    if (found < 0 || found + segment.length > end) return false;
    cursor = found + segment.length;
  }
  return cursor <= end;
}

const UNRESERVED = /[A-Za-z0-9\-._~]/;

/**
 * RFC 9309 §2.2.2 normalisation, applied identically to a rule's path
 * pattern and to the evaluated path before comparison:
 *
 * - octets outside ASCII are percent-encoded as UTF-8 (`/ü` → `/%C3%BC`);
 * - a percent-encoded *unreserved* octet is decoded (`/%7Euser` → `/~user`);
 * - any other percent-encoding keeps its encoding with upper-case hex
 *   (`%2f` → `%2F`), so a reserved `/` encoded in the URI never becomes a
 *   path separator.
 *
 * `*` and `$` in patterns are left untouched (they are pattern syntax).
 * The function is total: a malformed `%` sequence is kept literally.
 */
export function normalizePathForMatching(value: string): string {
  let out = "";
  for (let index = 0; index < value.length; index += 1) {
    const char = value[index]!;
    if (char === "%") {
      const hex = value.slice(index + 1, index + 3);
      if (/^[0-9A-Fa-f]{2}$/.test(hex)) {
        const decoded = String.fromCharCode(Number.parseInt(hex, 16));
        out += UNRESERVED.test(decoded) ? decoded : `%${hex.toUpperCase()}`;
        index += 2;
        continue;
      }
      out += "%";
      continue;
    }
    const code = char.charCodeAt(0);
    if (code > 0x7e || code < 0x21) {
      // Non-ASCII (or control/space): percent-encode as UTF-8 bytes. A
      // surrogate pair is taken as one code point.
      const codePoint = value.codePointAt(index)!;
      const encoded = encodeURIComponent(String.fromCodePoint(codePoint));
      out += encoded;
      if (codePoint > 0xffff) index += 1;
      continue;
    }
    out += char;
  }
  return out;
}

/** UTF-8 byte length without allocating when the text is pure ASCII. */
export function utf8ByteLength(text: string): number {
  let bytes = 0;
  for (let index = 0; index < text.length; index += 1) {
    const code = text.charCodeAt(index);
    if (code < 0x80) bytes += 1;
    else if (code < 0x800) bytes += 2;
    else if (code >= 0xd800 && code <= 0xdbff) {
      bytes += 4;
      index += 1;
    } else bytes += 3;
  }
  return bytes;
}

/**
 * The longest prefix of `text` whose UTF-8 encoding fits in `maxBytes`,
 * never splitting a code point.
 */
export function truncateToUtf8Bytes(text: string, maxBytes: number): string {
  let bytes = 0;
  for (let index = 0; index < text.length; index += 1) {
    const code = text.charCodeAt(index);
    let width: number;
    let units = 1;
    if (code < 0x80) width = 1;
    else if (code < 0x800) width = 2;
    else if (code >= 0xd800 && code <= 0xdbff) {
      width = 4;
      units = 2;
    } else width = 3;
    if (bytes + width > maxBytes) return text.slice(0, index);
    bytes += width;
    index += units - 1;
  }
  return text;
}
