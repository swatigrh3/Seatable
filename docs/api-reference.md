# API reference

Run the API at `http://localhost:8000`; interactive Swagger docs are at
`http://localhost:8000/docs`.

| Method | Path | Status |
| --- | --- | --- |
| POST | `/api/auth/register` | Implemented; creates an account and session; returns account details and CSRF token |
| POST | `/api/auth/login` | Implemented; sets an HTTP-only session cookie; limited to five failed attempts per 15 minutes per email/IP |
| GET | `/api/auth/me` | Implemented; returns current account and CSRF token, or `{"mode":"demo"}` in demo mode; 401 without a session in normal mode |
| POST | `/api/auth/logout` | Implemented; requires `X-CSRF-Token` and invalidates the current session |
| GET | `/api/health` | Implemented |
| GET | `/api/journeys` | Implemented |
| GET | `/api/journeys/{id}` | Implemented |
| GET | `/api/journeys/{id}/stops` | Implemented |
| GET | `/api/journeys/{id}/seats` | Implemented; returns persisted seat positions, assignments, locks and completed-exchange indicators |
| GET | `/api/passengers/demo` | Demo mode only; 404 in normal mode |
| GET | `/api/passengers/mine` | Implemented; returns only the authenticated account's passenger profiles |
| GET | `/api/passengers/{id}` | Implemented |
| POST | `/api/passengers` | Implemented; validates journey, stop order and unique seat |
| PUT | `/api/preferences/{id}` | Implemented |
| GET | `/api/matches/{id}` | Implemented; returns explainable eligible matches from live journey, route, preferences and lock data |
| POST | `/api/requests` | Implemented; rechecks eligibility in a transaction and derives the offered seat from the sender's assignment |
| GET | `/api/requests/{passenger_id}` | Implemented |
| POST | `/api/requests/{id}/accept` | Implemented; receiver only; locks both seats/passengers and rejects conflicting pending requests |
| POST | `/api/requests/{id}/reject` | Implemented for pending requests; receiver only |
| POST | `/api/requests/{id}/confirm` | Implemented; original sender only; atomically swaps both assignments and releases locks |
| POST | `/api/requests/{id}/cancel` | Implemented for pending or accepted requests by either participant; releases locks without changing assignments |
| GET | `/api/notifications/{passenger_id}` | Implemented |
| POST | `/api/notifications/{id}/read` | Implemented |
| POST | `/api/notifications/{passenger_id}/read-all` | Implemented |
| GET | `/api/history/{passenger_id}` | Implemented |
| GET | `/api/activity/{passenger_id}` | Implemented |
| POST | `/api/demo/reset` | Demo mode only with `{"confirm":true}`; disabled after account creation |

Errors use FastAPI's structured `{"detail": "..."}` response. Mutations validate
actor ownership and current status, returning HTTP 403/404/409 for invalid
actions. Database transactions and unique assignment constraints prevent
conflicting acceptance or duplicate final seat assignments.
The seat map's preference-fit highlight is a direct seat-type preference
comparison, not a generated exchange match.

Normal mode is the default. Authenticated APIs use the HTTP-only
`seatable_session` cookie; mutation endpoints require the matching
`X-CSRF-Token` returned by registration, login or `/api/auth/me`. Registration
and login are public. In normal mode `/api/passengers/demo` returns 404.
Seat-map endpoints disclose occupied status but omit another account's
passenger identifier, name and preferences.
