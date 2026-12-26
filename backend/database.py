import hashlib
import secrets
import sqlite3
from contextlib import contextmanager
from pathlib import Path
from typing import Iterator


SCHEMA = """
CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    email TEXT NOT NULL UNIQUE COLLATE NOCASE,
    full_name TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS auth_sessions (
    token_hash TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    csrf_token TEXT NOT NULL,
    csrf_token_hash TEXT NOT NULL,
    created_at TEXT NOT NULL,
    expires_at TEXT NOT NULL,
    last_seen_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS auth_login_attempts (
    id TEXT PRIMARY KEY,
    email_hash TEXT NOT NULL,
    ip_hash TEXT NOT NULL,
    attempted_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS journeys (
    id TEXT PRIMARY KEY,
    transport_type TEXT NOT NULL CHECK (transport_type IN ('Bus', 'Train')),
    journey_number TEXT NOT NULL,
    travel_date TEXT NOT NULL,
    UNIQUE (transport_type, journey_number, travel_date)
);

CREATE TABLE IF NOT EXISTS route_stops (
    id TEXT PRIMARY KEY,
    journey_id TEXT NOT NULL REFERENCES journeys(id) ON DELETE CASCADE,
    station_name TEXT NOT NULL,
    stop_order INTEGER NOT NULL CHECK (stop_order >= 0),
    UNIQUE (journey_id, stop_order),
    UNIQUE (journey_id, station_name)
);

CREATE TABLE IF NOT EXISTS passengers (
    id TEXT PRIMARY KEY,
    sample_identifier TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS seats (
    id TEXT PRIMARY KEY,
    journey_id TEXT NOT NULL REFERENCES journeys(id) ON DELETE CASCADE,
    coach TEXT NOT NULL,
    seat_number INTEGER NOT NULL CHECK (seat_number > 0),
    seat_type TEXT NOT NULL,
    seat_position TEXT NOT NULL,
    UNIQUE (journey_id, coach, seat_number)
);

CREATE TABLE IF NOT EXISTS assignments (
    id TEXT PRIMARY KEY,
    passenger_id TEXT NOT NULL REFERENCES passengers(id) ON DELETE CASCADE,
    journey_id TEXT NOT NULL REFERENCES journeys(id) ON DELETE CASCADE,
    seat_id TEXT NOT NULL REFERENCES seats(id) ON DELETE RESTRICT,
    boarding_stop_id TEXT NOT NULL REFERENCES route_stops(id),
    destination_stop_id TEXT NOT NULL REFERENCES route_stops(id),
    UNIQUE (passenger_id, journey_id),
    UNIQUE (journey_id, seat_id)
);

CREATE TABLE IF NOT EXISTS preferences (
    id TEXT PRIMARY KEY,
    passenger_id TEXT NOT NULL REFERENCES passengers(id) ON DELETE CASCADE,
    journey_id TEXT NOT NULL REFERENCES journeys(id) ON DELETE CASCADE,
    primary_preference TEXT NOT NULL,
    secondary_preference TEXT,
    accessibility_preference TEXT,
    willing_to_exchange INTEGER NOT NULL DEFAULT 1 CHECK (willing_to_exchange IN (0, 1)),
    UNIQUE (passenger_id, journey_id)
);

CREATE TABLE IF NOT EXISTS exchange_requests (
    id TEXT PRIMARY KEY,
    journey_id TEXT NOT NULL REFERENCES journeys(id),
    sender_id TEXT NOT NULL REFERENCES passengers(id),
    receiver_id TEXT NOT NULL REFERENCES passengers(id),
    offered_seat_id TEXT NOT NULL REFERENCES seats(id),
    requested_seat_id TEXT NOT NULL REFERENCES seats(id),
    status TEXT NOT NULL CHECK (
        status IN ('pending', 'accepted', 'rejected', 'completed', 'cancelled', 'expired')
    ),
    rejection_reason TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    CHECK (sender_id <> receiver_id)
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_one_active_request_per_pair
ON exchange_requests(journey_id, sender_id, receiver_id, requested_seat_id)
WHERE status IN ('pending', 'accepted');

CREATE TABLE IF NOT EXISTS seat_locks (
    seat_id TEXT PRIMARY KEY REFERENCES seats(id) ON DELETE CASCADE,
    request_id TEXT NOT NULL REFERENCES exchange_requests(id) ON DELETE CASCADE,
    created_at TEXT NOT NULL,
    expires_at TEXT
);

CREATE TABLE IF NOT EXISTS passenger_exchange_locks (
    passenger_id TEXT NOT NULL REFERENCES passengers(id) ON DELETE CASCADE,
    journey_id TEXT NOT NULL REFERENCES journeys(id) ON DELETE CASCADE,
    request_id TEXT NOT NULL REFERENCES exchange_requests(id) ON DELETE CASCADE,
    PRIMARY KEY (passenger_id, journey_id),
    UNIQUE (request_id, passenger_id)
);

CREATE TABLE IF NOT EXISTS notifications (
    id TEXT PRIMARY KEY,
    passenger_id TEXT NOT NULL REFERENCES passengers(id) ON DELETE CASCADE,
    message TEXT NOT NULL,
    event_type TEXT NOT NULL,
    is_read INTEGER NOT NULL DEFAULT 0 CHECK (is_read IN (0, 1)),
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS activity_logs (
    id TEXT PRIMARY KEY,
    request_id TEXT REFERENCES exchange_requests(id) ON DELETE SET NULL,
    action TEXT NOT NULL,
    details TEXT NOT NULL DEFAULT '',
    timestamp TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_stops_journey_order ON route_stops(journey_id, stop_order);
CREATE INDEX IF NOT EXISTS idx_seats_journey ON seats(journey_id, coach, seat_number);
CREATE INDEX IF NOT EXISTS idx_assignments_passenger ON assignments(passenger_id, journey_id);
CREATE INDEX IF NOT EXISTS idx_requests_receiver_status
ON exchange_requests(receiver_id, status, created_at);
CREATE INDEX IF NOT EXISTS idx_requests_sender_status
ON exchange_requests(sender_id, status, created_at);
CREATE INDEX IF NOT EXISTS idx_notifications_passenger_read
ON notifications(passenger_id, is_read, created_at);
CREATE INDEX IF NOT EXISTS idx_activity_request_time ON activity_logs(request_id, timestamp);
CREATE INDEX IF NOT EXISTS idx_auth_sessions_user ON auth_sessions(user_id, expires_at);
CREATE INDEX IF NOT EXISTS idx_login_attempts_email_time
ON auth_login_attempts(email_hash, attempted_at);
CREATE INDEX IF NOT EXISTS idx_login_attempts_ip_time
ON auth_login_attempts(ip_hash, attempted_at);
"""


