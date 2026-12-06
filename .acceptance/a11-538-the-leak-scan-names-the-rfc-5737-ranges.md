The leak scan's refusal of a private LAN IPv4 address names the three RFC 5737 documentation ranges (192.0.2.0/24, 198.51.100.0/24, 203.0.113.0/24), and an address in each of those ranges passes. Test files stay in scope of the scan. `src/packaging/leak-scan-hint.test.ts` pins both, calling `scan(root)` on temporary trees whose private value is built from parts.

Acceptance:
```bash
npx rstest run --config scripts/rstest/rstest.config.ts src/packaging/leak-scan-hint.test.ts
node .github/scripts/leak-scan.ts
```

Consumer-declaration: none -- no host file changes meaning; the refusal line only gains a trailing hint.
