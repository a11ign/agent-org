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

/** What reads the text at the cursor: a quoted string, something skipped or a substitution. */
type ReadAt = () => void;

/** How much a character changes the depth of open parentheses. */
const PAREN_DEPTH: Readonly<Record<string, number>> = { "(": 1, ")": -1 };

/** Whether the character at `at` starts a word. PURE. */
const atWordStart = (text: string, at: number): boolean => at === 0 || WORD_START.test(text[at - 1]);

/** The body of an unquoted heredoc as the shell expands it: escaped characters are plain. PURE. */
const expandedBody = (body: string): string => body.replace(/\\[\s\S]/g, ESCAPED);

/**
 * Why a Bash command is refused for zsh-only syntax, or null when it uses none (A11-509): parameter flags (`${(f)…}`), `${=…}`, `${~…}` and `${^…}`, glob qualifiers (`*(.)`), and
 * `=(…)` process substitution. Text the shell does not expand is not judged ({@link CommandReader}), so a commit message, a `grep` pattern or a file written through a quoted heredoc
 * passes, also inside `"$(cat <<'EOF' … EOF)"`. The reason names a form bash and zsh both run instead. PURE.
 */
export function zshSyntaxRefusal(command: string): string | null {
  const { code, expanded } = new CommandReader(command).read();
  const form = EXPANDED_FORMS.find(({ pattern }) => pattern.test(expanded)) ?? UNQUOTED_FORMS.find(({ pattern }) => pattern.test(code));
  return form === undefined ? null : `the command uses ${form.name}: ${form.instead}. ${BOTH_SHELLS}`;
}

/**
 * A reading of a command from a cursor, `at`: `code` is what the shell reads as syntax, `expanded` what it expands parameters in (double-quoted strings and unquoted heredoc bodies).
 * Neither holds single-quoted text, comments, arithmetic, `[[ … ]]` tests or quoted heredoc bodies, none of which is expanded or globbed as written. `pending` holds the heredocs opened
 * on the current line, whose bodies start on the next.
 */
class CommandReader {
  private readonly text: string;
  private at = 0;
  private code = "";
  private expanded = "";
  private pending: Heredoc[] = [];

  /** A reader of the command `text`, with its cursor at the start. */
  constructor(text: string) {
    this.text = text;
  }

  /** Read the whole command: what is syntax, and what is expanded (the syntax too, since a parameter expands there as well). */
  read(): { code: string; expanded: string } {
    this.readCode(null);
    return { code: this.code, expanded: `${this.code}\n${this.expanded}` };
  }

  /** Read code from the cursor to `closer` (the end of a command substitution) or, when `closer` is null, to the end of the command. */
  private readCode(closer: ")" | "`" | null): void {
    let depth = 0;
    while (this.at < this.text.length) {
      const char = this.text[this.at];
      if (char === closer && (closer === "`" || depth === 0)) {
        this.at += 1;
        return;
      }
      depth += this.readCodeAt(char);
    }
  }

  /** Read the code at the cursor, whose first character is `char`. How much it changed the depth of open parentheses. */
  private readCodeAt(char: string): number {
    if (char === "\\") return this.skipEscaped();
    const reader = this.quotedOrSkippedAt() ?? this.substitutionAt();
    if (reader === null) return this.readPlain(char);
    reader();
    return 0;
  }

  /** Read an escaped character in code: it is plain, and changes no depth. */
  private skipEscaped(): number {
    this.code += ESCAPED;
    this.at += 2;
    return 0;
  }

  /** Read `char`, a character that is plain code, and the heredoc bodies that start after it when it ends a line. How much it changed the depth of open parentheses. */
  private readPlain(char: string): number {
    this.code += char;
    this.at += 1;
    if (char === "\n") this.readBodies();
    return PAREN_DEPTH[char] ?? 0;
  }

  /** The reader of the quoted string, comment, test, arithmetic command or heredoc opening that starts at the cursor, or null when none does. PURE. */
  private quotedOrSkippedAt(): ReadAt | null {
    const char = this.text[this.at];
    if (char === "'") return () => this.skipSingleQuoted();
    if (char === '"') return () => this.readDoubleQuotedString();
    return (atWordStart(this.text, this.at) ? this.wordStartSkipAt() : null) ?? this.heredocAt();
  }

  /** The reader of the comment, `[[ … ]]` test or `(( … ))` arithmetic command that starts at the cursor, or null when none does. PURE. */
  private wordStartSkipAt(): ReadAt | null {
    if (this.text[this.at] === "#") return () => this.skipComment();
    if (this.text.startsWith("[[", this.at)) return () => this.skipTest();
    return this.text.startsWith("((", this.at) ? () => this.skipArithmetic(this.at, "0") : null;
  }

  /** The reader of the heredoc opening at the cursor, or null when none does. A here-string (`<<<`) is not one. PURE. */
  private heredocAt(): ReadAt | null {
    const opens = this.text[this.at] === "<" && !this.text.startsWith("<<<", this.at);
    const heredoc = opens ? HEREDOC_OPEN.exec(this.text.slice(this.at)) : null;
    return heredoc === null ? null : () => this.readHeredocOpening(heredoc);
  }

