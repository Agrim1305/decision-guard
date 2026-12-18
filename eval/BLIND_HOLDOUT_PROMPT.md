# Making a truly blind holdout

The current holdout shares an author with the matcher rules. To get a blind test:

1. Open a different AI (Gemini or ChatGPT). Do NOT show it anything in `src/`.
2. Paste every file from `seed/decisions/` and then this prompt:

> You are writing test data for a tool that flags Jira tickets that conflict with a team's decisions.
> Using only the decision pages above, write 30 realistic one-line Jira ticket summaries, the way
> real engineers write them (vary the wording, use synonyms, be messy).
> Label each one CONTRADICTS (proposes a rejected option or breaks a constraint of an ACTIVE decision),
> ALREADY_DECIDED (re-opens a choice an ACTIVE decision already made), or NONE (no conflict).
> Include: 10 CONTRADICTS, 5 ALREADY_DECIDED, 15 NONE. At least 8 of the NONE tickets must share
> keywords with a decision but not conflict (mentions, out-of-scope use, implementing the chosen option).
> Remember SUPERSEDED and UNDER_REVIEW decisions can never be contradicted.
> Output only JSON: {"tickets":[{"id":"B01","summary":"...","expected":"...","decision":"DEC-n or null","tags":[]}]}

3. Save it as `eval/blind.json`, commit it on its own, then run `npm run eval:blind` once.
4. Record the result in `eval/HOLDOUT_LOG.md` without editing anything first.
