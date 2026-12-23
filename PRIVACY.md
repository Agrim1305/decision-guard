# Privacy: what Decision Guard stores

Written from the code (`forge-app/src`, `src/`). If the code changes what is stored, this file changes with it.

## Where data lives

Everything is in the app's Forge hosted storage (KVS) on the customer's own site, plus Forge's platform logs.
The app declares no external egress and calls no services outside Atlassian. It runs as a Forge function, reads
Jira issues and Confluence pages through Forge's API, and writes only to Forge storage.

## What is stored

| Key | Contents | Retention |
|---|---|---|
| `page:<pageId>` | One record per page labelled `decision`: page id, title, URL, version, and the **parsed template fields**: decision id and title, status, **Owner (free text, as typed on the page)**, date, component, scope, excludes, aliases, chosen option, rejected options with reasons, constraints, context. The full page body is not kept. A failed or malformed page keeps an error message of up to 300 characters. | No expiry. Kept until the page is deleted, trashed or unlabelled, then removed by the next hourly reconcile (an unlabel or edit is picked up sooner by the page event). |
| `check:<issueId>` | Cache of the last check for an issue: a SHA-256 hash of (matcher version, index generation, ticket text), and the receipt: classification, rule, the matched decision (id, title, **owner**, date, chosen option, link), evidence text taken from the decision, **the matched terms, which are words from the ticket**, and candidate scores. | 30 days (TTL). After a decision is removed the entry is no longer served, but it stays in storage until the TTL ends. |
| `audit:<time>:<key>` | Issue key (for example `VOX-1`), or `mcp:` plus the first 12 hex characters of a SHA-256 of the checked text; time, classification, decision id, rule, the name of the rejected option if one was proposed (text from the decision page), candidate scores, matcher version. Used for the drift signal and the index page. | 90 days (TTL). Sample-mode checks are not audited. |
| `review:<issueKey>:<decisionId>` | Written when someone chooses **Mark reviewed**: the reviewer's **Atlassian account ID**, the choice (still valid, approved exception or looks outdated) and the time. One entry per ticket and decision; a new choice replaces it. | No expiry. Removed by **Undo** or by uninstalling. |
| `meta:used` | One timestamp: the first time an agent tool was called (for the Getting started checklist). | Written once. |
| `meta:index`, `meta:rebuild`, `meta:sync`, `meta:vmap:<n>` | Index generation and mode, rebuild progress (cursor, counts, timestamps), last sync time and error text (up to 200 characters), and the version map (decision page id, page version, status). | Overwritten in place. |
| `seen:<run>:<n>`, `lock:*` | Page ids seen by a rebuild run, and short-lived locks that stop duplicate runs. No page content. | Expire on their own (seen ids after 7 days, locks after 1 hour). |

## What is not stored

- **No email addresses or display names.** The only identity the app stores is the reviewer's account ID in
  `review:` entries. Viewing a panel or calling a tool stores no identity. The panel and tools run as the viewing
  user to enforce permissions (see below). Reviewer names are shown by Jira's user component.
- **No ticket text.** Ticket text is read to run a check, held in memory, and not persisted. Two traces of it
  remain: the hash above (the cache entry and the MCP audit key), and the few matched words in the cached
  receipt (for example "self-hosted", "Whisper").
- No Confluence page bodies, no attachments, no comments, no Jira fields other than summary and description at check time.

## The Owner field

Owner is the free text written on a decision page, such as a person's name. The app copies it from the page into
the index and into cached receipts, so a person's name can be held longer than 24 hours. It is not linked to an
Atlassian account.
Anyone who can open the decision page can see it there; the app shows it only to users who can open that page.

## The index page

The index page (Apps > Decision Guard in Jira) shows summary counts to anyone, as numbers only. The table of
decision pages lists only pages the viewer can open: the app runs an as-user Confluence search for the `decision`
label and shows the rows that match. If that search fails, no rows are shown. Re-index is limited to Jira site
admins (the Administer Jira permission), checked on the server.

## Permissions

The index is built with the app's identity, which can read more than any one user. Before a decision's details
(title, owner, evidence) are shown to anyone, the app fetches that decision page as the requesting user. If that
fails for any reason, only "A restricted decision may apply" is shown. Cached results go through the same check on every view.
The check finds the page by decision ID, so it relies on every decision ID being unique (see [docs/SECURITY.md](docs/SECURITY.md)).

## Logs

Forge platform logs hold: indexer lines (event type, page id, version, outcome), rebuild counts, one timing line per
check (`dg.check`: surface, durations, cache hit or miss), and short error messages that can include an issue key
or page id. The app does not log ticket text, account IDs, emails or display names. Log retention is set by Atlassian.

## Data returned to callers

`check_change` and `search_decisions` return decision details (including owner) to the calling user's tool, after the
permission check above. What a coding agent or Rovo does with that response is outside this app.

## Uninstalling

Uninstalling the app removes the app's Forge storage. Per Atlassian's Forge storage lifecycle, the data is soft
deleted and retained for Atlassian's retention period (currently documented as 28 days, with recovery on request
within 21 days) before destruction. The app has no data outside Forge storage to remove.

## Sample mode

With no real decisions indexed, the app uses the bundled sample decisions from this repository (`seed/decisions`).
They contain no real people; owner names in them are fictional.
