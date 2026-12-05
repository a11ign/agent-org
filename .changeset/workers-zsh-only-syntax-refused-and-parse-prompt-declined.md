---
"agent-org": patch
---

A ticket worker's Bash command in zsh-only syntax (`${(f)…}`, `${(s:…:)…}`, `${=…}`, `${~…}`, `${^…}`, a glob qualifier such as `*(.)`, or `=(…)` process substitution) is refused by the worker's hook, naming a form bash and zsh both run instead. Claude Code reads each command as bash, cannot parse these, and stopped on a safety prompt nobody answers (A11-509). Every brief now says so in one line. When the prompt shows anyway, the board reads Claude Code 2.1.337's parse-safety dialog as a safety prompt, answers it No on its first pass and tells the worker to rewrite the command in plain bash; before, 2.1.337's layout left it for a person. A countdown that says "automatically block" is no longer quoted as the prompt's warning.
