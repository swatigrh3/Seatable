from pathlib import Path
import sqlite3

from ..database import connection


REQUESTER_AND_CANDIDATES_SQL = """
SELECT p.id AS passenger_id,
       p.name AS passenger_name,
       a.journey_id,
       a.seat_id,
       a.boarding_stop_id,
       a.destination_stop_id,
       j.transport_type,
       j.journey_number,
       j.travel_date,
       s.coach,
       s.seat_number,
       s.seat_type,
       s.seat_position,
       pref.primary_preference,
       pref.secondary_preference,
       pref.accessibility_preference,
       pref.willing_to_exchange
FROM assignments a
JOIN passengers p ON p.id = a.passenger_id
JOIN seats s ON s.id = a.seat_id AND s.journey_id = a.journey_id
JOIN journeys j ON j.id = a.journey_id
LEFT JOIN preferences pref
  ON pref.passenger_id = p.id AND pref.journey_id = a.journey_id
WHERE a.journey_id IN (
    SELECT journey_id FROM assignments WHERE passenger_id = ?
)
ORDER BY a.journey_id, s.coach, s.seat_number
"""


def _seat_matches_preference(
    preference: str | None,
    seat: sqlite3.Row,
    seat_rank: int,
    seat_count: int,
) -> bool:
    if not preference:
        return False
    if preference == seat["seat_type"]:
        return True
    if preference not in {"Front", "Middle", "Rear"}:
        return False

    first_third = (seat_count + 2) // 3
    second_third = (2 * seat_count + 2) // 3
    if preference == "Front":
        return seat_rank < first_third
    if preference == "Middle":
        return first_third <= seat_rank < second_third
    return seat_rank >= second_third


def find_matches(
    passenger_id: str,
    database_path: Path,
) -> list[dict[str, object]]:
    """Return eligible, explainable candidates for each assigned journey."""
    with connection(database_path) as db:
        return find_matches_in_connection(db, passenger_id)


