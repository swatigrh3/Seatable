from pathlib import Path
import sqlite3
import uuid

from ..database import transaction
from ..seed import utc_now
from .matching import find_matches_in_connection


class ExchangeActionError(Exception):
    def __init__(self, status_code: int, detail: str):
        super().__init__(detail)
        self.status_code = status_code
        self.detail = detail


def _record_activity(
    db: sqlite3.Connection,
    request_id: str,
    action: str,
    details: str,
    now: str,
) -> None:
    db.execute(
        """INSERT INTO activity_logs (id, request_id, action, details, timestamp)
           VALUES (?, ?, ?, ?, ?)""",
        (str(uuid.uuid4()), request_id, action, details, now),
    )


def _notify(
    db: sqlite3.Connection,
    passenger_id: str,
    message: str,
    event_type: str,
    now: str,
) -> None:
    db.execute(
        """INSERT INTO notifications
           (id, passenger_id, message, event_type, is_read, created_at)
           VALUES (?, ?, ?, ?, 0, ?)""",
        (str(uuid.uuid4()), passenger_id, message, event_type, now),
    )


def _get_request(db: sqlite3.Connection, request_id: str) -> sqlite3.Row:
    row = db.execute(
        "SELECT * FROM exchange_requests WHERE id = ?",
        (request_id,),
    ).fetchone()
    if row is None:
        raise ExchangeActionError(404, "Exchange request not found.")
    return row


def _reject_competing_requests(
    db: sqlite3.Connection,
    request: sqlite3.Row,
    now: str,
) -> list[str]:
    conflicting = db.execute(
        """SELECT id, sender_id, receiver_id FROM exchange_requests
           WHERE journey_id = ? AND status = 'pending' AND id <> ?
             AND (
                 offered_seat_id IN (?, ?)
                 OR requested_seat_id IN (?, ?)
                 OR sender_id IN (?, ?)
                 OR receiver_id IN (?, ?)
             )""",
        (
            request["journey_id"],
            request["id"],
            request["offered_seat_id"],
            request["requested_seat_id"],
            request["offered_seat_id"],
            request["requested_seat_id"],
            request["sender_id"],
            request["receiver_id"],
            request["sender_id"],
            request["receiver_id"],
        ),
    ).fetchall()
    reason = "Unavailable because a participant or seat is locked by another accepted exchange."
    for competing in conflicting:
        db.execute(
            """UPDATE exchange_requests
               SET status = 'rejected', rejection_reason = ?, updated_at = ?
               WHERE id = ? AND status = 'pending'""",
            (reason, now, competing["id"]),
        )
        _record_activity(db, competing["id"], "rejected", reason, now)
        _notify(
            db,
            competing["sender_id"],
            "Your seat exchange request is unavailable because one of its seats or passengers is now locked.",
            "request_unavailable",
            now,
        )
        _notify(
            db,
            competing["receiver_id"],
            "A seat exchange request involving your journey is unavailable because a seat or passenger is now locked.",
            "request_unavailable",
            now,
        )
    return [row["id"] for row in conflicting]


