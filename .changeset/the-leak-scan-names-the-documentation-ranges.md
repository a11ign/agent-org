---
"agent-org": patch
---

The leak scan's refusal of a private LAN address now says what to write instead: `LEAK: <file>: private LAN IPv4 address: <value> -- use an RFC 5737 documentation address instead: 192.0.2.0/24, 198.51.100.0/24 or 203.0.113.0/24 (in tests and fixtures too)`. The advice is an optional `hint` on the pattern in `src/lib/generic-leak-patterns.ts`, which `.github/scripts/leak-scan.ts` appends; what counts as a leak, the exit codes and the scan of test files are unchanged. A11-538.
