// @ts-check
// A markdown -> HTML converter for EXACTLY the subset `board-document.ts` emits, and no more.
//
// Not a general markdown library, and deliberately not one. The alternative was a dependency (`marked`,
// `markdown-it`) in a repo whose isolation gate exists to catch phantom dependencies, or a system binary
// (`pandoc`) that is not installed on this machine and would make the board's daily document depend on an
// operator's `brew install`. The subset below is what one generator emits, it is written by that
// generator, and it is pinned by tests.
//
// If you add syntax to the document, add it here and to `board-markdown.test.ts`. Anything unhandled
// passes through as literal text rather than being silently dropped -- a missing sentence in a board
// document is the failure mode to avoid, and a stray asterisk is visible where an absence is not.
//
// THAT SENTENCE WAS A CLAIM AND NOT A PROPERTY UNTIL 2026-09-06, AND IT COST TWO PARAGRAPHS OF EDITION 1.
// The paragraph fallback decided "this line starts a new block" from the character class `^[#>|`-]`, so
// any paragraph beginning with inline code -- `` `fleet:hours`, built and measured... `` -- was refused by
// the paragraph branch, claimed by no other branch, and DISCARDED by a bare `i++`. Two board achievements
// rendered as headings with no body, on the one page that promises every claim carries its evidence. A
// backtick only starts a block when it is a fence and a dash only when it is a rule or a bullet, so the
// class was answering a question it could not answer. It is now `startsBlock()`, the SAME predicates the
// branches themselves use, and the fallback is unconditional: a line no branch claimed IS a paragraph.
// Found by the CEO reading the rendered PDF, not by the converter, which is the point of the test below.
/** @param {string} s */
const escape = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

// The code placeholder is deliberately not a bare number in spaces: ` 0 ` occurs in ordinary prose, and a
// converter that reaches into its own output for a token the text can also contain corrupts the text.
/** @param {number} i */
const SLOT = (i: number) => `§CODE${i}§`;

/** @param {string} row */
const cells = (row: string) => row.replace(/^\||\|$/g, "").split("|").map((c) => c.trim());

/** Does this line BEGIN a block? Asked with the same predicates the branches use, never by first
 * character -- see the note at the top of this file for what guessing cost.
 * @param {string} line @param {string} [next] */
const startsBlock = (line: string, next: string = "") => /^```/.test(line) || /^\s*$/.test(line)
  || /^---+\s*$/.test(line) || /^#{1,4}\s+/.test(line) || /^>\s?/.test(line)
  || /^\s*[-*]\s+/.test(line) || /^\s*\d+\.\s+/.test(line)
  || (/^\|/.test(line) && /^\|[\s:|-]+\|?\s*$/.test(next));

export type BlockHandler = (lines: string[], cursor: number) => [string, number] | null;

// ONE HANDLER PER BLOCK KIND. Each takes the lines and the cursor, and returns `[html, nextIndex]` when
// it claims the line or `null` when it does not -- so `toHtml` is a loop over handlers rather than a
// fifteen-branch conditional. Extracted when `complexity` refused the single function at 25 against a
// budget of 15; the handlers are the shape the file already had, named.
const fence: BlockHandler = (lines, start) => {
  if (!/^```/.test(lines[start])) return null;
  const end = endOfRun(lines, start + 1, (line) => !/^```/.test(line));
  return [`<pre><code>${escape(lines.slice(start + 1, end).join("\n"))}</code></pre>`, end + 1];
};

/** The index of the first of `lines` from `start` on for which `isPart` is false, or `lines.length` when the run reaches the end. */
function endOfRun(lines: string[], start: number, isPart: (line: string) => boolean): number {
  const after = lines.findIndex((line, index) => index >= start && !isPart(line));
  return after === -1 ? Math.max(start, lines.length) : after;
}

const blank: BlockHandler = (lines, i) => (/^\s*$/.test(lines[i]) ? ["", i + 1] : null);
const rule: BlockHandler = (lines, i) => (/^---+\s*$/.test(lines[i]) ? ["<hr/>", i + 1] : null);

const heading: BlockHandler = (lines, cursor) => {
  const match = /^(#{1,4})\s+(.*)$/.exec(lines[cursor]);
  return match ? [`<h${match[1].length}>${inline(match[2])}</h${match[1].length}>`, cursor + 1] : null;
};

/**
 * Inline: `code`, **bold**, *italic*, [text](url). Code first, so markup inside it stays literal.
 * @param {string} text
 */
export function inline(text: string) {
  const codes: string[] = [];
  let html = escape(text).replace(/`([^`]+)`/g, (_, c) => SLOT(codes.push(c) - 1));
  html = html.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
  html = html.replace(/(^|[^*])\*([^*\n]+)\*/g, "$1<em>$2</em>");
  html = html.replace(/\[([^\]]+)\]\(([^)]+)\)/g, '<a href="$2">$1</a>');
  return html.replace(/§CODE(\d+)§/g, (_, i) => `<code>${codes[Number(i)]}</code>`);
}

