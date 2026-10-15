/**
 * A small, strict, non-validating XML reader for bounded policy documents
 * (RSL). Written in-repo rather than adding a dependency (ADR-0003's
 * minimal-dependency stance) and deliberately incapable of the classic XML
 * attack surface:
 *
 * - No DTD processing at all. Any `<!DOCTYPE` is a hard error, so there are
 *   no external entities (XXE), no parameter entities and no entity
 *   expansion ("billion laughs").
 * - Only the five predefined entities and numeric character references are
 *   decoded; any other `&name;` is an error.
 * - Never fetches anything. Pure function of its input string.
 * - Bounded nesting depth and node count, so a hostile document cannot
 *   exhaust CPU or memory beyond the caller's own size cap.
 *
 * Namespaces are resolved (`xmlns` / `xmlns:prefix`), because RSL
 * conformance is defined by namespace, not by element names alone.
 */

export type XmlAttribute = {
  qName: string;
  localName: string;
  prefix: string | null;
  namespace: string | null;
  value: string;
};

export type XmlElement = {
  type: "element";
  qName: string;
  localName: string;
  prefix: string | null;
  namespace: string | null;
  attributes: XmlAttribute[];
  children: XmlNode[];
  line: number;
};

export type XmlText = { type: "text"; value: string };
export type XmlNode = XmlElement | XmlText;

export type XmlParseResult = { ok: true; root: XmlElement } | { ok: false; error: string };

export const MAX_XML_DEPTH = 64;
export const MAX_XML_NODES = 10_000;

const NAME_START = /[A-Za-z_:]/;
const NAME_CHAR = /[A-Za-z0-9_:.-]/;
const XML_NS = "http://www.w3.org/XML/1998/namespace";

class XmlError extends Error {}

function decodeEntities(text: string, line: number): string {
  return text.replace(/&([^;\s&]*);?/g, (match, ref: string) => {
    if (!match.endsWith(";")) throw new XmlError(`Line ${line}: unterminated "&" reference.`);
    switch (ref) {
      case "lt":
        return "<";
      case "gt":
        return ">";
      case "amp":
        return "&";
      case "quot":
        return '"';
      case "apos":
        return "'";
    }
    const numeric = /^#(x[0-9a-fA-F]+|[0-9]+)$/.exec(ref);
    if (numeric) {
      const code = numeric[1]!.startsWith("x")
        ? parseInt(numeric[1]!.slice(1), 16)
        : parseInt(numeric[1]!, 10);
      if (!Number.isFinite(code) || code <= 0 || code > 0x10ffff) {
        throw new XmlError(`Line ${line}: invalid character reference "&${ref};".`);
      }
      return String.fromCodePoint(code);
    }
    throw new XmlError(`Line ${line}: undefined entity "&${ref};" (no DTD is processed).`);
  });
}

function splitQName(qName: string): { prefix: string | null; localName: string } {
  const colon = qName.indexOf(":");
  return colon > 0
    ? { prefix: qName.slice(0, colon), localName: qName.slice(colon + 1) }
    : { prefix: null, localName: qName };
}

export function parseXml(input: string): XmlParseResult {
  try {
    return { ok: true, root: parse(input) };
  } catch (error) {
    if (error instanceof XmlError) return { ok: false, error: error.message };
    throw error;
  }
}

