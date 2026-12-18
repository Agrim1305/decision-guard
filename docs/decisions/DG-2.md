Title: DEC-102: Alert tuning
Status: ACTIVE
Owner: Agrim Sharma
Date: 2026-12-18
Component: Matcher
Scope: when Decision Guard raises an alert
Aliases: precision, recall, thresholds, alert fatigue
Chosen: Precision first, uncertain matches shown quietly as RELATED
Rejected options:
- Recall first (noisy alerts get ignored, then the tool gets uninstalled)
Context: A guard people trust has to be quiet unless it's confident. CI fails if dev alert precision drops below 0.9.
