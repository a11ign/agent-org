---
"agent-org": patch
---

The tool's repository moved from `a11ign/agent-org` to `hey-proxie/atomaut` (a GitHub transfer, so the repository id 1388747923 is unchanged and the old URL redirects). What a transfer does not carry follows it here: the Octo STS policies' `sub` (now `repo:hey-proxie@365637711/atomaut@1388747923`) and `job_workflow_ref`, `auto-arm.yml`'s `github.repository` guard on its scheduled jobs, `install.sh`'s default clone URL and `package.json`'s repository. The constants that name the tool's repository are unchanged: they agree with the project declaration, which still names `a11ign/agent-org`, and move with it.
