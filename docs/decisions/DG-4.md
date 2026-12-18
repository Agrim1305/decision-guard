Title: DEC-104: Evaluation protocol
Status: ACTIVE
Owner: Agrim Sharma
Date: 2026-12-18
Component: Evaluation
Scope: how matcher quality is measured and reported
Aliases: eval, holdout, metrics
Chosen: Frozen holdout written before the matcher, tuning on dev only, first holdout run recorded unedited
Rejected options:
- Tuning on the holdout (inflates numbers; the holdout stops meaning anything)
- Adding holdout phrases as synonyms (makes the score better without making the matcher better)
Context: Headline numbers come from the first untouched holdout run in eval/HOLDOUT_LOG.md.