def accept_request(
    request_id: str,
    passenger_id: str,
    database_path: Path,
) -> dict[str, object]:
    now = utc_now()
    with transaction(database_path) as db:
        request = _get_request(db, request_id)
        if request["receiver_id"] != passenger_id:
            raise ExchangeActionError(
                403, "Only the receiving passenger can accept this request."
            )
        if request["status"] != "pending":
            raise ExchangeActionError(
                409,
                f"This request is {request['status']} and can no longer be accepted.",
            )

        eligible_match = next(
            (
                match
                for match in find_matches_in_connection(
                    db, request["sender_id"], exclude_request_id=request_id
                )
                if match["journey_id"] == request["journey_id"]
                and match["passenger_id"] == request["receiver_id"]
                and match["seat_id"] == request["requested_seat_id"]
                and match["offered_seat_id"] == request["offered_seat_id"]
            ),
            None,
        )
        if eligible_match is None:
            raise ExchangeActionError(
                409,
                "The passengers or seats are no longer eligible for this exchange.",
            )

        seat_conflict = db.execute(
            """SELECT seat_id FROM seat_locks
               WHERE seat_id IN (?, ?) LIMIT 1""",
            (request["offered_seat_id"], request["requested_seat_id"]),
        ).fetchone()
        passenger_conflict = db.execute(
            """SELECT passenger_id FROM passenger_exchange_locks
               WHERE journey_id = ? AND passenger_id IN (?, ?) LIMIT 1""",
            (
                request["journey_id"],
                request["sender_id"],
                request["receiver_id"],
            ),
        ).fetchone()
        if seat_conflict or passenger_conflict:
            raise ExchangeActionError(
                409, "A seat or passenger in this exchange is already locked."
            )

        sender_assignment = db.execute(
            """SELECT id, seat_id FROM assignments
               WHERE passenger_id = ? AND journey_id = ?""",
            (request["sender_id"], request["journey_id"]),
        ).fetchone()
        receiver_assignment = db.execute(
            """SELECT id, seat_id FROM assignments
               WHERE passenger_id = ? AND journey_id = ?""",
            (request["receiver_id"], request["journey_id"]),
        ).fetchone()
        if (
            sender_assignment is None
            or receiver_assignment is None
            or sender_assignment["seat_id"] != request["offered_seat_id"]
            or receiver_assignment["seat_id"] != request["requested_seat_id"]
        ):
            raise ExchangeActionError(
                409, "A passenger's seat assignment changed after this request was sent."
            )

        db.execute(
            """INSERT INTO seat_locks (seat_id, request_id, created_at)
               VALUES (?, ?, ?), (?, ?, ?)""",
            (
                request["offered_seat_id"],
                request_id,
                now,
                request["requested_seat_id"],
                request_id,
                now,
            ),
        )
        db.execute(
            """INSERT INTO passenger_exchange_locks
               (passenger_id, journey_id, request_id)
               VALUES (?, ?, ?), (?, ?, ?)""",
            (
                request["sender_id"],
                request["journey_id"],
                request_id,
                request["receiver_id"],
                request["journey_id"],
                request_id,
            ),
        )
        db.execute(
            """UPDATE exchange_requests SET status = 'accepted', updated_at = ?
               WHERE id = ? AND status = 'pending'""",
            (now, request_id),
        )
        rejected_ids = _reject_competing_requests(db, request, now)
        _record_activity(db, request_id, "accepted", "Both seats and passengers locked.", now)
        _notify(
            db,
            request["sender_id"],
            "Your seat exchange request was accepted. Both seats are temporarily locked; confirm the exchange to update tickets.",
            "request_accepted",
            now,
        )
        _notify(
            db,
            request["receiver_id"],
            "You accepted a seat exchange request. Both seats are temporarily locked pending sender confirmation.",
            "request_accepted",
            now,
        )
        return {
            "id": request_id,
            "status": "accepted",
            "locked_seat_ids": [
                request["offered_seat_id"],
                request["requested_seat_id"],
            ],
            "rejected_request_ids": rejected_ids,
        }


