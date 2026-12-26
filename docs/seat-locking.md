# Transactional seat locking

## Acceptance transaction

`backend/services/seat_locking.py::accept_request` runs in the shared
`transaction()` helper, which starts `BEGIN IMMEDIATE`. It verifies receiver
authority, pending status, current matching eligibility, original seat
ownership, and absence of conflicting seat/passenger locks. It inserts two
seat locks and two passenger locks, marks the chosen request accepted, and
rejects pending requests that share either participant or either seat. Activity
and notification rows are committed with the locks. An exception rolls back
the entire operation.

## Confirmation transaction

`confirm_exchange` is restricted to the original sender. It revalidates
accepted status, all four locks, and both original assignments. Within one
write transaction it deletes the sender's assignment to free the offered seat,
moves the receiver to that seat, and reinserts the sender at the requested seat.
This ordering respects both unique assignment constraints without exposing an
intermediate state outside the transaction. It verifies two distinct final
seat IDs, marks the request completed, releases locks, and writes activity and
notifications. Repeating confirmation by the sender is idempotent.

## Cancellation

`cancel_exchange` allows either participant to cancel a pending or accepted
request. For accepted requests, it releases both seat locks and passenger locks
without changing assignments. Rejected competitors stay rejected. Cancellation
after completion returns a conflict.

HTTP endpoints preserve authentication, CSRF validation, and passenger
ownership checks. `GET /api/requests/{passenger_id}` exposes current lock state;
the seat map and passenger-ticket endpoints read the updated SQLite assignments.

## Concurrency and test contract

`backend/tests/test_exchange_services.py` uses independent account sessions and
separate concurrent service calls to verify that competing requests cannot
both acquire the same receiver seat. It also verifies automatic rejection,
both locks, unchanged assignments on cancellation, sender-only confirmation,
atomic swaps, idempotence, lock cleanup, persistent history/notifications, and
the database's no-duplicate-seat invariant. The unique constraints in
`backend/database.py` remain the final integrity boundary.
