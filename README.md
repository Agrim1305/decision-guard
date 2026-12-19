# Decision Guard

**Decision memory for teams and their AI agents.**

![Decision Guard index page in Jira: four headline numbers, the decisions under pressure with the tickets that challenged them, and what reviewers said](docs/img/index-light.png)

| A Jira ticket that goes against a decision | A ticket that is related but fine |
|---|---|
| ![Jira issue panel: "Goes against a team decision" with the decision, owner, evidence and what to verify](docs/img/panel-review.png) | ![Jira issue panel: no conflicts, with the related decision linked](docs/img/panel-quiet.png) |

![Asking the Decision Guard agent in Rovo whether a change is OK: it answers with a Precedent Receipt](docs/img/rovo-check.png)

<details><summary>Dark mode and how it works</summary>

![Decision Guard index page in Jira dark mode](docs/img/index-dark.png)

![How Decision Guard works: record a decision, work is checked, conflicts are flagged, decisions stay current](docs/img/how-it-works.png)

</details>

## Try it in 2 minutes

1. **[Install from this link](https://developer.atlassian.com/console/install/c0ccb3de-0244-442d-9f42-59ae6452bc3f?signature=AYABeK6nwBBYiCp5Vr0fz4%2F0ZM8AAAADAAdhd3Mta21zAEthcm46YXdzOmttczp1cy13ZXN0LTI6NzA5NTg3ODM1MjQzOmtleS83MDVlZDY3MC1mNTdjLTQxYjUtOWY5Yi1lM2YyZGNjMTQ2ZTcAuAECAQB4CxqLTo9l4lqXuFjNim1xJM%2Bp%2F3TVP9xHS2BrU5DRRucBmQZeqYOkuO%2FtKc8DFc8%2BVAAAAH4wfAYJKoZIhvcNAQcGoG8wbQIBADBoBgkqhkiG9w0BBwEwHgYJYIZIAWUDBAEuMBEEDIKZOxZh8OVHsF0x7QIBEIA7lDGnWkwN6fjkpcQWKR3fkLaScEkacUXFUCGYVD3vKdSv3yyAzMUZmDdyVHSH%2FTTGbfKWYxY5QGLvZScAB2F3cy1rbXMAS2Fybjphd3M6a21zOmV1LXdlc3QtMTo3MDk1ODc4MzUyNDM6a2V5LzQ2MzBjZTZiLTAwYzMtNGRlMi04NzdiLTYyN2UyMDYwZTVjYwC4AQICAHi9bVMAkme4qVQX1fQHo6ePw3H40A7cGfz7yrmSfBWMXgHN4mTsr2XE65xSf5l0CNCVAAAAfjB8BgkqhkiG9w0BBwagbzBtAgEAMGgGCSqGSIb3DQEHATAeBglghkgBZQMEAS4wEQQMh2ShN1rT2piTInA2AgEQgDuDE4C4j%2FA8XtLrNiIeAtXQLgr33r36LylYozsq1lY%2BwzsPZKJGNgf5fxJeERirDquAozivaCqXwDhEJQAHYXdzLWttcwBLYXJuOmF3czprbXM6dXMtZWFzdC0xOjcwOTU4NzgzNTI0MzprZXkvNmMxMjBiYTAtNGNkNS00OTg1LWI4MmUtNDBhMDQ5NTJjYzU3ALgBAgIAeDYASx0XCjkny4iLV6vz%2BKtEGSGT6kdt0QRpkn6D%2FlVEAStEQ%2F815onCW%2BKmiMBChCAAAAB%2BMHwGCSqGSIb3DQEHBqBvMG0CAQAwaAYJKoZIhvcNAQcBMB4GCWCGSAFlAwQBLjARBAwUFg9b5fgrqtvuLUACARCAO1fDoI8LIwSMr4SnkTDOQjM%2FQj0a4i%2BTUXSAMvqqAlXAig7PWJw%2B5cRjyknc8lBbJ0KCCQ3%2BgjXNl88VAgAAAAAMAAAQAAAAAAAAAAAAAAAAAKSP8FzfeY4BOg2wWTD2U17%2F%2F%2F%2F%2FAAAAAQAAAAAAAAAAAAAAAQAAADJiG0rV9ADQaTkjwdg5EYX1GOELDZNZcdIhRks4H%2BuF3XV1eA6%2Bvdxn5R8RjXpmWcGVnW%2FXt%2F0gAo%2FbfjLoN4nnBVA%3D&product=jira&product=confluence).** On a site with no decision pages yet, sample decisions load automatically, so Jira alone is enough. Panels say "Sample" until you add your own. The index page is in Jira's top navigation under **Apps > Decision Guard**, and the panel footer has an "Open Decision Guard index" link.
2. **Create these tickets and see what happens:**
   - "Switch STT to self-hosted Whisper": **alert** (a rejected option is proposed).
   - "Log clickstream analytics events to MongoDB": **stays quiet** (a related database decision, but out of scope).
   - "Switch voice replies to Amazon Polly": **alert from the active decision** (DEC-10), not the superseded one (DEC-9).
3. **Add your own decision:** copy the [decision template](#decision-template) into a Confluence page and give it the label `decision`. Real decisions replace the samples automatically.
4. **Connect a coding agent over MCP:** an admin turns on `check_change` and `search_decisions` under *Apps > Sites > your site > Connected apps > Decision Guard > Enable tools*, then add the server as described in [Use it from a coding agent](#use-it-from-a-coding-agent-mcp).
5. **Rovo agent:** needs a Rovo-enabled site, such as a Forge demo site. Ask it "Does *switch STT to self-hosted Whisper* conflict with a decision?" or "Turn this meeting note into a decision".
6. **Mark a conflict reviewed:** on an alert, choose *Mark reviewed*. Decisions that keep being challenged show up under *Needs attention* on the index page, with a *Draft replacement* button.

## How it works

Search tells you what your team decided. Decision Guard checks whether the work you're about to do respects it.

Teams record decisions in Confluence, then forget them. AI coding agents never saw them in the first place.
Decision Guard checks proposed work (a Jira ticket, or a coding agent's plan) against the team's decision
log, and returns a **Precedent Receipt**: which decision, who made it, when, the rule that fired, and what to
verify before continuing. If nothing conflicts, it stays quiet.

```mermaid
flowchart LR
  A[Capture: Confluence pages labelled decision] --> B[Guard: ticket or agent plan checked]
  B --> C[Review: plain-English alert, Mark reviewed]
  C --> D[Renew: Needs attention, draft a replacement]
  D --> A
```

BM25 retrieves the top 3 candidate decisions. Explicit rules then decide, in order:

1. Proposes a rejected option, within scope → **CONTRADICTS**
2. Moves away from the chosen option → **CONTRADICTS**
3. Breaks a "must not" constraint → **CONTRADICTS**
4. Re-opens a settled choice → **ALREADY_DECIDED**
5. Only shares the topic → **RELATED** (shown quietly, never an alert)

Superseded decisions never alert, and decisions under review never alert. An LLM never decides whether a conflict fires. See `ARCHITECTURE.md`.

Each decision becomes a weighted BM25 document, with title, aliases and the chosen option counted more than context, and a ticket is lowercased, stripped of apostrophe suffixes, stemmed lightly, and has a few multi-word phrases and synonyms folded together ("self-hosted", "speech to text"). BM25 retrieves the top 3 candidate decisions, plus any decision whose uniquely identifying option words the ticket uses. Each candidate then goes through the rules in order: a proposed rejected option, a move away from the chosen option, a broken "must not" constraint, and, for the top candidate only, re-opening a settled choice. Direction comes from cue words: "switch", "adopt" and "add" read as moving toward something, "migrate off", "remove" and "stop using" as moving away, and "explain" or "document" mark a mention that never alerts, while "evaluate", "compare" and "alternatives" mark re-opening. A decision's `Excludes` list is its scope guard: if the ticket uses an excluded term, a rejected-option hit drops to RELATED and stays quiet (MongoDB for analytics events, for example). SUPERSEDED and ARCHIVED decisions are not indexed, because their chosen and rejected options are history and would alert against the decision that replaced them (Polly was chosen in the superseded DEC-9 and rejected in the active DEC-10); a decision is superseded only when its page says so, never by date. UNDER_REVIEW decisions are indexed so they can show as RELATED, but they never alert, since a decision the team is already reconsidering should not block work. It reads words, not meaning, so paraphrases with no shared identifying terms are missed (see Limits).

```
Confluence page labelled "decision" ─ created/updated event ─▶ indexer (parse, never alert from a malformed page)
   ▶ Forge KVS (parsed decisions, per-page status)
   ▶ engine: normalise ▶ BM25 top 3 ▶ explicit rules ▶ Precedent Receipt
   ▶ surfaces: rovo:mcp tools (any MCP-compatible agent, Rovo Dev) · Rovo agent · Jira issue panel
   ▶ audit log (no ticket text) ▶ drift signal
```

One engine, two surfaces. The same receipt reaches a coding agent and a person. Details in `ARCHITECTURE.md`.

**Drift signal.** If a decision has been contradicted by 3 or more distinct issues or checks in 30 days,
the receipt adds "This decision has been contradicted N times in 30 days. Owner review suggested." It is
computed from the audit log, one count per issue, with no extra UI and no notifications.

## Features

- **Plain-English alerts.** Every alert opens with one sentence built from the decision's own fields, for example: "This work goes against a team decision. On 28 Aug 2026 the team chose Deepgram streaming API instead of Self-hosted Whisper (GPU cost and 2 to 3 second latency in our tests). Priya N. made this call, so check with them before starting." The Jira panel, the MCP tools and the Rovo agent share one helper, and MCP output carries it as `summary`. Sample mode says "sample decision".
- **Mark reviewed.** One stored choice per ticket and decision (still valid, approved exception, looks outdated) with who and when, shown with the Jira user component. A reviewed alert collapses to a grey line with Undo.
- **Needs attention.** The index page ranks decisions by challenges in the last 30 days, with review counts. At two or more "looks outdated" reviews it offers copyable replacement text (next DEC number, `Supersedes`, Status ACTIVE). Nothing is written to Confluence. Rows follow the same permission filter as the index table.
- **Turn a note into a decision.** The Rovo agent drafts the template from a note and runs the read-only `validate_decision` action, which uses the engine's own parser and lists what is missing in plain English. You publish the page yourself.

### Permissions and privacy

What is stored, for how long, and what is not: see [PRIVACY.md](PRIVACY.md). The index page lists only the decision pages the viewer can open, and only Jira site admins can re-index.

- **Read-only scopes:** `read:jira-work`, `read:confluence-content.all`, `read:confluence-content.summary`,
  `read:page:confluence`, `read:label:confluence`, `read:confluence-space.summary` (Forge requires it for label events), `search:confluence`, plus `storage:app`. The app never writes to Jira or Confluence.
- **Restricted decisions:** the panel and both MCP tools check, as the calling user, whether they can open the decision page.
  If they can't, the receipt shows only "A restricted decision may apply. Ask the decision owner." No title, owner or evidence.
  `search_decisions` ranks every match, drops the ones the user can't open, then returns the first 3, so a restricted decision neither appears nor shortens the list. If the permission check fails for any reason, it fails closed.
- **Audit log:** issue key (or a hash for MCP checks), decision id, rule, class, matcher version, time. Never ticket text.
- **Decision text is data:** capped, sanitised and flagged if it reads like an instruction. The LLM explains receipts; it never decides conflicts.

### Sample mode

When no real decision is indexed, the engine runs on the bundled seed decisions (`seed/decisions`, mirrored into
`src/sample/` for the Forge bundle: `npm run gen:sample`). Everything is labelled: a panel banner ("Sample decisions:
add Confluence pages labelled 'decision' to use your own"), a "Sample" tag on every receipt, "(sample)" on the
lozenge, `sample: true` in agent output, and decision links that open the decision's own file in `seed/decisions` in this repo. Sample checks
are not written to the audit log, so they never feed the drift signal. As soon as one real decision is indexed,
samples are gone. A page that only parses as malformed does not count as a real decision.
It needs no extra scopes and no Confluence content.

### Freshness and timing

- The panel footer and the index page show "Decisions last synced N min ago", or the failure reason if the last sync failed.
- Each check logs one JSON line (`dg.check`: total, storage and Atlassian API ms, cache hit or miss; no ticket text).
  Storage and API figures are sums of call durations, so overlapping calls can exceed the total.
  Read p50 and p95 with `cd forge-app && forge logs -e production --since 1d -n 1000 | node ../scripts/log-stats.js`.

### Use it from a coding agent (MCP)

1. Install the app on your site (`forge install`, see below), then in Atlassian Administration open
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

### Decision template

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

The Confluence page title is used as the decision's title when the body has no `Title:` line, and it must still look like `DEC-<n>: <short title>` or the page is flagged malformed.

This project's own design decisions are written in this template in `docs/decisions/`, so Decision Guard checks its own development.

## Evaluation

Two runs, each the first and only run of its set (`eval/HOLDOUT_LOG.md`). The raw fractions are the result:

| set | alert precision | alert recall | false-positive rate | retrieval recall@3 |
|---|---|---|---|---|
| Blind set: written by a different AI from the decision pages only, run once | 0.80 (8 of 10) | 0.53 (8 of 15) | 0.07 (1 of 15) | 1.00 |
| Holdout run 1: written by the rules' author before the matcher existed, first run, untouched | 0.91 (10 of 11) | 0.77 (10 of 13) | 0.14 (1 of 7) | 1.00 |

Recall drops on wording the rules have not seen (0.53 blind against 0.77 on the author's own holdout); precision stays high (0.80 against 0.91) because an uncertain match stays quiet instead of alerting.
After review, the project owner adjudicated one blind label as disputed (B15, where the engine alerted on the correct decision with a different class by design). Adjusted for the disputed label: precision 9/10, recall 9/15. This is secondary; the raw fractions above are the headline, and the adjudication is logged next to the run.

Holdout run 1 as counts (alert = predicted CONTRADICTS or ALREADY_DECIDED; 13 of the 20 holdout tickets are real conflicts, 7 are not):

| TP | FP | FN | TN | precision | recall | false-positive rate |
|---|---|---|---|---|---|---|
| 10 | 1 | 3 | 6 | 10/11 | 10/13 | 1/7 |

The dev set is the tuning set, so dev numbers are a regression check and not a claim; only the holdout run above is reported as a result.

- The one false alert exposed a real bug. It's fixed (with a regression test), and the holdout is logged as partly spent.
- The three misses are paraphrases with no shared identifying words. They're left unfixed on purpose, and documented as the reason embeddings are the next step.
- The matcher takes under 0.1 ms at p50 and p95 (pure engine, no network). Exact figures are in `eval/RESULTS.md`.
- 61 labelled tickets (41 dev, 20 holdout) is a regression and adversarial set, not proof of production accuracy. The blind set adds 30 more, run once. Full details are in `eval/RESULTS.md`.

## Engineering trade-offs

**Rules over an LLM classifier (DEC-101).** Every alert can say which rule fired and runs in CI, but we gave up paraphrase recall: 3 of 13 holdout conflicts were missed, all paraphrases with no shared identifying words. Embeddings are the planned retrieval upgrade; the rules stay.

**Precision first (DEC-102), and advisory alerts.** Uncertain matches show quietly as RELATED, so recall is lower and a borderline conflict can pass. The alert is also advisory: an agent or person can ignore a receipt, because Decision Guard validates and does not enforce.

**Per-viewer evidence (DEC-103).** The index is built with the app's identity, so each view fetches the decision page as that user before showing anything. That costs an extra Confluence call per view and means a user who can't open a page sees only "a restricted decision may apply", whatever the index knows.

**A frozen holdout (DEC-104).** The first untouched holdout run is the headline, and tuning happened on the dev set only. We gave up using every ticket for tuning, the holdout is now partly spent, and its author is also the rules' author.

**Read-only scopes.** The app never writes to Jira or Confluence. We gave up comments and labels on tickets, and instant removal: deleted-page events need write scopes, so a deleted decision stops alerting at the next hourly reconcile.

**KVS instead of an external database.** Nothing leaves Atlassian's infrastructure, there is no service to secure, and uninstalling removes the storage. We gave up query power: the whole index is read from KVS when a container starts and after any index change, which is the limit in [Scale](#scale).

## Scale

On 10,000 synthetic decisions the matcher is not the limit: building the engine takes about 430 ms, a `check_change` about 3 ms at p95, and heap is about 40 MB. A receipt cache hit costs 2 KVS calls at any size, down from 202 at 10,000 decisions, and a miss with the engine already held costs 5. The cost that remains is loading the index from KVS on a cold start or after an index change: 200 round trips, about 40 s (estimated from the app's own log timings), against a 25 s UI limit, reached at about 6,300 decisions.
The rebuild is resumable: a first build of 10,000 pages takes about 2.5 hours across 50 invocations, an unchanged run fetches 0 page bodies, and one edited page fetches 1. Memory (256 MB configured) is reached at about 42,000 decisions. Everything is synthetic and linearly extrapolated; figures are rounded and checked against `eval/bench-results.json` within 20% (call and invocation counts exactly). See [eval/BENCHMARK.md](eval/BENCHMARK.md) for the tables, the sources for each limit, and the fixes still not built.

## Security model

- **asUser and asApp.** `asApp` is used to index (read decision pages, labels and the label search) and for the issue-status lozenge, which has no user. `asUser` is used for everything a person sees: reading the issue in the panel, the per-view check that the user can open a decision page (also for both agent tools), the index page's row filter, and the site-admin check.
- **Read-only scopes** only (listed under Permissions and privacy).
- **Untrusted text.** Decision text is sanitised before it is shown in a receipt (control characters removed, length capped, flagged if it reads like an instruction). Ticket text is only tokenised; it is never echoed except as alphanumeric matched terms. Tool input is capped at 4000 characters.
- **What is stored:** a hash of the ticket text and the matched terms (a few of its words), never the ticket text itself, and the parsed decision fields. Details, retention and the Owner field are in [PRIVACY.md](PRIVACY.md).
- **Index page:** rows are limited to decision pages the viewer can open, counts are numbers only, and only Jira site admins can Re-index.

## Decision Guard checked its own change

The coding agent runs `check_change` on its plan before editing, as `AGENTS.md` requires. Two real cases:

### 1. A true positive: the index page (DEC-103)

While adding the index page to Jira's Apps menu, the coding agent ran `check_change` on its plan, as `AGENTS.md` requires.

- **Receipt:** `review`, CONTRADICTS. Decision: [DEC-103: Showing decision evidence](docs/decisions/DG-3.md) (owner Agrim Sharma, 2026-12-18).
  Rule `rejected-option`, matched terms "index", "show", "evidence". Evidence: *Rejected option: Show evidence from the app's own index to everyone (leaks restricted decisions).*
  Verify: check with the owner, or propose superseding DEC-103, before starting.
- **The stop:** the agent made no edits and reported the receipt. It called it a probable false positive, because the plan changed no evidence access.
- **The verdict (the owner's):** not a false positive. The index table listed every indexed page title to any viewer, which is what DEC-103 rejected, and an Apps-menu entry would make it easier to reach. DEC-103 stays; the plan changes.
- **The fix:** each viewer sees only the rows for decision pages they can open (an as-user Confluence search intersected with the index), counts stay numbers only, rows hide when that search fails, and Re-index is limited to Jira site admins. A test covers a page the viewer cannot see being left out of the table. The revised plan re-checked quiet.

The receipt is advisory, and here it caught a real gap that the agent's own reading missed.

### 2. A false positive: the "s" token fix (DEC-101)

While fixing a stray one-letter match term, the agent's plan restated the chosen option of
[DEC-101: Conflict detection method](docs/decisions/DG-1.md) ("BM25 retrieval plus explicit rules") next to words
like "stays".

- **Receipt:** `review`, CONTRADICTS, rule `reverses-chosen`, matched "Retrieval", "BM25", "plus", "explicit", "rules".
  Verify: "Propose superseding DEC-101 first."
- **The stop:** the agent made no edits, reported the receipt, and said it looked like a false positive. It did not reword
  the plan to get a quiet result.
- **The verdict (the owner's):** false positive, proceed. The change keeps BM25 plus explicit rules.
- **Why it fired:** the polarity cues read wording, not meaning. A plan that restates the chosen option beside away-style
  words looks like moving away from it. This is the same family as the lexical limits under [Limits](#limits) (paraphrases and polarity), and no engine rule was changed for it.
  The receipt stayed advisory: a human read it and decided.

### 3. A reminder: complied, continued (DEC-104)

Planning the scale benchmark, the check returned ALREADY_DECIDED against [DEC-104: Evaluation protocol](docs/decisions/DG-4.md)
(rule `redecide`, matched "eval", "evaluation", "matcher"). The plan did not re-open the protocol; it reuses it. The README
quotes holdout run 1 unedited, the claims test checks every README figure against `eval/HOLDOUT_LOG.md`, and no holdout ticket was
used to tune anything. Under the rule as it stood the agent stopped and the owner confirmed the plan complied. `AGENTS.md` now says
what that exchange showed: ALREADY_DECIDED means confirm compliance in one line and continue, and only CONTRADICTS (or a restricted
decision) stops the work for a human.

## Found and fixed

Bugs found by running the product, each fixed with a regression test.

- **Labelling a page after creating it did not index it until the hourly sync.** Creating a page and then adding the `decision` label is how people normally make a decision page, and the app only learned about it an hour later. Two causes: label events were never delivered, because Forge requires `read:confluence-space.summary` for them and the app did not have it; and the handler skipped anything it did not handle without logging. A third was found while fixing it: a label change does not bump the page version, so removing the label hit the "same version, nothing to do" shortcut and the page stayed indexed. The hourly sync hid all of this by catching up an hour later, so the app looked right in every test that waited. Now label added indexes the page, label removed drops it, a label change skips the version shortcut, and every skipped event logs its reason. Verified on a dev site by creating a page, adding the label 15 s later, then removing it. The new scope is read-only, and existing installs have to accept the upgrade.
- **A decision page with its title only in Confluence's title field was marked malformed.** The parser demanded a `Title:` line in the body, which users don't repeat. The indexer now uses the page title when the line is missing, still validated as `DEC-<n>: <title>`. Found on the demo site with a real page (DEC-12).
- **Rejected options were silently dropped from pages written in the Confluence editor.** The editor stores a list item as `<li><p>text</p></li>`, which came out as a bare `-` line followed by the text, so a page like DEC-12 was indexed with no rejected options at all. The two lines are now joined, and a field typed as the next bullet (for example `Context:`) is read as its own field. Found on the same page, fixed with tests on its real storage HTML. Records written by the old reader carry no parser version, so the next sync (or Re-index) parses them again even though their Confluence version has not changed.
- **Every check read the whole index, and the rebuild stalled on big sites.** Found by the scale benchmark and fixed: a cache hit now costs 2 KVS calls at any size and the rebuild resumes across invocations. Details in [eval/BENCHMARK.md](eval/BENCHMARK.md).

## Limits

- Small evaluation: 61 tickets, and the holdout is partly spent (one error was fixed after it was seen). A blind set from a different AI is the real next test.
- Precision first: 3 of 13 holdout conflicts were missed, all paraphrases with no shared identifying words.
- Authors are not independent: the holdout and the rules share an author.
- Single site, KVS-backed index, no embeddings, no notifications.

- It relies on the template. Free-form decisions go through the Rovo agent instead of automatic alerts.
- Lexical matching misses paraphrases. The blind run found these specific gaps:
  - missing aliases: "gcp speech-to-text" did not match the rejected "Google" option (B02);
  - constraints broken in other words: consent ("auto-capturing call audio on join") and retention ("keep raw wav files forever") share no words with the constraint text (B08, B09);
  - a narrow toward-cue list: "route ... through Amazon Polly" proposes a rejected option but "route through" is not a toward-cue (B10);
  - `redecide` fires on "compare", so comparing old Polly voice ids against the chosen WaveNet alerted (B25), and plain "revisit" wording without an evaluate/alternatives cue stays quiet (B12, B14).
- The blind set is now spent, and no engine change was made in response to it. Tuning against it would contaminate it: a fix for these gaps needs a new blind set to be measured.
- Polarity (moving toward or away from an option) is read from cue words, not meaning, so a plan that restates a chosen option next to such words can raise a false `reverses-chosen` alert (see the second case above).
- The MCP check is advisory: an agent can ignore the receipt.
- Scale: the index is loaded from KVS when a container starts and after any index change (200 round trips at 10,000 decisions), which breaks the 25 s UI limit at about 6,300 decisions; the fix (a pre-built index in chunks) is named in `eval/BENCHMARK.md` and not built. The KVS query page size is our own 50; the platform maximum is not documented on the limits page.
- The benchmark is synthetic and its KVS timings are estimated from the app's own logs on a 15-record install, so they are a lower bound.
- The re-decide reminder (ALREADY_DECIDED) can fire on a single weak shared term, for example the word "output" matching a text-to-speech decision. That is why it reminds and does not block: confirm the plan complies and continue.

## Development

```
npm test          # unit tests, plus test_claims: README numbers must match eval/
npm run bench     # scale benchmark, writes eval/bench-results.json and eval/BENCHMARK.md
npm run eval:blind  # the blind set (spent: run once, see eval/HOLDOUT_LOG.md)
npm run gen:sample  # mirror seed/decisions into src/sample/
npm run eval      # dev + holdout, writes eval/RESULTS.md, fails if dev precision < 0.9
npm run eval:dev  # dev only, for tuning
```

```
cd forge-app
forge lint
forge deploy --non-interactive -e production
forge install --non-interactive --site <site>.atlassian.net --product jira --environment production
forge install --non-interactive --site <site>.atlassian.net --product confluence --environment production
node ../scripts/seed.js    # optional: demo decisions and Jira tickets (needs .env, see .env.example)
```

Decision pages need the label `decision` and the template below. For other sites, create an installation link in the
developer console under Distribution.
