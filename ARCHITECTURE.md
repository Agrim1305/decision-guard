# Architecture

**Catch decision conflicts before they become code.**
One engine, three surfaces: Jira, Rovo and MCP.

## Request flow

```
Confluence page labelled "decision"
   │  page created/updated event (Forge trigger)
   ▼
Indexer ── parse (src/matcher/parse.js) ── malformed? → store status + reason, never alert
   │  idempotency key: pageId + version; older versions ignored
   ▼
Forge storage (KVS): parsed decisions + index status per page
   │
   ▼
Engine (src/matcher/engine.js, pure, no Forge imports)
   1. normalise: lowercase, phrases → tokens, light stemming, synonyms
   2. retrieve: BM25 over weighted decision fields → top 3 candidates
   3. classify each candidate with explicit rules, in order:
        rejected option proposed (in scope, named specifically) → CONTRADICTS
        chosen option being moved away from                     → CONTRADICTS
        "must not" constraint broken                            → CONTRADICTS
        settled choice being re-opened (top candidate only)     → ALREADY_DECIDED
        topic overlap only                                      → RELATED (quiet)
        nothing                                                 → NO_MATCH
   4. build a Precedent Receipt: class, decision, owner, date, link,
      the rule that fired, matched terms, evidence, what to verify
   ▼
Surfaces (all call the same engine)
   • rovo:mcp tools check_change / search_decisions → coding agents (any MCP-compatible agent, Rovo Dev)
   • rovo:agent actions → Rovo chat
   • Jira issue panel → people
   ▼
Audit log (KVS): issue key, decision ids, rule, class, rejected option name, matcher version, time. No ticket text.
   → drift signals: see below
```

## Rules that never bend

- SUPERSEDED and ARCHIVED decisions are not indexed. UNDER_REVIEW decisions can show as RELATED but never alert.
- A decision is retired only when its own page has Status SUPERSEDED or ARCHIVED, never by date. The `Supersedes:` field is recorded but does not retire the old page yet.
- Evidence is shown only if the viewing user can open the decision page (fetched as that user). This relies on unique decision IDs ([security](docs/SECURITY.md)).
- Decision text is data. A receipt's title, chosen option and evidence are cleaned and capped, and evidence that reads like an instruction is flagged. Not every field gets this treatment.
- The LLM (Rovo) explains and answers questions. It never decides whether something conflicts.

## Why these choices

See `docs/decisions/`. Those pages use the same template the product reads, and they're loaded
into Confluence, so Decision Guard checks its own development.

## Known limits

- Lexical matching misses paraphrases with no shared identifying words
  (holdout run 1: "train a custom model" vs "fine-tuning our own model"). Embeddings are the next step;
  retrieval is separate from the rules, so they can be swapped in without rewriting classification.
- Depends on the decision template. Free-form decisions are handled by asking the Rovo agent, not by automatic alerts.
- The MCP check is advisory. An agent can ignore the receipt; it's validation, not enforcement.

## Matching in detail

BM25 retrieves the top 3 candidate decisions. Explicit rules then decide, in order:

1. Proposes a rejected option, within scope → **CONTRADICTS**
2. Moves away from the chosen option → **CONTRADICTS**
3. Breaks a "must not" constraint → **CONTRADICTS**
4. Re-opens a settled choice → **ALREADY_DECIDED**
5. Only shares the topic → **RELATED** (shown quietly, never an alert)

Superseded decisions never alert, and decisions under review never alert. An LLM never decides whether a conflict fires. See `ARCHITECTURE.md`.

Each decision becomes a weighted BM25 document, with title, aliases and the chosen option counted more than context, and a ticket is lowercased, stripped of apostrophe suffixes, stemmed lightly, and has a few multi-word phrases and synonyms folded together ("self-hosted", "speech to text"). BM25 retrieves the top 3 candidate decisions, plus any decision whose uniquely identifying option words the ticket uses. Each candidate then goes through the rules in order: a proposed rejected option, a move away from the chosen option, a broken "must not" constraint, and, for the top candidate only, re-opening a settled choice. Direction comes from cue words: "switch", "adopt" and "add" read as moving toward something, "migrate off", "remove" and "stop using" as moving away, and "explain" or "document" mark a mention that never alerts, while "evaluate", "compare" and "alternatives" mark re-opening. A decision's `Excludes` list is its scope guard: if the ticket uses an excluded term, a rejected-option hit drops to RELATED and stays quiet (MongoDB for analytics events, for example). SUPERSEDED and ARCHIVED decisions are not indexed, because their chosen and rejected options are history and would alert against the decision that replaced them (Polly was chosen in the superseded DEC-9 and rejected in the active DEC-10); a decision is superseded only when its page says so, never by date. UNDER_REVIEW decisions are indexed so they can show as RELATED, but they never alert, since a decision the team is already reconsidering should not block work. It reads words, not meaning, so paraphrases with no shared identifying terms are missed (see [Limits](docs/EVALUATION.md#limits)).

```
Confluence page labelled "decision" ─ created/updated event ─▶ indexer (parse, never alert from a malformed page)
   ▶ Forge KVS (parsed decisions, per-page status)
   ▶ engine: normalise ▶ BM25 top 3 ▶ explicit rules ▶ Precedent Receipt
   ▶ surfaces: rovo:mcp tools (any MCP-compatible agent, Rovo Dev) · Rovo agent · Jira issue panel
   ▶ audit log (no ticket text) ▶ drift signal
```

One engine, three surfaces: the same receipt reaches Jira, Rovo and MCP.

**Drift signals.** There are two, and they use different inputs.

- **Note on the receipt.** When 3 or more distinct issues or checks have contradicted a decision in the last
  30 days, the receipt adds "This decision has been contradicted N times in 30 days. Owner review suggested."
  It comes from the audit log, one count per issue or check, with no notifications.
- **Draft replacement on the index page.** When 2 or more reviews in the last 30 days say the decision looks
  outdated, the index page offers copyable replacement text. It comes from **Mark reviewed** entries, one per
  ticket and decision. Nothing is written to Confluence.
