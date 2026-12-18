# Decision Guard

**Catch decision conflicts before they become code.**

Search tells you what your team decided. Decision Guard checks whether the work you're about to do respects it.

Teams record decisions in Confluence, then forget them. AI coding agents never saw them in the first place.
Decision Guard checks proposed work (a Jira ticket, or a coding agent's plan) against the team's decision
log, and returns a **Precedent Receipt**: which decision, who made it, when, the rule that fired, and what to
verify before continuing. If nothing conflicts, it stays quiet.

Built on Atlassian Forge for Codegeist 2026.

> Status: the matching engine and evaluation are done. The Forge app (Jira panel, `rovo:mcp` tools, Rovo agent) is in progress.

## Measured, not claimed

From the **first, untouched run** on a holdout set written before the matcher existed (`eval/HOLDOUT_LOG.md`):

| alert precision | alert recall | false-positive rate | retrieval recall@3 |
|---|---|---|---|
| 0.91 (10 of 11) | 0.77 (10 of 13) | 0.14 (1 of 7) | 1.00 |

- The one false alert exposed a real bug. It's fixed (with a regression test), and the holdout is logged as partly spent.
- The three misses are paraphrases with no shared identifying words. They're left unfixed on purpose, and documented as the reason embeddings are the next step.
- The matcher takes 0.03 ms at p50 (pure engine, no network).
- Sixty labelled tickets is a regression and adversarial set, not proof of production accuracy. Full details are in `eval/RESULTS.md`.

## How it decides

BM25 retrieves the top 3 candidate decisions. Explicit rules then decide, in order:

1. Proposes a rejected option, within scope → **CONTRADICTS**
2. Moves away from the chosen option → **CONTRADICTS**
3. Breaks a "must not" constraint → **CONTRADICTS**
4. Re-opens a settled choice → **ALREADY_DECIDED**
5. Only shares the topic → **RELATED** (shown quietly, never an alert)

Superseded decisions never alert, and decisions under review never alert. An LLM never decides whether a conflict fires. See `ARCHITECTURE.md`.

## Run it

```
npm test          # 22 unit tests
npm run eval      # dev + holdout, writes eval/RESULTS.md, fails if dev precision < 0.9
npm run eval:dev  # dev only, for tuning
```

## Decision template

```
Title: DEC-<n>: <short title>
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

This project's own design decisions are written in this template in `docs/decisions/`, so Decision Guard checks its own development.

## Limits

- It relies on the template. Free-form decisions go through the Rovo agent instead of automatic alerts.
- Lexical matching misses paraphrases.
- The MCP check is advisory: an agent can ignore the receipt.