function parse(input: string): XmlElement {
  let pos = 0;
  let line = 1;
  let nodes = 0;
  const text = input.replace(/^\uFEFF/, "");

  const advance = (count: number) => {
    for (let i = 0; i < count; i += 1) if (text[pos + i] === "\n") line += 1;
    pos += count;
  };
  const startsWith = (token: string) => text.startsWith(token, pos);
  const skipUntil = (terminator: string, what: string) => {
    const end = text.indexOf(terminator, pos);
    if (end < 0) throw new XmlError(`Line ${line}: unterminated ${what}.`);
    advance(end + terminator.length - pos);
  };
  const skipWhitespace = () => {
    while (pos < text.length && /\s/.test(text[pos]!)) advance(1);
  };
  const readName = (): string => {
    if (!NAME_START.test(text[pos] ?? "")) throw new XmlError(`Line ${line}: expected a name.`);
    const start = pos;
    while (pos < text.length && NAME_CHAR.test(text[pos]!)) pos += 1;
    return text.slice(start, pos);
  };

  // Prolog: declaration, comments, processing instructions, whitespace.
  const skipMisc = () => {
    for (;;) {
      skipWhitespace();
      if (startsWith("<?")) skipUntil("?>", "processing instruction");
      else if (startsWith("<!--")) skipUntil("-->", "comment");
      else if (startsWith("<!DOCTYPE") || startsWith("<!doctype")) {
        throw new XmlError(
          `Line ${line}: a DOCTYPE declaration is present. DTDs are not processed, so the document is rejected.`,
        );
      } else return;
    }
  };

  type Scope = Map<string, string | null>;

  const readElement = (parentScope: Scope, depth: number): XmlElement => {
    if (depth > MAX_XML_DEPTH)
      throw new XmlError(`Line ${line}: nesting exceeds ${MAX_XML_DEPTH}.`);
    nodes += 1;
    if (nodes > MAX_XML_NODES) throw new XmlError(`Document exceeds ${MAX_XML_NODES} nodes.`);
    const elementLine = line;
    advance(1); // "<"
    const qName = readName();
    const rawAttributes: Array<{ qName: string; value: string }> = [];
    let selfClosing = false;

    for (;;) {
      const hadSpace = /\s/.test(text[pos] ?? "");
      skipWhitespace();
      if (startsWith("/>")) {
        advance(2);
        selfClosing = true;
        break;
      }
      if (startsWith(">")) {
        advance(1);
        break;
      }
      if (pos >= text.length) throw new XmlError(`Line ${line}: unterminated <${qName}> tag.`);
      if (!hadSpace)
        throw new XmlError(`Line ${line}: attributes must be separated by whitespace.`);
      const attrName = readName();
      skipWhitespace();
      if (text[pos] !== "=")
        throw new XmlError(`Line ${line}: attribute "${attrName}" has no value.`);
      advance(1);
      skipWhitespace();
      const quote = text[pos];
      if (quote !== '"' && quote !== "'") {
        throw new XmlError(`Line ${line}: attribute "${attrName}" value must be quoted.`);
      }
      advance(1);
      const end = text.indexOf(quote, pos);
      if (end < 0) throw new XmlError(`Line ${line}: unterminated attribute "${attrName}".`);
      const rawValue = text.slice(pos, end);
      if (rawValue.includes("<"))
        throw new XmlError(`Line ${line}: "<" is not allowed in attribute values.`);
      const value = decodeEntities(rawValue, line);
      advance(end + 1 - pos);
      if (rawAttributes.some((a) => a.qName === attrName)) {
        throw new XmlError(`Line ${line}: duplicate attribute "${attrName}".`);
      }
      rawAttributes.push({ qName: attrName, value });
    }

    const scope: Scope = new Map(parentScope);
    for (const attr of rawAttributes) {
      if (attr.qName === "xmlns") scope.set("", attr.value || null);
      else if (attr.qName.startsWith("xmlns:")) scope.set(attr.qName.slice(6), attr.value);
    }

    const { prefix, localName } = splitQName(qName);
    const namespace = prefix === null ? (scope.get("") ?? null) : scope.get(prefix);
    if (prefix !== null && namespace === undefined) {
      throw new XmlError(`Line ${elementLine}: undeclared namespace prefix "${prefix}".`);
    }

    const attributes: XmlAttribute[] = rawAttributes
      .filter((a) => a.qName !== "xmlns" && !a.qName.startsWith("xmlns:"))
      .map((a) => {
        const split = splitQName(a.qName);
        let attrNs: string | null = null;
        if (split.prefix === "xml") attrNs = XML_NS;
        else if (split.prefix !== null) {
          const resolved = scope.get(split.prefix);
          if (resolved === undefined) {
            throw new XmlError(
              `Line ${elementLine}: undeclared namespace prefix "${split.prefix}".`,
            );
          }
          attrNs = resolved;
        }
        return {
          qName: a.qName,
          localName: split.localName,
          prefix: split.prefix,
          namespace: attrNs,
          value: a.value,
        };
      });

    const element: XmlElement = {
      type: "element",
      qName,
      localName,
      prefix,
      namespace: namespace ?? null,
      attributes,
      children: [],
      line: elementLine,
    };
    if (selfClosing) return element;

    for (;;) {
      if (pos >= text.length) throw new XmlError(`Line ${line}: <${qName}> is never closed.`);
      if (startsWith("</")) {
        advance(2);
        const closing = readName();
        if (closing !== qName) {
          throw new XmlError(
            `Line ${line}: </${closing}> does not match <${qName}> (line ${elementLine}).`,
          );
        }
        skipWhitespace();
        if (text[pos] !== ">") throw new XmlError(`Line ${line}: malformed closing tag.`);
        advance(1);
        return element;
      }
      if (startsWith("<!--")) {
        skipUntil("-->", "comment");
        continue;
      }
      if (startsWith("<![CDATA[")) {
        advance(9);
        const end = text.indexOf("]]>", pos);
        if (end < 0) throw new XmlError(`Line ${line}: unterminated CDATA section.`);
        element.children.push({ type: "text", value: text.slice(pos, end) });
        advance(end + 3 - pos);
        continue;
      }
      if (startsWith("<?")) {
        skipUntil("?>", "processing instruction");
        continue;
      }
      if (startsWith("<!")) {
        throw new XmlError(`Line ${line}: markup declarations are not allowed inside elements.`);
      }
      if (startsWith("<")) {
        element.children.push(readElement(scope, depth + 1));
        continue;
      }
      const next = text.indexOf("<", pos);
      const end = next < 0 ? text.length : next;
      const raw = text.slice(pos, end);
      const lineAtText = line;
      advance(end - pos);
      element.children.push({ type: "text", value: decodeEntities(raw, lineAtText) });
    }
  };

  skipMisc();
  if (!startsWith("<") || startsWith("</")) throw new XmlError("The document has no root element.");
  const root = readElement(new Map([["xml", XML_NS]]), 1);
  skipMisc();
  if (pos < text.length) throw new XmlError(`Line ${line}: content after the root element.`);
  return root;
}

/** Concatenated text content of an element's direct text children, trimmed. */
export function textContent(element: XmlElement): string {
  return element.children
    .filter((child): child is XmlText => child.type === "text")
    .map((child) => child.value)
    .join("")
    .trim();
}

export function childElements(element: XmlElement): XmlElement[] {
  return element.children.filter((child): child is XmlElement => child.type === "element");
}

export function attributeValue(element: XmlElement, localName: string): string | null {
  const attr = element.attributes.find((a) => a.localName === localName && a.namespace === null);
  return attr ? attr.value : null;
}
