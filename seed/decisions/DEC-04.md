Title: DEC-4: Git workflow
Status: ACTIVE
Owner: Jordan K.
Date: 2026-09-10
Component: Engineering process
Scope: all repositories
Aliases: git, branching, merge
Chosen: Pull requests to main with one approving review
Rejected options:
- Direct pushes to main (caused a lost-work incident in September)
- Long-lived feature branches (painful merge conflicts)
Constraints:
- Must not push directly to main
Context: A direct push to main overwrote a teammate's restructure and cost a day of recovery.
