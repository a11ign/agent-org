---
"agent-org": patch
---

The org-health release reading lists the pending changesets from the `.changeset` tree of `main` through the Git Trees API, not the Contents API, which lists at most 1000 entries and says nothing when it cuts (A11-540: agent-org's folder reached exactly 1000). A tree that GitHub says it cut short is refused, so the reading reports the pending count as unknown and never counts a cut list as the whole one. `changeset-sweep.yml` deletes the changesets the newest release consumed in one pull request a day, so the folder stops growing without bound.
