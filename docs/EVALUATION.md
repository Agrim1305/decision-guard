# Evaluation and engineering record

The full results, trade-offs, scale numbers and every known limit. The README quotes a summary; `npm test` checks every figure here and in the README against the evidence files.

## Evaluation

Two runs, each the first run of its set (`eval/HOLDOUT_LOG.md`). The blind set has been run once. `npm run eval` re-runs the holdout in CI, and those later runs are for reference only. The raw fractions are the result:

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
The rebuild is resumable: a first build of 10,000 pages takes about 2.5 hours across 50 invocations, an unchanged run fetches 0 page bodies, and one edited page fetches 1. Memory (256 MB configured) is reached at about 42,000 decisions. Everything is synthetic and linearly extrapolated; figures are rounded and checked against `eval/bench-results.json` within 20% (call and invocation counts exactly). See [eval/BENCHMARK.md](../eval/BENCHMARK.md) for the tables, the sources for each limit, and the fixes still not built.

## Decision Guard checked its own change

The coding agent runs `check_change` on its plan before editing, as `AGENTS.md` requires. Two real cases:

### 1. A true positive: the index page (DEC-103)

While adding the index page to Jira's Apps menu, the coding agent ran `check_change` on its plan, as `AGENTS.md` requires.

- **Receipt:** `review`, CONTRADICTS. Decision: [DEC-103: Showing decision evidence](decisions/DG-3.md) (owner Agrim Sharma, 2026-12-18).
  Rule `rejected-option`, matched terms "index", "show", "evidence". Evidence: *Rejected option: Show evidence from the app's own index to everyone (leaks restricted decisions).*
  Verify: check with the owner, or propose superseding DEC-103, before starting.
- **The stop:** the agent made no edits and reported the receipt. It called it a probable false positive, because the plan changed no evidence access.
- **The verdict (the owner's):** not a false positive. The index table listed every indexed page title to any viewer, which is what DEC-103 rejected, and an Apps-menu entry would make it easier to reach. DEC-103 stays; the plan changes.
- **The fix:** each viewer sees only the rows for decision pages they can open (an as-user Confluence search intersected with the index), counts stay numbers only, rows hide when that search fails, and Re-index is limited to Jira site admins. A test covers a page the viewer cannot see being left out of the table. The revised plan re-checked quiet.

The receipt is advisory, and here it caught a real gap that the agent's own reading missed.

### 2. A false positive: the "s" token fix (DEC-101)

While fixing a stray one-letter match term, the agent's plan restated the chosen option of
[DEC-101: Conflict detection method](decisions/DG-1.md) ("BM25 retrieval plus explicit rules") next to words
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

Planning the scale benchmark, the check returned ALREADY_DECIDED against [DEC-104: Evaluation protocol](decisions/DG-4.md)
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
- **Every check read the whole index, and the rebuild stalled on big sites.** Found by the scale benchmark and fixed: a cache hit now costs 2 KVS calls at any size and the rebuild resumes across invocations. Details in [eval/BENCHMARK.md](../eval/BENCHMARK.md).

## Limits

Grouped by what they affect. Each has a named next step; none is hidden.

**Matching**
- It matches words, not meaning. Paraphrases that share no identifying words are missed: 3 of 13 holdout conflicts and 7 of 15 blind conflicts. The blind misses were missing aliases ("gcp speech-to-text" for "Google", B02), constraints broken in other words (consent and retention, B08, B09), a toward-cue not on the list ("route through", B10) and re-open wording without a cue (B12, B14). Next step: embeddings for retrieval; the rules stay.
- Direction (toward or away from an option) comes from cue words, so a plan that restates the chosen option beside away-style words can raise a false `reverses-chosen` alert (self-check case 2), and `redecide` can fire on "compare" (B25) or a single weak shared term. That is why reminders never block.

**Evaluation**
- Every evaluation ticket is one line, but the Jira panel checks the summary and description together. Cue words anywhere in that text count: "document" can hide an alert, "remove" can hide one or cause a false one, and "compare" can raise a false reminder.
- The sets are small (61 labelled tickets plus 30 blind), and the holdout shares its author with the rules. The blind set is now spent and the holdout partly spent. No engine change was made after the blind run, so measuring any fix needs a new blind set.
- The scale figures are synthetic, and their storage timings are estimated from the app's own logs on a 15-record install, so they are a lower bound.

**Product**
- Decisions must follow the template; free-form notes go through the Rovo agent's drafting first.
- Alerts are advisory: a person or an agent can ignore a receipt.
- Loading the index on a cold start is estimated to break the 25 s UI limit at about 6,300 decisions; the fix (a pre-built index in chunks) is named in [eval/BENCHMARK.md](../eval/BENCHMARK.md). One site per install, no notifications.
