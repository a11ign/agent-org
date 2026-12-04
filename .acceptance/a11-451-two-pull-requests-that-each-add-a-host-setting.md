The defaults assertion in `src/ticket-mode/settings.test.ts` and the full-settings fixture in `src/ticket-mode/config-schema.test.ts` put each key on a line of its own, with the assertions unchanged. A root `.gitattributes` gives both files git's built-in `merge=union` driver. Two branches that each add a different key at the very end of both then merge with no conflict, and the merged files keep both keys and still parse.

Acceptance:
```bash
# 1. both files pass (59 tests, as on the base)
npx rstest run --config scripts/rstest/rstest.config.ts src/ticket-mode/settings.test.ts src/ticket-mode/config-schema.test.ts

# 2. the defaults assertion is one key per line: no line of it is longer than 120 characters
test "$(sed -n '/override the defaults/,/^});/p' src/ticket-mode/settings.test.ts | sed -n '/assert.deepEqual/,$p' | awk 'length > 120' | wc -l)" -eq 0

# 3. two scratch branches each append a different key at the very end of both (after reviewComments in the defaults
#    assertion, after the last key of the fixture's tickets block); merging one into the other: no conflict, both keys kept once,
#    no conflict markers, and both merged files still parse as TypeScript.
ROOT=$PWD
merge_demo() { # $1 = revision to branch from; returns git merge's exit code, or 3 when the merged files are wrong
  T=$(mktemp -d) && git clone -q . "${T:?}/r" && cd "${T:?}/r" && git checkout -q -b a "$1" && git checkout -q -b b "$1" || return 2
  for n in a b; do
    git checkout -q $n
    perl -0pi -e "s/\n    reviewComments: \[\],\n  \}\);\n/\n    reviewComments: [],\n    newKey_$n: 1,\n  });\n/" src/ticket-mode/settings.test.ts
    perl -0pi -e "s/\n  \},\n\};\n/\n    newKey_$n: 1,\n  },\n};\n/" src/ticket-mode/config-schema.test.ts
    git commit -qam "add $n"
  done
  git merge -q --no-edit a >/dev/null 2>&1; r=$?
  if [ $r -eq 0 ]; then
    for f in src/ticket-mode/settings.test.ts src/ticket-mode/config-schema.test.ts; do
      [ "$(grep -c 'newKey_a: 1,' $f)" = 1 ] && [ "$(grep -c 'newKey_b: 1,' $f)" = 1 ] && ! grep -qE '^(<<<<<<<|=======|>>>>>>>)' $f || r=3
      node -e 'const ts=require(process.argv[1]);const f=process.argv[2];const o=ts.transpileModule(require("fs").readFileSync(f,"utf8"),{fileName:f,reportDiagnostics:true});if(o.diagnostics.length){console.error(f,o.diagnostics.map(d=>d.messageText));process.exit(1)}' "$ROOT/node_modules/typescript" $f || r=3
    done
  fi
  cd "$ROOT"; rm -rf "${T:?}"; return $r
}
merge_demo HEAD && echo "this head: two keys appended at the very end merge with no conflict"

# 4. the check can fail: on the parent of this change (one key per line, no .gitattributes) the same demo conflicts
! merge_demo 761249cf2382056990b45d143261e08465d46968 && echo "without the union attribute: the same additions conflict"
```
