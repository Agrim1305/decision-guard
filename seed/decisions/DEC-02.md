Title: DEC-2: Authentication approach
Status: ACTIVE
Owner: Jordan K.
Date: 2026-08-30
Component: Auth
Scope: user sign-in for the web app
Aliases: authentication, login, sign-in
Chosen: Supabase Auth with magic links and Google OAuth
Rejected options:
- Custom password auth in our database (security and maintenance risk for a small team)
- Auth0 (cost above the free tier)
Constraints:
- Must not store user passwords in our own database
Context: We are a small team without a security specialist. A managed provider removes password storage from our threat model.
