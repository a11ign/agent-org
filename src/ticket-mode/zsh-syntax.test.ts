// no-token: gh -- the hook decides on text; nothing is run
// A11-509: a worker's Bash command in zsh-only syntax is refused by the Bash hook, naming a form bash and zsh both run, because Claude Code cannot parse it and stops on a safety prompt.
import { test } from "node:test";
import assert from "node:assert/strict";
import { BOTH_SHELLS, zshSyntaxRefusal } from "./zsh-syntax.ts";
import { toolVerdict } from "./hook.ts";

/** The A11-502 command, as its transcript has it, with the run's elided middle filled in. */
const A11_502 = 'FILES=(${(f)"$(cat $SP/otherfails.txt)"}); node_modules/.bin/rstest run $FILES';

test("A11-509: each zsh-only form is refused, naming the form and the bash form to write instead", () => {
  for (const [command, form, instead] of [
    [A11_502, /zsh parameter flags/, /while IFS= read -r f; do …; done < file.*xargs -d '\\n' cmd < file/],
    ['for f in ${(f)"$(cat list)"}; do echo $f; done', /zsh parameter flags/, /while IFS= read -r/],
    ["echo ${(s:,:)CSV}", /zsh parameter flags/, /tr ',' '\\n' \| while IFS= read -r x/],
    ['echo "${(@)ARR}"', /zsh parameter flags/, /xargs/],
    ["rstest run ${=FILES}", /zsh's `\$\{=…\}`/, /xargs/],
    ["ls ${~PATTERN}", /zsh's `\$\{=…\}`/, /xargs/],
    ["echo ${^ARR}.ts", /zsh's `\$\{=…\}`/, /xargs/],
    ["ls *(.)", /zsh glob qualifier/, /find <dir> -maxdepth 1 -type f/],
    ["for f in *.log(N); do rm -- \"$f\"; done", /zsh glob qualifier/, /find/],
    ["cat **/*.ts(.om[1])", /zsh glob qualifier/, /ls -t <glob> \| head -1/],
    ["diff =(sort a) =(sort b)", /`=\(…\)` process substitution/, /scratchpad.*<\(cmd\)/],
    ["vimdiff a.txt =(git show HEAD:a.txt)", /`=\(…\)` process substitution/, /<\(cmd\)/],
  ] as const) {
    const why = zshSyntaxRefusal(command);
    assert.ok(why !== null, command);
    assert.match(why, form, command);
    assert.match(why, instead, command);
    assert.ok(why.endsWith(BOTH_SHELLS), `${command}: ends with the sentence every refusal shares`);
  }
});

test("A11-509: the shared sentence says why, and steers away from mapfile, which zsh lacks", () => {
  assert.match(BOTH_SHELLS, /Claude Code checks each command as bash and cannot parse zsh-only syntax, so it stops on a safety prompt nobody answers on an unattended run/);
  assert.match(BOTH_SHELLS, /`mapfile` is bash-only: the Bash tool runs zsh on this host/);
});

test("A11-509: the bash forms the refusals name, and bash's own look-alikes, pass", () => {
  for (const command of [
    "while IFS= read -r f; do echo \"$f\"; done < list.txt",
    "xargs -d '\\n' node_modules/.bin/rstest run < list.txt",
    "mapfile -t FILES < list.txt",
    "tr ',' '\\n' <<< \"$CSV\" | while IFS= read -r x; do echo \"$x\"; done",
    "find src -maxdepth 1 -type f -name '*.ts'",
    "ls -t *.log | head -1",
    "arr=(a b c); echo ${arr[@]}",
    "echo ${v:=x} ${v^^} ${v,,} ${#a[@]} ${!ref} ${v:-y} ${v#*/} ${v%%.*} ${v/a/b}",
    "diff <(sort a) <(sort b)",
    "echo $((2*(3+4)))",
    "echo \"$(ls)\" $(date)",
    "grep -E \"a*(b)\" file",
    "grep -E 'a*(b)|c' file",
    "git commit -m 'refuse ${(f)x}, ${=y}, *(.) and =(cmd) in the hook'",
    "git commit -m \"refuse glob qualifiers like *(.) and process substitution like =(cmd)\"",
    "ls # not *(.) nor ${(f)x}",
    "cat > note.md <<'EOF'\nFILES=(${(f)\"$(cat x)\"})\nls *(.)\nEOF\necho done",
    "cat > note.md <<\"EOF\"\n${=x} =(y)\nEOF",
    "cat <<EOF\nls *(.) and =(cmd) are text here\nEOF",
    "shopt -s extglob; ls @(a|b).ts !(x).md",
    "f() { echo hi; }; f",
    "[[ $a == b ]] && echo \"it's fine\"",
    "echo 'it'\\''s' \"don't\" ok",
    "rm -rf \"${DIR:?}/x\"",
    "echo $'it\\'s' ok",
    "cat <<-EOF\n\tls *(.)\n\tEOF\necho ok",
  ]) {
    assert.equal(zshSyntaxRefusal(command), null, command);
  }
});

test("A11-509: a message written through `\"$(cat <<'EOF' … EOF)\"`, the usual commit and pull request form, is not judged, whatever it says", () => {
  for (const command of [
    "git commit -m \"$(cat <<'EOF'\nRefuse zsh ${(f)...} in the Bash hook\n\nCo-Authored-By: x\nEOF\n)\"",
    "gh pr create --draft --title \"x\" --body \"$(cat <<'EOF'\n- The hook refuses \"${=x}\" forms, *(.) and =(y)\nEOF\n)\"",
    "git commit -m \"$(cat <<'EOF'\nFix the 5\" screen layout\nSee [A11-509](https://linear.app/x/issue/A11-509)\nEOF\n)\"",
  ]) {
    assert.equal(zshSyntaxRefusal(command), null, command);
  }
  assert.notEqual(zshSyntaxRefusal("git commit -m \"$(cat <<'EOF'\nok\nEOF\n)\" && ls *(.)"), null, "what follows the message is still judged");
});

test("A11-509: a heredoc delimiter with a hyphen or a dot, or escaped with a backslash, is read, and its body ends only at the delimiter's own line", () => {
  for (const command of [
    "cat > n.md <<'END-NOTE'\nSee [x](https://a.b/c)\nEND-NOTE",
    "cat > n.md <<'EOF.md'\nSee [x](https://a.b/c)\nEOF.md",
    "cat > n.md <<\\EOF\nSee [x](https://a.b/c)\nEOF",
    "cat <<'EOF'\n  EOF\nSee [x](https://a.b/c)\nEOF",
    "cat <<A <<'B'\n${x}\nA\n${(f)y}\nB",
  ]) {
    assert.equal(zshSyntaxRefusal(command), null, command);
  }
  assert.notEqual(zshSyntaxRefusal("cat <<A <<'B'\n${(f)x}\nA\nfine\nB"), null, "the unquoted one of two heredocs is still expanded");
});

test("A11-509: bash's own brackets and parentheses are not glob qualifiers: an array element set from a command, a test's regex, arithmetic, extglob, an escaped parenthesis", () => {
  for (const command of [
    "arr[i]=$(pwd)",
    "declare -A h; h[root]=$(pwd); echo ${h[root]}",
    "echo ${parts[1]}$(whoami)",
    "cp *.$(uname) /tmp/x",
    "(( y = 2*(x) ))",
    "[[ $v =~ ^[a-z]+(_test) ]]",
    "[[ $f == *(foo) ]]",
    "shopt -s extglob; ls *.@(ts)",
    "node --test --test-name-pattern=a*\\(b\\) x.test.ts",
    "case $f in *\\(x\\)) echo;; esac",
  ]) {
    assert.equal(zshSyntaxRefusal(command), null, command);
  }
});

test("A11-509: an escaped `\\$` is not an expansion: searching for the very form this hook refuses passes", () => {
  for (const command of ["grep -rn \"\\${(f)\" src", "node -e \"const s = `\\${(1+2)}`\"", "cat > a.ts <<EOF\nconst s = `\\${(a)}`;\nEOF", "echo \\${(f)x}"]) {
    assert.equal(zshSyntaxRefusal(command), null, command);
  }
});

test("A11-509: what the shell expands is still judged: inside double quotes, in an unquoted heredoc's body, and after a quoted string", () => {
  for (const command of [
    'echo "${(f)x}"',
    "cat <<EOF\n${(f)LIST}\nEOF",
    "echo 'a' ${=x}",
    "cat <<'EOF'\nfine\nEOF\nls *(.)",
    "echo \"$(ls *(.))\"",
    "x=$(echo ${(f)y})",
  ]) {
    assert.notEqual(zshSyntaxRefusal(command), null, command);
  }
});

test("A11-509: the Bash hook refuses a zsh-only command with exit 2, naming the bash form and the command's first line", () => {
  const refused = toolVerdict("Bash", { command: A11_502 });
  assert.equal(refused.code, 2);
  assert.match(refused.say[0], /^ticket-mode: refused, because the command uses zsh parameter flags/);
  assert.match(refused.say[0], /xargs -d '\\n' cmd < file/);
  assert.ok(refused.say[0].endsWith(`: ${A11_502}`), "names the command");
  assert.equal(toolVerdict("Bash", { command: "xargs -d '\\n' node_modules/.bin/rstest run < list.txt" }).code, 0, "the bash form is let through");
});
