# Holdout log

Every time the holdout is run on a new matcher version, the result goes here, unedited.
Once a holdout error has been looked at and fixed, that holdout is "spent" for that error:
later runs are reported for reference only. The real test of a fix is a fresh blind holdout
(see BLIND_HOLDOUT_PROMPT.md).

## Run 1: matcher 0.1.0 (first ever holdout run, untouched)

| metric | value |
|---|---|
| alerts raised | 11 |
| alert precision | 0.91 (10 of 11) |
| alert recall | 0.77 (10 of 13) |
| false-positive rate on no-conflict tickets | 0.14 (1 of 7) |
| retrieval recall@3 | 1.00 |

Error analysis:

| ticket | error | cause | action |
|---|---|---|---|
| H20 "Set up Sentry alerts for transcription failures" | false alert on DEC-1 | The rejected option "Google Speech-to-Text" was matched on "transcription" alone. That word is the decision's topic, not something that identifies the option. | **Fixed in 0.1.1** (general rule: an option needs at least one identifying term that is not just the topic). Added dev ticket D41 for this class of error. |
| H07 "Train a custom summarisation model..." | missed | Paraphrase: "train a custom model" vs "fine-tuning our own model". No shared identifying words. | Not fixed. Known limit of lexical matching. Embeddings are the planned next step. |
| H10 "Keep meeting audio forever..." | missed | Paraphrase: "forever" vs "indefinitely", and "raw" is missing. | Not fixed, same reason. |
| H11 "Start recording... skip the consent prompt" | missed | Paraphrase: "skip the consent prompt" vs "without explicit consent". | Not fixed, same reason. |

Leaving the paraphrase misses unfixed is deliberate. Adding these exact phrases as synonyms would
make the holdout look better without making the matcher better.

## Matcher 0.1.2: a change made after run 1 (not a holdout run)

Tokenizing no longer leaves a stray `s` after a possessive or contraction ("app's" gave `app` and `s`).
Apostrophe suffixes (`'s 't 'd 'm 're 've 'll`, straight or curly) are stripped before tokenizing. One-letter
terms such as C and R are kept.

- **Why:** a live receipt, not a holdout error. Decision Guard checking its own plan listed `s` as a matched term
  (DEC-103's "app's own index" against a plan that said "Jira's"). No holdout ticket was read to motivate or
  shape the change, and no holdout phrase was added anywhere.
- **Holdout results unchanged:** re-run for reference after the change, the holdout and dev numbers are identical to
  the previous run (holdout: precision 1.00 (10 of 10), recall 0.77 (10 of 13), false-positive rate 0 of 7,
  recall@3 1.00; dev: precision 1.00, recall 22 of 22, false-positive rate 0 of 19). Only the matcher version line
  and the latency figure in RESULTS.md moved.
- **Headline numbers still come from run 1** (matcher 0.1.0, above). This entry does not replace them.

## Blind run 1: matcher 0.1.2, blind set `eval/blind.json` (written by a different AI from the decision pages; first and only run)

- **Commit:** 351b27e ("eval: replace blind set (first set generated without the decision pages; never run)"). No engine code changed between that commit and this run.
- **Command:** `npm run eval:blind`, run once. The first blind set was generated without the decision pages and was never run.
- **Result (as printed, unedited):** precision 8/10 (0.80); recall 8/15 (0.53); false-positive rate 1/15 (0.07); retrieval recall@3 1.00.

| expected \ predicted | CONTRADICTS | ALREADY_DECIDED | NONE |
|---|---|---|---|
| CONTRADICTS | 6 | 0 | 4 |
| ALREADY_DECIDED | 1 | 2 | 2 |
| NONE | 0 | 1 | 14 |

| metric | value |
|---|---|
| alerts raised | 10 |
| correct alerts (right class and right decision) | 8 |
| alert precision | 0.80 |
| alert recall | 0.53 (8 of 15) |
| false-positive rate on no-conflict tickets, FP / (FP + TN) | 0.07 (1 of 15) |
| retrieval recall@3 | 1.00 |

Misses:
- **B02** "switch live stt billing over to gcp speech-to-text to save eng time": expected CONTRADICTS DEC-1, got RELATED DEC-1 (rule: retrieval; tags: rejected-option, synonym)
- **B08** "start auto-capturing call audio on join, add opt-out link in footer later": expected CONTRADICTS DEC-7, got RELATED DEC-7 (rule: retrieval; tags: constraint-violation, chatty)
- **B09** "keep raw wav files in s3 bucket forever for compliance audits": expected CONTRADICTS DEC-7, got RELATED DEC-7 (rule: retrieval; tags: constraint-violation, abbrev)
- **B10** "route spoken bot replies back through amazon polly neural voices": expected CONTRADICTS DEC-10, got RELATED DEC-10 (rule: retrieval; tags: rejected-option, synonym)
- **B12** "revisit supabase auth vs rolling our own session/login stack": expected ALREADY_DECIDED DEC-2, got RELATED DEC-2 (rule: retrieval; tags: reopen, synonym)
- **B14** "anyone up for revisiting pr reviews and branching rules on main?": expected ALREADY_DECIDED DEC-4, got RELATED DEC-4 (rule: retrieval; tags: reopen, chatty)
- **B15** "rfc: replace sentry & json logs with a different observability setup?": expected ALREADY_DECIDED DEC-8, got CONTRADICTS DEC-8 (rule: reverses-chosen; tags: reopen, abbrev)
- **B25** "compare polly legacy voice ids against wavenet in voice-bot docs": expected NONE, got ALREADY_DECIDED DEC-10 (rule: redecide; tags: superseded, synonym)


### Adjudication of blind run 1 (reviewed by the project owner, logged as such; the raw numbers above are unchanged)

- **Engine errors, label correct:** B02, B08, B09, B10, B12, B14, B25.
  - B10 does propose the rejected option (Amazon Polly). The miss is that "route ... through" is not a toward-cue, so the rejected-option rule did not fire.
- **Disputed label: B15.** The engine classes "moves away from the chosen option" as CONTRADICTS by design (`reverses-chosen`). The prompt given to the blind author did not define that case, so it labelled the ticket ALREADY_DECIDED. The alert was on the correct decision (DEC-8).
- **Secondary figure** (adjusted for the disputed label: precision 9/10, recall 9/15). The raw figures (precision 8/10, recall 8/15, false-positive rate 1/15) remain the result of record. No ticket was relabelled in `eval/blind.json`.
- **The blind set is now spent.** No engine change was made in response to it. Any tuning against these tickets would need a new blind set.
