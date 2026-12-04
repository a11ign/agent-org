---
"agent-org": patch
---

The board's `hold:board` label can be created: its description is now within GitHub's 100-character cap, so `gh label create` is no longer refused with HTTP 422 and a pull request removed three times from the merge queue is held. The localReview eval test no longer depends on the clock.
