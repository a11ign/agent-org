A queued run that has waited on file overlap for `tickets.overlapReserveMinutes` (default 30) holds a reservation on its files. While it holds one, a newer queued run whose files overlap them does not start (its card reads `Reserved by <key> since <hh:mm> UTC: both touch <files>`), the older run starts as soon as its holder ends, a newer run that touches none of its files starts, below the limit a newer run starts as before, and Start anyway passes the reservation. The times are recorded on each pool tick (`overlapSince` keeps its first value when the holder changes), and the setting refuses a value that is not a whole number of 1 or more, naming the key.

Acceptance:
```bash
npx rstest run --config scripts/rstest/rstest.config.ts src/ticket-mode/overlap-reserve.test.ts src/ticket-mode/overlap-hold.test.ts src/ticket-mode/generated-files/ src/ticket-mode/queue-view.test.ts src/ticket-mode/settings.test.ts src/ticket-mode/config-schema.test.ts src/ticket-mode/readme-keys.test.ts
```

Consumer-declaration: none -- ticket mode's own fill, overlap hold and queue records; `ticket:serve` and the board page are the only consumers, and both read the new fields in this pull request.
