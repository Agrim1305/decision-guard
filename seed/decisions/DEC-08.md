Title: DEC-8: Error monitoring
Status: ACTIVE
Owner: Chris L.
Date: 2026-09-20
Component: Observability
Scope: production error tracking
Aliases: logging, monitoring, errors, observability
Chosen: Sentry with structured JSON logs
Rejected options:
- Self-hosted ELK stack (too much operational work for the team)
- Console logging only (no alerting or search)
Context: Sentry's free tier covers our volume and gives alerting out of the box.
