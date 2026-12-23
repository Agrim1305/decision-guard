# Security and privacy

## Permissions and privacy

What is stored, for how long, and what is not: see [PRIVACY.md](../PRIVACY.md). The index page lists only the decision pages the viewer can open, and only Jira site admins can re-index.

- **Read-only scopes:** `read:jira-work`, `read:confluence-content.all`, `read:confluence-content.summary`,
  `read:page:confluence`, `read:label:confluence`, `read:confluence-space.summary` (Forge requires it for label events), `search:confluence`, plus `storage:app`. The app never writes to Jira or Confluence.
- **Restricted decisions:** the panel and both MCP tools check, as the calling user, whether they can open the decision page.
  If they can't, the receipt shows only "A restricted decision may apply. Ask the decision owner." No title, owner or evidence.
  `search_decisions` ranks every match, drops the ones the user can't open, then returns the first 3, so a restricted decision neither appears nor shortens the list. If the permission check fails for any reason, it fails closed. The check finds the page by decision ID, so it is only reliable when IDs are unique. If two decision pages share an ID, a restricted decision's text could be shown. Keep every decision ID unique.
- **Audit log:** issue key (or a hash for MCP checks), decision id, rule, class, rejected option name, candidate scores, matcher version, time. Never ticket text.
- **Decision text is data:** in a check receipt, the title, chosen option and evidence are cleaned and capped, and only the evidence is flagged if it reads like an instruction. Other decision fields can appear as written. The LLM explains receipts; it never decides conflicts.

## Security model

- **asUser and asApp.** `asApp` is used to index (read decision pages, labels and the label search) and for the issue-status lozenge, which has no user. `asUser` is used for everything a person sees: reading the issue in the panel, the per-view check that the user can open a decision page (also for both agent tools), the index page's row filter, and the site-admin check.
- **Read-only scopes** only (listed above).
- **Untrusted text.** In a check receipt, the title, chosen option and evidence have control characters removed and length capped, and evidence that reads like an instruction is flagged. Not every decision field gets this treatment, so treat all decision text as untrusted. Ticket text is only tokenised; it is never echoed except as alphanumeric matched terms. Tool input is capped at 4000 characters.
- **What is stored:** a hash of the ticket text and the matched terms (a few of its words), never the ticket text itself, and the parsed decision fields. **Mark reviewed** also stores the reviewer's Atlassian account ID, the choice and the time. Details, retention and the Owner field are in [PRIVACY.md](../PRIVACY.md).
- **Index page:** rows are limited to decision pages the viewer can open, counts are numbers only, and only Jira site admins can Re-index.
