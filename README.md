# Decision Guard

**Decision memory for teams and their AI agents.**

**[Watch the 5-minute demo](https://youtu.be/cWsFVzMR4FQ)**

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
3. **Add your own decision:** copy the [decision template](docs/USAGE.md#decision-template) into a Confluence page and give it the label `decision`. Real decisions replace the samples automatically.
4. **Connect a coding agent over MCP:** an admin turns on `check_change` and `search_decisions` under *Apps > Sites > your site > Connected apps > Decision Guard > Enable tools*, then add the server as described in [Use it from a coding agent](docs/USAGE.md#use-it-from-a-coding-agent-mcp).
5. **Rovo agent:** needs a Rovo-enabled site, such as a Forge demo site. Ask it "Does *switch STT to self-hosted Whisper* conflict with a decision?" or "Turn this meeting note into a decision".
6. **Mark a conflict reviewed:** on an alert, choose *Mark reviewed*. Decisions challenged in the last 30 days show up under *Needs attention* on the index page. When 2 or more reviews in that time say *looks outdated*, the decision also gets a *Draft replacement* button.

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

How the matching works, rule by rule: [ARCHITECTURE.md](ARCHITECTURE.md#matching-in-detail).

## Features

- **Plain-English alerts.** Every alert opens with one sentence built from the decision's own fields, for example: "This work goes against a team decision. On 28 Aug 2026 the team chose Deepgram streaming API instead of Self-hosted Whisper (GPU cost and 2 to 3 second latency in our tests). Priya N. made this call, so check with them before starting." The Jira panel, the MCP tools and the Rovo agent share one helper, and MCP output carries it as `summary`. Sample mode says "sample decision".
- **Mark reviewed.** One stored choice per ticket and decision (still valid, approved exception, looks outdated) with who and when, shown with the Jira user component. A reviewed alert collapses to a grey line with Undo.
- **Needs attention.** The index page ranks decisions by challenges in the last 30 days, with review counts. At two or more "looks outdated" reviews in the last 30 days it offers copyable replacement text (next DEC number, `Supersedes`, Status ACTIVE). Nothing is written to Confluence. When you publish the replacement, also set the old page's Status to SUPERSEDED; `Supersedes:` alone does not retire it. Rows follow the same permission filter as the index table.
- **Turn a note into a decision.** The Rovo agent drafts the template from a note and runs the read-only `validate_decision` action, which uses the engine's own parser and lists what is missing in plain English. You publish the page yourself.

The app is read-only and shows each person only the decisions they can open in Confluence, as long as decision IDs are unique: [docs/SECURITY.md](docs/SECURITY.md).

## Results

Measured on tickets written before or apart from the rules. The figures come from the first run of each set; `npm run eval` re-runs the holdout in CI, and those later runs are for reference only ([full evaluation](docs/EVALUATION.md)):

| set | alert precision | alert recall | false-positive rate | retrieval recall@3 |
|---|---|---|---|---|
| Blind set: written by a different AI from the decision pages only, run once | 0.80 (8 of 10) | 0.53 (8 of 15) | 0.07 (1 of 15) | 1.00 |
| Holdout run 1: written by the rules' author before the matcher existed, first run, untouched | 0.91 (10 of 11) | 0.77 (10 of 13) | 0.14 (1 of 7) | 1.00 |

Precision stays high on wording the rules have not seen, because an uncertain match stays quiet instead of alerting. Recall drops, and every miss is published.

## Limits

- It matches words, not meaning, so paraphrases with no shared identifying words are missed (7 of 15 blind conflicts). Embeddings are the next step.
- Decisions follow a template; the Rovo agent drafts it from a meeting note.
- Alerts are advisory: people and agents can ignore a receipt.
- Agents should send a short, one-sentence plan; long padded plans can dilute matching.
- The evaluation used one-line tickets. In a long description, ordinary words such as "document", "remove" or "compare" can hide an alert or cause a false one.
- A cold start is estimated to hit the 25 s UI limit at about 6,300 decisions. This is extrapolated from synthetic benchmarks, not tested at that size. The chunked-index fix is designed, not built.

All limits, with the evidence for each: [docs/EVALUATION.md](docs/EVALUATION.md#limits).

## More

| Document | What is in it |
|---|---|
| [docs/USAGE.md](docs/USAGE.md) | Decision template, coding-agent (MCP) setup, sample mode, freshness |
| [docs/EVALUATION.md](docs/EVALUATION.md) | Full results, trade-offs, scale, self-checks, bugs found and fixed, all limits |
| [docs/SECURITY.md](docs/SECURITY.md) | Scopes, restricted decisions, asUser and asApp, what is stored |
| [ARCHITECTURE.md](ARCHITECTURE.md) | Components and how matching works |
| [PRIVACY.md](PRIVACY.md) | Data stored, retention, uninstall |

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
