---
"agent-org": patch
---

A fixture pull request address no longer reaches a run's record of opened pull requests (A11-550). On 2026-12-05 A11-495's record held `x/nbl-ui-netbox#1`, which a test suite had printed while `pr:open create` ran it, and the board watched it for 13 hours while the run's real pull request sat unread. Three things change. The hook takes only an address a creating command printed on a line of its own, and says so when it finds none (an output cut short before the address). The board puts a recorded address on the run only when its repository is a clone of this host and, once the ticket has repositories, one of them; a refusal is logged once. A recorded pull request the board cannot read for 7 watches running is an `unread-pull` item of `needs_attention`. A test run cannot write the record in the live state directory: the recorder refuses it while `AGENT_ORG_UNDER_TEST` is set, and a source scan fails a test that builds that path from the home directory.
