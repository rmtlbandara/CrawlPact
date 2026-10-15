import type { ParsedRobots, RobotsGroup } from "./types";

/**
 * Where an extension directive (a non-RFC-9309 field such as Cloudflare's
 * `Content-Signal` or RSL's `License`) sits relative to robots.txt's
 * User-agent groups.
 *
 * - `group`: the line falls inside a group's span. A group spans from its
 *   first User-agent line up to the line before the next group starts (or
 *   end of file) — the same grouping `parseRobotsTxt` applies to Allow and
 *   Disallow, so an extension line is scoped exactly as a rule on that line
 *   would be.
 * - `global`: the line appears before the first User-agent line, so it
 *   belongs to no group.
 */
export type DirectiveScope =
  | { kind: "global" }
  | { kind: "group"; groupIndex: number; userAgents: string[]; groupStartLine: number };

export type ExtensionDirective = {
  lineNumber: number;
  /** Field name exactly as written, e.g. `Content-signal`. */
  fieldName: string;
  value: string;
  raw: string;
  scope: DirectiveScope;
};

function groupSpanEnd(groups: RobotsGroup[], index: number): number {
  const next = groups[index + 1];
  return next ? next.startLine - 1 : Number.POSITIVE_INFINITY;
}

export function directiveScope(parsed: ParsedRobots, lineNumber: number): DirectiveScope {
  for (let index = 0; index < parsed.groups.length; index += 1) {
    const group = parsed.groups[index]!;
    if (lineNumber >= group.startLine && lineNumber <= groupSpanEnd(parsed.groups, index)) {
      return {
        kind: "group",
        groupIndex: index,
        userAgents: group.userAgents,
        groupStartLine: group.startLine,
      };
    }
  }
  return { kind: "global" };
}

/**
 * Every directive line whose field name matches `fieldName`
 * (case-insensitive, as RFC 9309 §2.2 treats field names), with its scope.
 * Pure: reads only the already-parsed lines.
 */
export function findExtensionDirectives(
  parsed: ParsedRobots,
  fieldName: string,
): ExtensionDirective[] {
  const wanted = fieldName.toLowerCase();
  const found: ExtensionDirective[] = [];
  for (const line of parsed.lines) {
    if (line.kind !== "directive" || line.fieldName.toLowerCase() !== wanted) continue;
    found.push({
      lineNumber: line.lineNumber,
      fieldName: line.fieldName,
      value: line.value,
      raw: line.raw,
      scope: directiveScope(parsed, line.lineNumber),
    });
  }
  return found;
}

/** True when a group explicitly names the wildcard `*` user agent. */
export function isWildcardGroup(userAgents: string[]): boolean {
  return userAgents.some((agent) => agent.trim() === "*");
}
