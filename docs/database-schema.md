# Database schema

SQLite schema initialization lives in `backend/database.py`; each connection
enables foreign keys and a bounded busy timeout. The shared journey/seat
catalog is seeded when missing; fictional demo passengers are seeded only
when `SEATABLE_DEMO_MODE=true`.

| Table | Purpose and integrity |
| --- | --- |
| `users` | Unique case-insensitive email, display name, Argon2id password hash and account creation time. |
| `auth_sessions` | SHA-256 hashes of the random session token and CSRF token, the CSRF token used for verification, owning user, expiry and activity timestamps. |
| `auth_login_attempts` | Hashed email and client address for a rolling sign-in attempt limit. |
| `journeys` | Transport type, journey number and travel date; unique trip identity. |
| `route_stops` | Ordered stops, unique by journey/order and journey/name. |
| `passengers` | Passenger identity, creation timestamp and nullable `owner_user_id`; legacy/demo rows remain unowned. |
| `seats` | Journey, coach, number, type and layout position; unique seat per coach. |
| `assignments` | Passenger's journey seat and route; unique passenger and seat per journey. |
| `preferences` | Per-journey exchange willingness and seat preferences. |
| `exchange_requests` | Request participants, seats, state and rejection reason. |
| `seat_locks` | One lock per seat, optionally expiring. |
| `passenger_exchange_locks` | At most one exchange reservation per passenger/journey. |
| `notifications` | Per-passenger unread/read in-app messages. |
| `activity_logs` | Timestamped exchange events. |

Timestamps written by the backend use UTC ISO-8601 values. Seat assignment
uniqueness is enforced by SQLite, not only by frontend validation.
Startup migrations add account ownership without deleting, reseeding or
reassigning existing passenger and seat records. Demo reset is unavailable
after account records exist.