def connect(database_path: Path) -> sqlite3.Connection:
    connection = sqlite3.connect(database_path, timeout=10)
    connection.row_factory = sqlite3.Row
    connection.execute("PRAGMA foreign_keys = ON")
    connection.execute("PRAGMA busy_timeout = 10000")
    return connection


@contextmanager
def connection(database_path: Path) -> Iterator[sqlite3.Connection]:
    db = connect(database_path)
    try:
        yield db
    finally:
        db.close()


@contextmanager
def transaction(database_path: Path) -> Iterator[sqlite3.Connection]:
    db = connect(database_path)
    try:
        db.execute("BEGIN IMMEDIATE")
        yield db
        db.commit()
    except Exception:
        db.rollback()
        raise
    finally:
        db.close()


def initialize_database(database_path: Path) -> None:
    database_path.parent.mkdir(parents=True, exist_ok=True)
    with connection(database_path) as db:
        db.executescript(SCHEMA)

    with transaction(database_path) as db:
        preference_columns = {
            row["name"] for row in db.execute("PRAGMA table_info(preferences)")
        }
        if "accessibility_preference" not in preference_columns:
            db.execute("ALTER TABLE preferences ADD COLUMN accessibility_preference TEXT")
        passenger_columns = {
            row["name"] for row in db.execute("PRAGMA table_info(passengers)")
        }
        if "owner_user_id" not in passenger_columns:
            db.execute(
                """ALTER TABLE passengers
                   ADD COLUMN owner_user_id TEXT REFERENCES users(id) ON DELETE SET NULL"""
            )
        session_columns = {
            row["name"] for row in db.execute("PRAGMA table_info(auth_sessions)")
        }
        if "csrf_token" not in session_columns:
            db.execute(
                "ALTER TABLE auth_sessions ADD COLUMN csrf_token TEXT NOT NULL DEFAULT ''"
            )
        if "csrf_token_hash" not in session_columns:
            db.execute(
                "ALTER TABLE auth_sessions ADD COLUMN csrf_token_hash TEXT NOT NULL DEFAULT ''"
            )
        for row in db.execute(
            "SELECT token_hash, csrf_token, csrf_token_hash FROM auth_sessions"
        ).fetchall():
            csrf_token = row["csrf_token"] or secrets.token_urlsafe(32)
            csrf_token_hash = hashlib.sha256(csrf_token.encode("utf-8")).hexdigest()
            if row["csrf_token"] != csrf_token or row["csrf_token_hash"] != csrf_token_hash:
                db.execute(
                    """UPDATE auth_sessions
                       SET csrf_token = ?, csrf_token_hash = ? WHERE token_hash = ?""",
                    (csrf_token, csrf_token_hash, row["token_hash"]),
                )
        db.execute(
            """CREATE INDEX IF NOT EXISTS idx_passengers_owner
               ON passengers(owner_user_id, created_at)"""
        )
