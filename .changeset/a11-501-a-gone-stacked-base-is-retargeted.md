---
"agent-org": patch
---

A stacked pull request whose base branch was deleted with nothing merged from it is now retargeted to the repository's default branch, as a merged base already is, instead of waiting on the board as `Needs retarget … retarget it by hand` for a person (A11-501, F13 of `docs/human-waits.md`). A move that worked is a log line and no note. Since its approval covered only its diff against the gone base, the board first puts the label `hold:gone-base` on it, which every arm bot honours, and lifts it once a review is submitted after the move, as GitHub's timeline says. A hold that cannot be put on moves nothing, and a refused retarget stays held; each is a `Needs retarget` note tried again on the next sweep.
