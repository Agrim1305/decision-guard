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
