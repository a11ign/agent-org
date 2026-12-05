// module: the zsh-only shell syntax a worker's Bash command may not use (A11-509) -- Claude Code checks each command with a bash parser, cannot read these forms, and stops on a parse-safety prompt nobody answers on an unattended run

/**
 * WHY (A11-509). On 2026-12-05 the A11-502 worker sent `FILES=(${(f)"$(cat $SP/otherfails.txt)"})`. The Bash tool runs zsh on the agents host, so the worker reached for zsh's own
 * syntax, but Claude Code reads every command as bash: it could not parse `${(f)…}`, raised "can't be sure it read this command the way the shell will", and the run waited for a
 * person. `--dangerously-skip-permissions` does not skip that prompt. The Bash hook refuses the forms here first, naming a form bash and zsh both run. `mapfile` is not refused (it
 * raises no prompt), but it is never the advice: zsh has no `mapfile`.
 */
export const BOTH_SHELLS = "Claude Code checks each command as bash and cannot parse zsh-only syntax, so it stops on a safety prompt nobody answers on an unattended run. Write plain syntax that bash and zsh both read. `mapfile` is bash-only: the Bash tool runs zsh on this host.";

const READ_LINES = "read lines with `while IFS= read -r f; do …; done < file`, or pass them with `xargs -d '\\n' cmd < file`";

/** A zsh-only form: what it is called, how it is found in the text it is looked for in, and what to write instead. */
type Form = { name: string; pattern: RegExp; instead: string };

