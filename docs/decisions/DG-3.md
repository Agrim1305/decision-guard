Title: DEC-103: Showing decision evidence
Status: ACTIVE
Owner: Agrim Sharma
Date: 2026-12-18
Component: Security
Scope: what a user or agent sees in a receipt
Aliases: permissions, access, evidence
Chosen: Fetch the decision page as the requesting user before showing evidence
Rejected options:
- Show evidence from the app's own index to everyone (leaks restricted decisions)
Constraints:
- Must not show a restricted decision's details to a user who can't open it
Context: The index is built with the app's identity, which can see more than any single user.
