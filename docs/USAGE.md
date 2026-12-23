# Using Decision Guard

## Decision template

```
Title: DEC-<n>: <short title>   (optional: the page title is used if this line is missing)
Status: ACTIVE | SUPERSEDED | UNDER_REVIEW | ARCHIVED
Supersedes: DEC-<m>            (optional)
Owner: <name>
Date: YYYY-MM-DD
Component: <area>
Scope: <where it applies>
Excludes: <comma list of out-of-scope uses>   (optional)
Aliases: <comma list of other names>
Chosen: <option>
Rejected options:
- <option> (<reason>)
Constraints:
- Must not <...>
Context: <2-3 sentences>
```

To replace a decision, publish the new page and also set the old page's Status to SUPERSEDED. The `Supersedes:` field is recorded but does not retire the old page yet.

The Confluence page title is used as the decision's title when the body has no `Title:` line, and it must still look like `DEC-<n>: <short title>` or the page is flagged malformed.

This project's own design decisions are written in this template in `docs/decisions/`, so Decision Guard checks its own development.

## Use it from a coding agent (MCP)

1. Install the app on your site (`forge install`, see the README's Development section), then in Atlassian Administration open
   *Apps > Sites > your site > Connected apps > Decision Guard* and turn on `check_change` and `search_decisions`.
2. Add the server (the id is the UUID in `forge-app/manifest.yml` `app.id`):
   ```
   <your-agent> mcp add --transport http decision-guard https://mcp.atlassian.com/forge/<app-id>
   ```
3. Connect the server from your agent's MCP settings and approve the OAuth consent for your site.
4. `AGENTS.md` in this repo tells agents to call `check_change` with their plan before editing, and to stop and report a CONTRADICTS receipt (for ALREADY_DECIDED it confirms compliance and continues).
   Copy its "Decision checks" section into your own repo.

Tools: `check_change(text)` returns the receipt (class, decision id, title, link, owner, date, rule, matched terms, evidence, what to verify, advisory note).
`search_decisions(query)` returns the top decisions. Both are advisory: an agent can still ignore the warning.

## Sample mode

When no real decision is indexed, the engine runs on the bundled seed decisions (`seed/decisions`, mirrored into
`src/sample/` for the Forge bundle: `npm run gen:sample`). Everything is labelled: a panel banner ("Sample decisions:
add Confluence pages labelled 'decision' to use your own"), a "Sample" tag on every receipt, "(sample)" on the
lozenge, `sample: true` in agent output, and decision links that open the decision's own file in `seed/decisions` in this repo. Sample checks
are not written to the audit log, so they never feed the drift signal. As soon as one real decision is indexed,
samples are gone. A page that only parses as malformed does not count as a real decision.
It needs no extra scopes and no Confluence content.

## Freshness and timing

- The panel footer and the index page show "Decisions last synced N min ago", or the failure reason if the last sync failed.
- Each check logs one JSON line (`dg.check`: total, storage and Atlassian API ms, cache hit or miss; no ticket text).
  Storage and API figures are sums of call durations, so overlapping calls can exceed the total.
  Read p50 and p95 with `cd forge-app && forge logs -e production --since 1d -n 1000 | node ../scripts/log-stats.js`.
