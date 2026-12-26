# Architecture

```text
React + Vite (frontend/) -- Fetch /api --> FastAPI (backend/main.py)
                                             |
                                   SQLite (backend/seatable.db)
```

`backend/database.py` owns schema setup, additive migrations, foreign-key
configuration, connections, and explicit write transactions. `backend/seed.py`
always creates the shared journey/seat catalog and creates the fictional demo
passengers only when `SEATABLE_DEMO_MODE=true`. `backend/main.py` exposes REST
endpoints and keeps the incomplete matching/locking operations visibly
unavailable. Existing passenger rows are not deleted or reassigned by startup.

Accounts use Argon2id password hashes and random HTTP-only session cookies.
SQLite stores only session-token hashes; unsafe requests require a
session-bound CSRF token. Passenger profiles have a nullable `owner_user_id`
for compatibility with legacy/demo rows. Account endpoints enforce ownership;
private seat-map responses retain occupancy while hiding other accounts'
passenger identities and preferences. Demo passenger switching is available
only in sample-data mode.

The React app loads the current account before choosing between the public
landing/authentication pages and the workspace. It reads passenger, journey,
seat, request, notification, activity, and history state from the API.
`frontend/src/services/api.js` sends same-origin cookies and the CSRF header for
state-changing requests.

The authenticated workspace provides routes for the dashboard, saved journeys,
seat map, matches, requests, history, notifications, profile, settings, and
passenger onboarding. Passenger-dependent pages keep their route and show a
page-specific add-passenger state when an account has no passenger yet; they do
not redirect every menu selection to onboarding. Account settings are
read-only, while passenger preferences are updated from the profile page.

Matching and safe exchange acceptance/confirmation are intentionally deferred to
the student. Future integration must not enable those UI actions until the
service contracts and concurrency tests pass.
