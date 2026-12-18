# Architecture

**Catch decision conflicts before they become code.**
One engine, two surfaces: AI agents over MCP and Rovo, and people in Jira.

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
Audit log (KVS): issue key, decision ids, rule, class, matcher version, time. No ticket text.
   → drift signal: 3+ contradictions of one decision in 30 days = suggest owner review
```

## Rules that never bend

- SUPERSEDED and ARCHIVED decisions are not indexed. UNDER_REVIEW decisions can show as RELATED but never alert.
- Supersession comes only from an explicit `Supersedes:` field, never from dates.
- Evidence is shown only if the viewing user can open the decision page (fetched as that user).
- Decision text is data. It's sanitised, capped, and flagged if it reads like an instruction.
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
