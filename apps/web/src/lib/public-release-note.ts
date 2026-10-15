/**
 * Published registry releases are immutable (FR-REG-007), including the
 * changelog text recorded at publication. Some early notes cite internal
 * repository documents (e.g. "(see docs/registry/SOURCE_VERIFICATION_POLICY.md)"),
 * which mean nothing to a visitor. The public changelog therefore removes
 * repository-path references at display time instead of rewriting release
 * history; the stored note is unchanged and stays available internally.
 */
const REPO_PATH = String.raw`(?:docs|packages|apps|scripts)\/[\w./-]+\.(?:md|ts|tsx|sql|mjs|json)`;
const PARENTHETICAL_REFERENCE = new RegExp(String.raw`\s*\((?:see\s+)?${REPO_PATH}[^)]*\)`, "gi");

export function publicReleaseNote(note: string): string {
  return note
    .replace(PARENTHETICAL_REFERENCE, "")
    .replace(/\s+([.,;])/g, "$1")
    .trim();
}
