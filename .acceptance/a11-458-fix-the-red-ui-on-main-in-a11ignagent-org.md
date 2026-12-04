The responsive captures no longer depend on the wall clock: the responsive stand makes its runs and the bell's finished requests when the stand is made, inside the frozen clock the pages are drawn at, instead of once at import from the real clock (`ui/test/responsive/responsive-stand.ts`). Its own check, `ui/test/responsive/responsive-stand.test.ts`, fails without that change, and the responsive baselines that had drawn the import-time ages ("Started -10052 min ago") show the stand's own ages again.

Acceptance:
```bash
pnpm --dir ui install --frozen-lockfile && pnpm --dir ui exec playwright-core install chromium && pnpm ui:build && cd ui && pnpm exec rstest run --config rstest.config.ts test/responsive/
```
