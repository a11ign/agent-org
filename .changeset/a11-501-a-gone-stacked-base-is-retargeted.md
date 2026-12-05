---
"agent-org": patch
---

A stacked pull request whose base branch was deleted with nothing merged from it is now retargeted to the repository's default branch, as a merged base already is, instead of waiting on the board as `Needs retarget … retarget it by hand` for a person (A11-501, F13 of `docs/human-waits.md`). Since its approval covered only its diff against the gone base, the board first puts the label `hold:gone-base` on it, which every arm bot honours, and says `Held for a gone base` on the card; the hold is lifted once a review is submitted after it. A retarget GitHub refuses stays held and is tried again on the next sweep, and a pull request found with the label and no note (after a restart) is held again.
