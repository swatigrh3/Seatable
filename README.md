# Seatable

**Travel together. Sit better.**

Seatable is a bus and train passenger seat-exchange project. It provides a
React/FastAPI/SQLite foundation for managing passenger profiles, preferences
and exchange workflows. It is not connected to transport operators.

## Current implementation status

Implemented: account registration and sign-in, Argon2id password hashing,
HTTP-only sessions, CSRF protection, account-owned passenger profiles,
preferences, interactive bus and train seat maps, notifications,
database-backed matching, request creation, rejection, cancellation,
transactional seat locks, conflict resolution, sender-confirmed atomic
assignment swaps, exchange history, and responsive React pages with
loading/error/success states.
The optional demo mode retains the fictional passenger switcher and demo reset.
Private seat-map responses preserve occupancy while hiding another account's
passenger identity and preferences.

The dedicated `/seat-exchange` page supports mutual matching, requests,
acceptance/rejection, conflict rejection, cancellation, and final sender-only
confirmation. Acceptance locks both seats and passengers; assignments change
only in the confirmation transaction. See the
[matching implementation](./docs/matching-algorithm.md) and
[seat-locking implementation](./docs/seat-locking.md).

## Requirements

- Node.js 20.19+ or 22.12+
- Python 3.10+

## Start locally

In PowerShell, from the project root (dependencies are already present in the
workspace; install only if setting it up elsewhere):

```powershell
.\.venv\Scripts\python.exe -m uvicorn backend.main:app --reload
```

In another terminal:

```powershell
Set-Location frontend
npm run dev
```

Open `http://localhost:5173`; create an account or sign in. API documentation
is at `http://localhost:8000/docs`. The database is created at
`backend\seatable.db`. Set `SEATABLE_DATABASE_PATH` to use another path.

Normal mode is the default (`SEATABLE_DEMO_MODE=false`). To run the anonymous
fictional-data demo in PowerShell, set `$env:SEATABLE_DEMO_MODE = "true"` before
starting Uvicorn. Set `SEATABLE_SESSION_COOKIE_SECURE=true` when serving over
HTTPS; keep it false only for local HTTP development. `SEATABLE_ALLOWED_ORIGINS`
must list the frontend origin when it differs from `http://localhost:5173`.
For an isolated frontend/API pair, set `SEATABLE_API_PROXY` before starting
Vite; its default target is `http://localhost:8000`.
Startup applies additive schema migrations and preserves existing database
rows; demo reset is disabled when account records exist.

## Tests and build

```powershell
.\.venv\Scripts\python.exe -m pytest backend\tests -q
cd frontend
npm run lint
npm run build
```

## Demo passengers

The seeded fictional bus journey has Passenger A (seat 24, aisle), Passenger B
(seat 28, aisle), and Passenger C (seat 25, window). A and B prefer window;
C prefers aisle. A separate train journey demonstrates coach and berth
layouts. The bus journey is seeded three days ahead and the train journey five
days ahead when the database is first initialized.

## Architecture and guides

- [Architecture](./docs/architecture.md)
- [Database schema](./docs/database-schema.md)
- [API reference](./docs/api-reference.md)
- [Student implementation guide](./docs/student-implementation-guide.md)
- [Demo guide](./docs/demo-guide.md)

## Limitations and future scope

The sample passenger picker is not authentication. Account passwords are
hashed, session tokens are stored only as SHA-256 hashes, and write requests
use a session-bound CSRF token. Seat maps expose occupied status but hide other
accounts' passenger names and preferences. Seatable has no operator
integrations, PNR, payments or medical data. Partial-route allocation, group
exchanges, three-way exchanges, operator integration, offline use,
localization and QR receipts remain future work.
