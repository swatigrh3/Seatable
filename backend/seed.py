from datetime import date, datetime, timedelta, timezone
from pathlib import Path
import sqlite3
import uuid

from .database import transaction


def utc_now() -> str:
    return datetime.now(timezone.utc).isoformat()


def seed_sample_data(database_path: Path) -> None:
    with transaction(database_path) as db:
        seed_sample_data_in_transaction(db)


def seed_sample_data_in_transaction(db: sqlite3.Connection) -> None:
    seed_journey_catalog_in_transaction(db)
    existing = db.execute(
        "SELECT 1 FROM passengers WHERE id = ?", ("passenger-a",)
    ).fetchone()
    if existing:
        return

    journey_id = "journey-demo"
    created_at = utc_now()
    passengers = [
        ("passenger-a", "Passenger A", "A", 24, "Window"),
        ("passenger-b", "Passenger B", "B", 28, "Window"),
        ("passenger-c", "Passenger C", "C", 25, "Aisle"),
    ]
    for passenger_id, name, identifier, seat_number, preference in passengers:
        db.execute(
            """INSERT INTO passengers (id, sample_identifier, name, created_at)
               VALUES (?, ?, ?, ?)""",
            (passenger_id, identifier, name, created_at),
        )
        db.execute(
            """INSERT INTO assignments
               (id, passenger_id, journey_id, seat_id, boarding_stop_id, destination_stop_id)
               VALUES (?, ?, ?, ?, ?, ?)""",
            (
                str(uuid.uuid4()),
                passenger_id,
                journey_id,
                f"seat-{seat_number}",
                "stop-central",
                "stop-north",
            ),
        )
        db.execute(
            """INSERT INTO preferences
               (id, passenger_id, journey_id, primary_preference,
                accessibility_preference, willing_to_exchange)
               VALUES (?, ?, ?, ?, NULL, 1)""",
            (str(uuid.uuid4()), passenger_id, journey_id, preference),
        )


def seed_journey_catalog(database_path: Path) -> None:
    with transaction(database_path) as db:
        seed_journey_catalog_in_transaction(db)


def seed_journey_catalog_in_transaction(db: sqlite3.Connection) -> None:
    seed_train_data_in_transaction(db)
    existing = db.execute("SELECT 1 FROM journeys WHERE id = ?", ("journey-demo",)).fetchone()
    if existing:
        return

    journey_id = "journey-demo"
    travel_date = (date.today() + timedelta(days=3)).isoformat()
    db.execute(
        """INSERT INTO journeys (id, transport_type, journey_number, travel_date)
           VALUES (?, ?, ?, ?)""",
        (journey_id, "Bus", "SB-204", travel_date),
    )

    stops = [
        ("stop-central", "Central Station"),
        ("stop-riverside", "Riverside"),
        ("stop-north", "North Terminal"),
    ]
    db.executemany(
        """INSERT INTO route_stops (id, journey_id, station_name, stop_order)
           VALUES (?, ?, ?, ?)""",
        [
            (stop_id, journey_id, name, order)
            for order, (stop_id, name) in enumerate(stops)
        ],
    )

    # Seat 24 and 28 are aisle seats; seat 25 is a window seat for the demo conflict.
    seat_types = {
        23: ("Window", "WINDOW_RIGHT"),
        24: ("Aisle", "AISLE_RIGHT"),
        25: ("Window", "WINDOW_LEFT"),
        27: ("Window", "WINDOW_RIGHT"),
        28: ("Aisle", "AISLE_RIGHT"),
    }
    seat_rows = []
    for number in range(1, 33):
        default_type = "Window" if number % 4 in (1, 0) else "Aisle"
        default_position = (
            "WINDOW_LEFT"
            if number % 4 == 1
            else "AISLE_LEFT"
            if number % 4 == 2
            else "AISLE_RIGHT"
            if number % 4 == 3
            else "WINDOW_RIGHT"
        )
        seat_type, position = seat_types.get(number, (default_type, default_position))
        seat_rows.append(
            (f"seat-{number}", journey_id, "A", number, seat_type, position)
        )
    db.executemany(
        """INSERT INTO seats
           (id, journey_id, coach, seat_number, seat_type, seat_position)
           VALUES (?, ?, ?, ?, ?, ?)""",
        seat_rows,
    )

def seed_train_data_in_transaction(db: sqlite3.Connection) -> None:
    existing_train = db.execute(
        "SELECT 1 FROM journeys WHERE id = ?", ("journey-train-demo",)
    ).fetchone()
    if existing_train:
        return
    train_id = "journey-train-demo"
    db.execute(
        """INSERT INTO journeys (id, transport_type, journey_number, travel_date)
           VALUES (?, ?, ?, ?)""",
        (train_id, "Train", "ST-417", (date.today() + timedelta(days=5)).isoformat()),
    )
    train_stops = [
        ("train-stop-central", "Central Station"),
        ("train-stop-junction", "City Junction"),
        ("train-stop-harbor", "Harbor Terminal"),
    ]
    db.executemany(
        """INSERT INTO route_stops (id, journey_id, station_name, stop_order)
           VALUES (?, ?, ?, ?)""",
        [
            (stop_id, train_id, name, order)
            for order, (stop_id, name) in enumerate(train_stops)
        ],
    )
    berth_types = [
        ("Lower berth", "BERTH_LOWER"),
        ("Middle berth", "BERTH_MIDDLE"),
        ("Upper berth", "BERTH_UPPER"),
        ("Side lower berth", "BERTH_SIDE_LOWER"),
        ("Side upper berth", "BERTH_SIDE_UPPER"),
    ]
    train_seats = []
    for number in range(1, 26):
        seat_type, position = berth_types[(number - 1) % len(berth_types)]
        coach = "T1" if number <= 15 else "T2"
        coach_seat_number = number if coach == "T1" else number - 15
        train_seats.append(
            (
                f"train-seat-{number}",
                train_id,
                coach,
                coach_seat_number,
                seat_type,
                position,
            )
        )
    db.executemany(
        """INSERT INTO seats
           (id, journey_id, coach, seat_number, seat_type, seat_position)
           VALUES (?, ?, ?, ?, ?, ?)""",
        train_seats,
    )