  /** Read a single-quoted string, or a `$'…'` one: nothing in it is expanded. */
  private skipSingleQuoted(): void {
    this.at = this.text[this.at - 1] === "$" ? ansiQuoteEnd(this.text, this.at) : singleQuoteEnd(this.text, this.at);
    this.code += "''";
  }

  /** Read a double-quoted string from its opening quote. */
  private readDoubleQuotedString(): void {
    this.at += 1;
    this.readDoubleQuoted();
    this.code += '""';
  }

  /** Read a comment: up to the end of its line. */
  private skipComment(): void {
    const end = this.text.indexOf("\n", this.at);
    this.at = end < 0 ? this.text.length : end;
  }

  /** Read a `[[ … ]]` test: nothing in it is globbed. */
  private skipTest(): void {
    const end = this.text.indexOf("]]", this.at);
    this.at = end < 0 ? this.text.length : end + 2;
    this.code += "[[ ]]";
  }

  /** Read arithmetic whose outer parenthesis opens at `open`, and write `code` in its place. */
  private skipArithmetic(open: number, code: string): void {
    this.at = closingParen(this.text, open);
    this.code += code;
  }

  /** Read a heredoc's opening, matched by `heredoc`: its body is read when its line ends. */
  private readHeredocOpening(heredoc: RegExpExecArray): void {
    const [opening, dash, single, double, escaped, bare] = heredoc;
    this.pending.push({ delimiter: single ?? double ?? escaped ?? bare, quoted: bare === undefined, tabs: dash === "-" });
    this.code += "<<EOF";
    this.at += opening.length;
  }

  /** Read a double-quoted string from just past its opening quote: its text is expanded, a command substitution in it is code, and an escaped character is plain. */
  private readDoubleQuoted(): void {
    while (this.at < this.text.length && this.text[this.at] !== '"') this.readDoubleQuotedAt();
    this.at += 1;
    this.expanded += " ";
  }

  /** Read one character of a double-quoted string, or the substitution that starts there. */
  private readDoubleQuotedAt(): void {
    if (this.text[this.at] === "\\") return this.skipEscapedInQuotes();
    const substitution = this.substitutionAt();
    if (substitution === null) this.readExpanded();
    else substitution();
  }

  /** Read an escaped character in a double-quoted string: it is plain. */
  private skipEscapedInQuotes(): void {
    this.expanded += ESCAPED;
    this.at += 2;
  }

  /** Read one character of a double-quoted string that the shell expands. */
  private readExpanded(): void {
    this.expanded += this.text[this.at];
    this.at += 1;
  }

  /** The reader of the `$(( … ))`, `$( … )` or backtick that starts at the cursor, or null when none does: arithmetic is dropped, and a command substitution is read as code. PURE. */
  private substitutionAt(): ReadAt | null {
    if (this.text.startsWith("$((", this.at)) return () => this.skipArithmetic(this.at + 1, "0");
    if (this.text.startsWith("$(", this.at)) return () => this.readCommandSubstitution();
    return this.text[this.at] === "`" ? () => this.readBacktickSubstitution() : null;
  }

  /** Read a `$( … )` command substitution as code. */
  private readCommandSubstitution(): void {
    this.code += "$(";
    this.at += 2;
    this.readCode(")");
    this.code += ")";
  }

  /** Read a backtick command substitution as code. */
  private readBacktickSubstitution(): void {
    this.at += 1;
    this.readCode("`");
    this.code += " ";
  }

  /** Read the bodies of the heredocs opened on the line just ended. */
  private readBodies(): void {
    for (const heredoc of this.pending) this.readBody(heredoc);
    this.pending = [];
  }

  /**
   * Read the body of `heredoc`: it runs to the line that is its delimiter, and only an unquoted one is expanded. The cursor moves past the body and the delimiter's own line, and stops
   * on the newline after it.
   */
  private readBody(heredoc: Heredoc): void {
    const lines = this.text.slice(this.at).split("\n");
    const found = lines.findIndex((line) => (heredoc.tabs ? line.replace(/^\t+/, "") : line) === heredoc.delimiter);
    const terminator = found < 0 ? lines.length - 1 : found;
    if (!heredoc.quoted) this.expanded += `\n${expandedBody(lines.slice(0, found < 0 ? lines.length : found).join("\n"))}`;
    this.at += lines.slice(0, terminator + 1).join("\n").length;
  }
}

/** The index just past the parenthesis in `text` that closes the one at `open`, counting nested ones, or the end. PURE. */
function closingParen(text: string, open: number): number {
  let depth = 0;
  for (let at = open; at < text.length; at += 1) {
    if (text[at] === "(") depth += 1;
    else if (text[at] === ")" && (depth -= 1) === 0) return at + 1;
  }
  return text.length;
}

/** The index just past the end of the `$'…'` string in `text` whose quote opens at `open`: a backslash escapes the character after it, a quote too. PURE. */
function ansiQuoteEnd(text: string, open: number): number {
  let at = open + 1;
  while (at < text.length && text[at] !== "'") at += text[at] === "\\" ? 2 : 1;
  return Math.min(at + 1, text.length);
}

/** The index just past the end of the single-quoted string in `text` that opens at `open`: nothing in it is escaped. PURE. */
function singleQuoteEnd(text: string, open: number): number {
  const close = text.indexOf("'", open + 1);
  return close < 0 ? text.length : close + 1;
}
