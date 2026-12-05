---
"agent-org": patch
---

The tree takes eslint-plugin-clean-code-book's two autofixes that need no judgment: `stepdown-order` puts each function below the first function that calls it (7,181 reports), and `no-position-markers` drops `// ----` banner comments (1,256). `eslint-suppressions.json` is pruned to match: 82,551 reports, from 91,177. No behaviour changes.
