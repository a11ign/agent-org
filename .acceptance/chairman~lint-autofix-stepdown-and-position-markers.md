The tree takes eslint-plugin-clean-code-book's `stepdown-order` and `no-position-markers` autofixes. Neither rule has a report left (one `stepdown-order` report stays, which the fix cannot order: a cycle), and `eslint-suppressions.json` is pruned to the reports that remain, so it holds no entry for either rule beyond that one. Functions only moved, and banners were removed: typecheck and the full suite are unchanged. Two tests that read the gate's tick as "everything after `function main()`" read it by name instead (`gateTickSource`), because the definitions of the functions the tick calls now stand after it.

Acceptance:
```bash
npm run lint
npm run typecheck
node --test src/ci-lint-job.test.ts
npx rstest run --config scripts/rstest/rstest.config.ts src/work-gate-lane-reads.test.ts src/packaging/gate-b4-repo-scope.test.ts
node -e 'const s=require("./eslint-suppressions.json");let p=0,m=0;for(const v of Object.values(s)){p+=v["clean-code-book/no-position-markers"]?.count??0;m+=v["clean-code-book/stepdown-order"]?.count??0}if(p!==0||m>1){console.error("position markers",p,"stepdown",m);process.exit(1)}'
```
