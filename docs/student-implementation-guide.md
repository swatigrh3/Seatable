# Student implementation guide

## What runs where

- `frontend/src` contains React pages and reusable view components.
- `frontend/src/services/api.js` is the only browser-to-backend fetch layer.
- `backend/main.py` validates HTTP requests and queries persistent SQLite data.
- `backend/database.py` defines normalized tables, constraints and transactions.
- `backend/services/matching.py` is the required explainable matching task.
- `backend/services/seat_locking.py` is the required atomic exchange task.
- `backend/tests` contains runnable tests for implemented behavior.

## Frontend and REST

The frontend calls relative `/api/...` URLs. Vite proxies these to the local
FastAPI server. A GET reads state; POST/PUT asks the server to validate and
change state. HTTP errors are shown instead of converted into success-shaped
fallbacks.

## SQLite and transactions

SQLite persists state in `backend/seatable.db`. Foreign keys are enabled on
every connection. Constraints prevent duplicate passenger seats within a
journey. A transaction groups related writes; `BEGIN IMMEDIATE` reserves the
SQLite writer before checks that must not race. Rollback restores all changes
when a check fails.

## Implemented core exchange workflow

The matching and locking algorithms are implemented in
`backend/services/matching.py` and `backend/services/seat_locking.py`.
`docs/matching-algorithm.md` documents eligibility and explainable scoring;
`docs/seat-locking.md` documents transactional acceptance, conflict resolution,
cancellation, and sender-only confirmation. `backend/tests/test_exchange_services.py`
exercises the three-account conflict scenario and a concurrent acceptance race.

When extending the workflow, preserve authorization checks, `BEGIN IMMEDIATE`,
lock cleanup, idempotent confirmation, and the unique assignment constraints.

### Concepts for your presentation

- **Race condition:** two requests may observe the same seat as free before
  either writes a reservation.
- **Transaction:** a group of database changes committed all together or rolled
  back all together.
- **Seat lock:** a temporary database reservation on both seats while an
  accepted exchange awaits confirmation.
- **Explainability:** return the criteria and score components so a passenger
  can understand why a match was recommended.
- **Demo session:** browser passenger switching is not secure login or
  production authorization.

## Likely judge questions

**Is this connected to an operator?** No. It uses fictional passenger and
journey records only.

**Is matching AI?** No. The planned system is a transparent rule-based score.

**How are duplicate seats prevented?** The matching and locking services
serialize acceptance with a write transaction; a database unique constraint
protects journey/seat assignment as the final integrity boundary.

**Does the current demo complete an exchange?** Yes. The requester sends a
request, the receiver accepts or rejects, either participant can cancel before
confirmation, and only the requester can confirm the final atomic swap.
