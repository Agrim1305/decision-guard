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
