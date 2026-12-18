Title: DEC-101: Conflict detection method
Status: ACTIVE
Owner: Agrim Sharma
Date: 2026-12-18
Component: Matcher
Scope: deciding whether a ticket or proposed change conflicts with a team decision
Aliases: matcher, detection, classifier
Chosen: BM25 retrieval plus explicit rules
Rejected options:
- LLM classification (not repeatable, hard to test in CI, costs Rovo credits on every check)
- Embeddings for the first version (needs a hosted model and egress; planned as the retrieval upgrade)
Constraints:
- Must not let an LLM decide whether a conflict alert fires
Context: The decision must be explainable ("which rule fired?") and testable on every push. Retrieval is separate from the rules so embeddings can replace BM25 later.