/** Forms the shell expands inside double quotes and unquoted heredoc bodies too: looked for there and in the unquoted command. */
const EXPANDED_FORMS: readonly Form[] = [
  { name: "zsh parameter flags such as `${(f)…}` or `${(s:,:)…}`", pattern: /\$\{\(/, instead: `${READ_LINES}; split a string with \`tr ',' '\\n' | while IFS= read -r x; do …; done\`` },
  { name: "zsh's `${=…}`, `${~…}` or `${^…}`", pattern: /\$\{[=~^]/, instead: `${READ_LINES}, or hand the words to \`xargs\`` },
];

/** Forms that are syntax only outside quotes: looked for in the unquoted command alone, so a `grep` pattern or a message in double quotes passes. */
const UNQUOTED_FORMS: readonly Form[] = [
  {
    name: "a zsh glob qualifier such as `*(.)`",
    // A glob word (`*`, `?` or a `]`) that ends in a parenthesised qualifier list: `*(.)`, `*(N)`, `**/*.ts(.om[1])`. Not a command substitution's `$(`, and not bash's extglob groups
    // `@(…)`, `!(…)` and `+(…)`; an alternative's `|` ends the match too.
    pattern: /[*?\]][^\s;&|()<>]*(?<![$@!+])\([^()\s;&|]*\)(?=$|[\s;&|)])/m,
    instead: "list files with `find <dir> -maxdepth 1 -type f -name '<glob>'`, or take the newest with `ls -t <glob> | head -1`",
  },
  { name: "zsh's `=(…)` process substitution", pattern: /(?:^|[\s;&|(])=\(/m, instead: "write the output to a file in your scratchpad and name that file, or use `<(cmd)`" },
];

/** What an escaped character becomes in the scanned text: a plain character, never syntax. */
const ESCAPED = "_";

/** A heredoc's opening: `<<EOF`, `<<-'EOF'`, `<< "END-NOTE"`, `<<\EOF`. Group 1 is `-`; groups 2 to 4 a quoted delimiter, group 5 a bare one. A here-string (`<<<`) is not one. */
const HEREDOC_OPEN = /^<<(-?)[ \t]*(?:'([^'\n]+)'|"([^"\n]+)"|\\([^\s;&|<>()]+)|([^\s;&|<>()'"\\]+))/;

/** Where a comment, a `[[ … ]]` test or a `(( … ))` arithmetic command may start: at the start, or after a blank or an operator. */
const WORD_START = /[\s;&|()]/;

type Heredoc = { delimiter: string; quoted: boolean; tabs: boolean };

/**
 * A reading of a command: `code` is what the shell reads as syntax, `expanded` what it expands parameters in (double-quoted strings and unquoted heredoc bodies). Neither holds
 * single-quoted text, comments, arithmetic, `[[ … ]]` tests or quoted heredoc bodies, none of which is expanded or globbed as written.
 */
type Reading = { text: string; at: number; code: string; expanded: string; pending: Heredoc[] };

/** Whether the character at `at` starts a word. PURE. */
const atWordStart = (text: string, at: number): boolean => at === 0 || WORD_START.test(text[at - 1]);

/** The body of an unquoted heredoc as the shell expands it: escaped characters are plain. PURE. */
const expandedBody = (body: string): string => body.replace(/\\[\s\S]/g, ESCAPED);

/** Read a double-quoted string from just past its opening quote: its text is expanded, a command substitution in it is code, and an escaped character is plain. */
function readDoubleQuoted(reading: Reading): void {
  const { text } = reading;
  while (reading.at < text.length && text[reading.at] !== '"') {
    if (text[reading.at] === "\\") {
      reading.expanded += ESCAPED;
      reading.at += 2;
    } else if (!readSubstitution(reading)) {
      reading.expanded += text[reading.at];
      reading.at += 1;
    }
  }
  reading.at += 1;
  reading.expanded += " ";
}

/** Read a `$(( … ))`, `$( … )` or backtick at the cursor, if one starts there: arithmetic is dropped, and a command substitution is read as code. Whether one did. */
function readSubstitution(reading: Reading): boolean {
  const { text, at } = reading;
  if (text.startsWith("$((", at)) {
    reading.code += "0";
    reading.at = closingParen(text, at + 1);
  } else if (text.startsWith("$(", at)) {
    reading.code += "$(";
    reading.at += 2;
    readCode(reading, ")");
    reading.code += ")";
  } else if (text[at] === "`") {
    reading.at += 1;
    readCode(reading, "`");
    reading.code += " ";
  } else {
    return false;
  }
  return true;
}

/** The index just past the parenthesis that closes the one at `open`, counting nested ones, or the end. PURE. */
function closingParen(text: string, open: number): number {
  let depth = 0;
  for (let at = open; at < text.length; at += 1) {
    if (text[at] === "(") depth += 1;
    else if (text[at] === ")" && (depth -= 1) === 0) return at + 1;
  }
  return text.length;
}

/** Read a quoted string, comment, test, arithmetic command or heredoc opening at the cursor, if one starts there. Whether one did. */
function readQuotedOrSkipped(reading: Reading): boolean {
  const { text, at } = reading;
  const char = text[at];
  const heredoc = char === "<" && !text.startsWith("<<<", at) ? HEREDOC_OPEN.exec(text.slice(at)) : null;
  if (char === "'") {
    reading.at = text[at - 1] === "$" ? ansiQuoteEnd(text, at) : singleQuoteEnd(text, at);
    reading.code += "''";
  } else if (char === '"') {
    reading.at += 1;
    readDoubleQuoted(reading);
    reading.code += '""';
  } else if (char === "#" && atWordStart(text, at)) {
    const end = text.indexOf("\n", at);
    reading.at = end < 0 ? text.length : end;
  } else if (text.startsWith("[[", at) && atWordStart(text, at)) {
    const end = text.indexOf("]]", at);
    reading.at = end < 0 ? text.length : end + 2;
    reading.code += "[[ ]]";
  } else if (text.startsWith("((", at) && atWordStart(text, at)) {
    reading.at = closingParen(text, at);
    reading.code += "0";
  } else if (heredoc !== null) {
    const [opening, dash, single, double, escaped, bare] = heredoc;
    reading.pending.push({ delimiter: single ?? double ?? escaped ?? bare, quoted: bare === undefined, tabs: dash === "-" });
    reading.code += "<<EOF";
    reading.at += opening.length;
  } else {
    return false;
  }
  return true;
}

/** The index just past the end of the `$'…'` string whose quote opens at `open`: a backslash escapes the character after it, a quote too. PURE. */
function ansiQuoteEnd(text: string, open: number): number {
  let at = open + 1;
  while (at < text.length && text[at] !== "'") at += text[at] === "\\" ? 2 : 1;
  return Math.min(at + 1, text.length);
}

/** The index just past the end of the single-quoted string that opens at `open`: nothing in it is escaped. PURE. */
function singleQuoteEnd(text: string, open: number): number {
  const close = text.indexOf("'", open + 1);
  return close < 0 ? text.length : close + 1;
}

/**
 * Why a Bash command is refused for zsh-only syntax, or null when it uses none (A11-509): parameter flags (`${(f)…}`), `${=…}`, `${~…}` and `${^…}`, glob qualifiers (`*(.)`), and
 * `=(…)` process substitution. Text the shell does not expand is not judged ({@link scan}), so a commit message, a `grep` pattern or a file written through a quoted heredoc passes,
 * also inside `"$(cat <<'EOF' … EOF)"`. The reason names a form bash and zsh both run instead. PURE.
 */
export function zshSyntaxRefusal(command: string): string | null {
  const { code, expanded } = scan(command);
  const form = EXPANDED_FORMS.find(({ pattern }) => pattern.test(expanded)) ?? UNQUOTED_FORMS.find(({ pattern }) => pattern.test(code));
  return form === undefined ? null : `the command uses ${form.name}: ${form.instead}. ${BOTH_SHELLS}`;
}

/** The command as the shell reads it: what is syntax, and what is expanded. PURE. */
function scan(command: string): { code: string; expanded: string } {
  const reading: Reading = { text: command, at: 0, code: "", expanded: "", pending: [] };
  readCode(reading, null);
  return { code: reading.code, expanded: `${reading.code}\n${reading.expanded}` };
}

/** Read code from the cursor to `closer` (the end of a command substitution) or to the end of the command. */
function readCode(reading: Reading, closer: ")" | "`" | null): void {
  const { text } = reading;
  let depth = 0;
  while (reading.at < text.length) {
    const char = text[reading.at];
    if (char === closer && (closer === "`" || depth === 0)) {
      reading.at += 1;
      return;
    }
    if (char === "\\") {
      reading.code += ESCAPED;
      reading.at += 2;
    } else if (!readQuotedOrSkipped(reading) && !readSubstitution(reading)) {
      if (char === "(") depth += 1;
      else if (char === ")") depth -= 1;
      reading.code += char;
      reading.at += 1;
      if (char === "\n") readBodies(reading);
    }
  }
}

/** Read the bodies of the heredocs opened on the line just ended: each runs to the line that is its delimiter, and only an unquoted one is expanded. */
function readBodies(reading: Reading): void {
  for (const { delimiter, quoted, tabs } of reading.pending) {
    const lines = reading.text.slice(reading.at).split("\n");
    const found = lines.findIndex((line) => (tabs ? line.replace(/^\t+/, "") : line) === delimiter);
    const terminator = found < 0 ? lines.length - 1 : found;
    if (!quoted) reading.expanded += `\n${expandedBody(lines.slice(0, found < 0 ? lines.length : found).join("\n"))}`;
    // The cursor moves past the body and the delimiter's own line, and stops on the newline after it.
    reading.at += lines.slice(0, terminator + 1).join("\n").length;
  }
  reading.pending = [];
}
