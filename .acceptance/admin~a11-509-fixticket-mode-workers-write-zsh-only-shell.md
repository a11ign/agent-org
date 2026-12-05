Claude Code reads every Bash command with a bash parser, while the agents host runs it in zsh. A worker that writes zsh-only syntax (`${(f)…}`, `${=…}`, `*(.)`, `=(…)`) gets Claude Code's parse-safety prompt, which `--dangerously-skip-permissions` does not skip, and the run waits for a person (A11-502, 2026-12-05). Three changes stop that:

- the worker's Bash hook refuses those forms (`zsh-syntax.ts`), naming a form bash and zsh both run (`xargs -d '\n'`, a `while IFS= read -r` loop, `find -type f`, a scratchpad file or `<(cmd)`); quoted text the shell does not expand is not judged;
- every brief's "Commands that stall an unattended run" carries one line saying commands are checked as bash and may run in zsh, and that file lists are read with `xargs` or a `while read` loop, never `mapfile`;
- the board reads Claude Code 2.1.337's parse-safety dialog (a capture, `PARSE_RM`) as a safety prompt and declines it on its first watch pass, with Esc only, telling the worker once that the command could not be parsed and to rewrite it in plain bash. Before, a blank line 2.1.337 draws above the command's dashed rule made the reader leave it "unrecognised", for a person.

Acceptance:
```bash
npx rstest run --config scripts/rstest/rstest.config.ts src/ticket-mode/zsh-syntax.test.ts src/ticket-mode/brief-common-shell.test.ts src/ticket-mode/safety-prompt-parse.test.ts src/ticket-mode/safety-prompt.test.ts src/ticket-mode/pool.test.ts src/ticket-mode/hook.test.ts src/ticket-mode/ci-wait.test.ts src/ticket-mode/worker-files.test.ts
```

Consumer-declaration: none -- ticket mode's own hook, briefs and pool; `ticket:serve` and the workers it starts are the only consumers, and all change in this pull request.