def confirm_exchange(
    request_id: str,
    passenger_id: str,
    database_path: Path,
) -> dict[str, object]:
    now = utc_now()
    with transaction(database_path) as db:
        request = _get_request(db, request_id)
        if request["sender_id"] != passenger_id:
            raise ExchangeActionError(
                403, "Only the original requesting passenger can confirm this exchange."
            )
        if request["status"] == "completed":
            return {"id": request_id, "status": "completed", "already_completed": True}
        if request["status"] != "accepted":
            raise ExchangeActionError(
                409, f"This request is {request['status']} and cannot be confirmed."
            )

        locks = db.execute(
            """SELECT seat_id FROM seat_locks
               WHERE request_id = ? ORDER BY seat_id""",
            (request_id,),
        ).fetchall()
        passenger_locks = db.execute(
            """SELECT passenger_id FROM passenger_exchange_locks
               WHERE request_id = ? AND journey_id = ?""",
            (request_id, request["journey_id"]),
        ).fetchall()
        if (
            {row["seat_id"] for row in locks}
            != {request["offered_seat_id"], request["requested_seat_id"]}
            or {row["passenger_id"] for row in passenger_locks}
            != {request["sender_id"], request["receiver_id"]}
        ):
            raise ExchangeActionError(
                409, "The exchange locks are incomplete or no longer belong to this request."
            )

        sender = db.execute(
            """SELECT id, seat_id, boarding_stop_id, destination_stop_id
               FROM assignments WHERE passenger_id = ? AND journey_id = ?""",
            (request["sender_id"], request["journey_id"]),
        ).fetchone()
        receiver = db.execute(
            """SELECT id, seat_id, boarding_stop_id, destination_stop_id
               FROM assignments WHERE passenger_id = ? AND journey_id = ?""",
            (request["receiver_id"], request["journey_id"]),
        ).fetchone()
        if (
            sender is None
            or receiver is None
            or sender["seat_id"] != request["offered_seat_id"]
            or receiver["seat_id"] != request["requested_seat_id"]
        ):
            raise ExchangeActionError(
                409, "A passenger's assignment changed before final confirmation."
            )

        db.execute("DELETE FROM assignments WHERE id = ?", (sender["id"],))
        db.execute(
            "UPDATE assignments SET seat_id = ? WHERE id = ?",
            (request["offered_seat_id"], receiver["id"]),
        )
        db.execute(
            """INSERT INTO assignments
               (id, passenger_id, journey_id, seat_id,
                boarding_stop_id, destination_stop_id)
               VALUES (?, ?, ?, ?, ?, ?)""",
            (
                sender["id"],
                request["sender_id"],
                request["journey_id"],
                request["requested_seat_id"],
                sender["boarding_stop_id"],
                sender["destination_stop_id"],
            ),
        )

        assignments = db.execute(
            """SELECT passenger_id, seat_id FROM assignments
               WHERE journey_id = ? AND passenger_id IN (?, ?)""",
            (request["journey_id"], request["sender_id"], request["receiver_id"]),
        ).fetchall()
        if len(assignments) != 2 or len({row["seat_id"] for row in assignments}) != 2:
            raise ExchangeActionError(
                409, "The exchange did not produce two distinct seat assignments."
            )

        db.execute(
            """UPDATE exchange_requests SET status = 'completed', updated_at = ?
               WHERE id = ? AND status = 'accepted'""",
            (now, request_id),
        )
        db.execute("DELETE FROM seat_locks WHERE request_id = ?", (request_id,))
        db.execute(
            "DELETE FROM passenger_exchange_locks WHERE request_id = ?",
            (request_id,),
        )
        _record_activity(
            db,
            request_id,
            "completed",
            "Seat assignments exchanged after sender confirmation.",
            now,
        )
        _notify(
            db,
            request["sender_id"],
            "Your seat exchange is confirmed. Your ticket now shows the exchanged seat.",
            "exchange_completed",
            now,
        )
        _notify(
            db,
            request["receiver_id"],
            "The seat exchange is confirmed. Your ticket now shows the exchanged seat.",
            "exchange_completed",
            now,
        )
        return {
            "id": request_id,
            "status": "completed",
            "assignments": {row["passenger_id"]: row["seat_id"] for row in assignments},
        }


def cancel_exchange(
    request_id: str,
    passenger_id: str,
    database_path: Path,
) -> dict[str, object]:
    now = utc_now()
    with transaction(database_path) as db:
        request = _get_request(db, request_id)
        if passenger_id not in (request["sender_id"], request["receiver_id"]):
            raise ExchangeActionError(
                403, "Only a request participant can cancel this exchange."
            )
        if request["status"] not in ("pending", "accepted"):
            raise ExchangeActionError(
                409, f"This request is {request['status']} and can no longer be cancelled."
            )

        original_status = request["status"]
        db.execute(
            """UPDATE exchange_requests SET status = 'cancelled', updated_at = ?
               WHERE id = ? AND status IN ('pending', 'accepted')""",
            (now, request_id),
        )
        db.execute("DELETE FROM seat_locks WHERE request_id = ?", (request_id,))
        db.execute(
            "DELETE FROM passenger_exchange_locks WHERE request_id = ?",
            (request_id,),
        )
        _record_activity(
            db,
            request_id,
            "cancelled",
            f"{original_status.capitalize()} exchange cancelled; original seats retained.",
            now,
        )
        other_passenger = (
            request["receiver_id"]
            if passenger_id == request["sender_id"]
            else request["sender_id"]
        )
        _notify(
            db,
            other_passenger,
            "A seat exchange was cancelled. The original seat assignments remain unchanged.",
            "request_cancelled",
            now,
        )
        return {"id": request_id, "status": "cancelled"}
