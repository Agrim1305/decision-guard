Title: DEC-3: Primary database
Status: ACTIVE
Owner: Sam T.
Date: 2026-09-02
Component: Storage
Scope: transactional user and meeting data
Excludes: analytics, event logs, caching
Aliases: database, Postgres, PostgreSQL
Chosen: PostgreSQL on Supabase
Rejected options:
- MongoDB (weak relational consistency for meetings, users and permissions)
- Firestore (vendor lock-in and limited queries)
Context: Meetings, participants and permissions are highly relational. Row level security in Postgres also covers our consent rules.