const table: BlockHandler = (lines, cursor) => {
  if (!/^\|/.test(lines[cursor]) || !/^\|[\s:|-]+\|?\s*$/.test(lines[cursor + 1] ?? "")) return null;
  const head = cells(lines[cursor]);
  const rows: string[][] = [];
  let end = cursor + 2;
  for (; end < lines.length && /^\|/.test(lines[end]); end++) rows.push(cells(lines[end]));
  return [`<table><thead><tr>${head.map((h) => `<th>${inline(h)}</th>`).join("")}</tr></thead>`
    + `<tbody>${rows.map((r) => `<tr>${r.map((c) => `<td>${inline(c)}</td>`).join("")}</tr>`).join("")}`
    + "</tbody></table>", end];
};

const quote: BlockHandler = (lines, start) => {
  if (!/^>\s?/.test(lines[start])) return null;
  const end = endOfRun(lines, start, (line) => /^>\s?/.test(line));
  const body = lines.slice(start, end).map((line) => line.replace(/^>\s?/, ""));
  return [`<blockquote>${toHtml(body.join("\n"))}</blockquote>`, end];
};

/** @param {string} tag @param {RegExp} pattern @returns {BlockHandler} */
const listOf = (tag: string, pattern: RegExp): BlockHandler => (lines, start) => {
  if (!pattern.test(lines[start])) return null;
  const end = endOfRun(lines, start, (line) => pattern.test(line));
  const items = lines.slice(start, end).map((line) => line.replace(pattern, ""));
  return [`<${tag}>${items.map((t) => `<li>${inline(t)}</li>`).join("")}</${tag}>`, end];
};

const HANDLERS: BlockHandler[] = [fence, blank, rule, heading, table, quote,
  listOf("ul", /^\s*[-*]\s+/), listOf("ol", /^\s*\d+\.\s+/)];

/** @param {string} md */
export function toHtml(md: string) {
  const lines = md.split("\n");
  const out: string[] = [];
  for (let cursor = 0; cursor < lines.length;) {
    const claimed = HANDLERS.reduce((hit: [string, number] | null, handler) => hit ?? handler(lines, cursor), null);
    if (claimed) {
      const [html, next] = claimed;
      if (html) out.push(html);
      cursor = next;
      continue;
    }
    // UNCONDITIONAL FALLBACK. Every handler has declined, so this is a paragraph -- the first line is
    // taken without asking and only the CONTINUATION is guarded. A fallback that can decline is a
    // fallback that can delete; see the note at the top of this file for what that cost.
    const para = [lines[cursor++]];
    for (; cursor < lines.length && !startsBlock(lines[cursor], lines[cursor + 1] ?? ""); cursor++) para.push(lines[cursor]);
    out.push(`<p>${inline(para.join(" "))}</p>`);
  }
  return out.join("\n");
}