def find_matches_in_connection(
    db: sqlite3.Connection,
    passenger_id: str,
    exclude_request_id: str | None = None,
) -> list[dict[str, object]]:
    """Evaluate matches using an existing connection, including inside transactions."""
    rows = db.execute(
        REQUESTER_AND_CANDIDATES_SQL,
        (passenger_id,),
    ).fetchall()
    if not rows:
        return []

    rows_by_journey: dict[str, list[sqlite3.Row]] = {}
    for row in rows:
        rows_by_journey.setdefault(row["journey_id"], []).append(row)

    results: list[dict[str, object]] = []
    for journey_id, journey_rows in rows_by_journey.items():
        requesters = [
            row for row in journey_rows if row["passenger_id"] == passenger_id
        ]
        candidates = [
            row for row in journey_rows if row["passenger_id"] != passenger_id
        ]
        if not requesters or not candidates:
            continue

        ordered_seats = db.execute(
            """SELECT id AS seat_id, coach, seat_number
               FROM seats WHERE journey_id = ?
               ORDER BY coach, seat_number""",
            (journey_id,),
        ).fetchall()
        seat_ranks = {
            row["seat_id"]: index for index, row in enumerate(ordered_seats)
        }
        seat_count = len(ordered_seats)

        locked_seats = {
            row["seat_id"]
            for row in db.execute(
                """SELECT sl.seat_id
                   FROM seat_locks sl
                   JOIN seats s ON s.id = sl.seat_id
                   WHERE s.journey_id = ?""",
                (journey_id,),
            ).fetchall()
        }
        locked_passengers = {
            row["passenger_id"]
            for row in db.execute(
                """SELECT passenger_id FROM passenger_exchange_locks
                   WHERE journey_id = ?""",
                (journey_id,),
            ).fetchall()
        }
        completed_passengers = {
            passenger
            for row in db.execute(
                """SELECT sender_id, receiver_id FROM exchange_requests
                   WHERE journey_id = ? AND status = 'completed'""",
                (journey_id,),
            ).fetchall()
            for passenger in (row["sender_id"], row["receiver_id"])
        }
        active_pairs = {
            (row["sender_id"], row["receiver_id"])
            for row in db.execute(
                """SELECT sender_id, receiver_id FROM exchange_requests
                   WHERE journey_id = ? AND status IN ('pending', 'accepted')
                     AND (? IS NULL OR id <> ?)""",
                (journey_id, exclude_request_id, exclude_request_id),
            ).fetchall()
        }
        active_pairs |= {(receiver, sender) for sender, receiver in active_pairs}

        for requester in requesters:
            if (
                not requester["willing_to_exchange"]
                or requester["passenger_id"] in locked_passengers
                or requester["passenger_id"] in completed_passengers
                or requester["seat_id"] in locked_seats
            ):
                continue

            for candidate in candidates:
                if (
                    not candidate["willing_to_exchange"]
                    or candidate["passenger_id"] in locked_passengers
                    or candidate["passenger_id"] in completed_passengers
                    or candidate["seat_id"] in locked_seats
                    or candidate["boarding_stop_id"]
                    != requester["boarding_stop_id"]
                    or candidate["destination_stop_id"]
                    != requester["destination_stop_id"]
                    or (passenger_id, candidate["passenger_id"]) in active_pairs
                ):
                    continue

                target_rank = seat_ranks[candidate["seat_id"]]
                offered_rank = seat_ranks[requester["seat_id"]]
                if not _seat_matches_preference(
                    requester["primary_preference"],
                    candidate,
                    target_rank,
                    seat_count,
                ) or not _seat_matches_preference(
                    candidate["primary_preference"],
                    requester,
                    offered_rank,
                    seat_count,
                ):
                    continue

                requester_accessibility = requester["accessibility_preference"]
                candidate_accessibility = candidate["accessibility_preference"]
                if requester_accessibility and not _seat_matches_preference(
                    requester_accessibility,
                    candidate,
                    target_rank,
                    seat_count,
                ):
                    continue
                if candidate_accessibility and not _seat_matches_preference(
                    candidate_accessibility,
                    requester,
                    offered_rank,
                    seat_count,
                ):
                    continue

                requester_secondary_fit = _seat_matches_preference(
                    requester["secondary_preference"],
                    candidate,
                    target_rank,
                    seat_count,
                )
                candidate_secondary_fit = _seat_matches_preference(
                    candidate["secondary_preference"],
                    requester,
                    offered_rank,
                    seat_count,
                )
                secondary_score = 5 * int(requester_secondary_fit) + 5 * int(
                    candidate_secondary_fit
                )
                score_components = {
                    "requester_preference": 40,
                    "candidate_preference": 30,
                    "journey_compatibility": 20,
                    "secondary_preferences": secondary_score,
                }
                compatibility = sum(score_components.values())
                if not 0 <= compatibility <= 100:
                    raise ValueError("Match compatibility score is outside 0-100.")

                reasons = [
                    f"Your preferred {candidate['seat_type'].lower()} seat matches seat {candidate['seat_number']}.",
                    f"Your seat matches {candidate['passenger_name']}'s preferred {requester['seat_type'].lower()} seat.",
                    "Same journey and route segment.",
                ]
                if requester_secondary_fit:
                    reasons.append("The requested seat matches your second preference.")
                if candidate_secondary_fit:
                    reasons.append(
                        "Your current seat matches the other passenger's second preference."
                    )

                results.append(
                    {
                        "passenger_id": candidate["passenger_id"],
                        "name": candidate["passenger_name"],
                        "passenger_name": candidate["passenger_name"],
                        "journey_id": journey_id,
                        "transport_type": requester["transport_type"],
                        "journey_number": requester["journey_number"],
                        "travel_date": requester["travel_date"],
                        "seat_id": candidate["seat_id"],
                        "coach": candidate["coach"],
                        "seat_number": candidate["seat_number"],
                        "seat_type": candidate["seat_type"],
                        "seat_position": candidate["seat_position"],
                        "primary_preference": candidate["primary_preference"],
                        "secondary_preference": candidate["secondary_preference"],
                        "willing_to_exchange": True,
                        "journey_compatibility": "Same journey and route segment",
                        "score_components": score_components,
                        "compatibility": compatibility,
                        "score": compatibility,
                        "category": (
                            "Strong match"
                            if compatibility >= 80
                            else "Good match"
                            if compatibility >= 60
                            else "Compatible"
                        ),
                        "reasons": reasons,
                        "available": True,
                        "offered_seat_id": requester["seat_id"],
                        "offered_coach": requester["coach"],
                        "offered_seat_number": requester["seat_number"],
                        "offered_seat_type": requester["seat_type"],
                    }
                )

    results.sort(
        key=lambda match: (
            -int(match["compatibility"]),
            str(match["journey_id"]),
            str(match["coach"]),
            int(match["seat_number"]),
            str(match["passenger_id"]),
        )
    )
    return results
