from fastapi.testclient import TestClient

from backend.main import create_app


def make_client(tmp_path):
    app = create_app(tmp_path / "test.sqlite3", demo_mode=True)
    return TestClient(app)


def register_account(client, email, password="a-secure-sample-password"):
    response = client.post(
        "/api/auth/register",
        json={"full_name": "Sample Account", "email": email, "password": password},
    )
    return response, response.json().get("csrf_token", "")


def test_authentication_uses_argon2_sessions_csrf_and_rate_limits(tmp_path):
    app = create_app(tmp_path / "accounts.sqlite3", demo_mode=False)
    with TestClient(app) as client:
        protected = client.get("/api/journeys")
        registration, csrf_token = register_account(client, "Person@Example.com")
        me = client.get("/api/auth/me")
        cookie = client.cookies.get("seatable_session")
        from backend.database import connection

        with connection(app.state.database_path) as db:
            stored_session_hash = db.execute(
                "SELECT token_hash FROM auth_sessions"
            ).fetchone()["token_hash"]
        cookie_header = registration.headers["set-cookie"].lower()
        duplicate = client.post(
            "/api/auth/register",
            json={
                "full_name": "Duplicate",
                "email": "person@example.com",
                "password": "another-secure-password",
            },
        )
        invalid_login = client.post(
            "/api/auth/login",
            json={"email": "PERSON@example.com", "password": "incorrect-password"},
        )
        csrf_blocked_logout = client.post("/api/auth/logout")
        logout = client.post(
            "/api/auth/logout",
            headers={"X-CSRF-Token": csrf_token},
        )
        after_logout = client.get("/api/auth/me")
        demo_endpoint = client.get("/api/passengers/demo")

    assert protected.status_code == 401
    assert registration.status_code == 201
    assert set(registration.json()) == {"id", "email", "full_name", "csrf_token"}
    assert registration.json()["email"] == "person@example.com"
    assert me.status_code == 200
    assert cookie and "httponly" in cookie_header and "samesite=lax" in cookie_header
    assert stored_session_hash != cookie
    assert len(stored_session_hash) == 64
    assert duplicate.status_code == 409
    assert invalid_login.status_code == 401
    assert csrf_blocked_logout.status_code == 403
    assert logout.status_code == 200
    assert after_logout.status_code == 401
    assert demo_endpoint.status_code == 404

    with connection(app.state.database_path) as db:
        user = db.execute(
            "SELECT password_hash FROM users WHERE email = ?",
            ("person@example.com",),
        ).fetchone()
        session_count = db.execute("SELECT COUNT(*) FROM auth_sessions").fetchone()[0]
    assert user["password_hash"].startswith("$argon2id$")
    assert user["password_hash"] != "a-secure-sample-password"
    assert session_count == 0


def test_legacy_csrf_hash_schema_is_migrated_without_dropping_sessions(tmp_path):
    from datetime import datetime, timedelta, timezone
    import hashlib
    import sqlite3

    from backend.database import connection, initialize_database
    from backend.services.authentication import hash_password

    database_path = tmp_path / "legacy-auth.sqlite3"
    session_token = "existing-session-token"
    old_csrf_token = "old-session-csrf-token"
    now = datetime.now(timezone.utc)
    with sqlite3.connect(database_path) as db:
        db.executescript(
            """CREATE TABLE users (
                   id TEXT PRIMARY KEY,
                   email TEXT NOT NULL UNIQUE COLLATE NOCASE,
                   full_name TEXT NOT NULL,
                   password_hash TEXT NOT NULL,
                   created_at TEXT NOT NULL
               );
               CREATE TABLE auth_sessions (
                   token_hash TEXT PRIMARY KEY,
                   user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                   csrf_token_hash TEXT NOT NULL,
                   created_at TEXT NOT NULL,
                   expires_at TEXT NOT NULL,
                   last_seen_at TEXT NOT NULL
               );"""
        )
        db.execute(
            """INSERT INTO users (id, email, full_name, password_hash, created_at)
               VALUES (?, ?, ?, ?, ?)""",
            (
                "legacy-user",
                "legacy@example.com",
                "Legacy User",
                hash_password("legacy-secure-password"),
                now.isoformat(),
            ),
        )
        db.execute(
            """INSERT INTO auth_sessions
               (token_hash, user_id, csrf_token_hash, created_at, expires_at, last_seen_at)
               VALUES (?, ?, ?, ?, ?, ?)""",
            (
                hashlib.sha256(session_token.encode()).hexdigest(),
                "legacy-user",
                hashlib.sha256(old_csrf_token.encode()).hexdigest(),
                now.isoformat(),
                (now + timedelta(days=1)).isoformat(),
                now.isoformat(),
            ),
        )
        try:
            db.execute(
                """INSERT INTO auth_sessions
                   (token_hash, user_id, csrf_token, created_at, expires_at, last_seen_at)
                   VALUES (?, ?, ?, ?, ?, ?)""",
                ("failed-token", "legacy-user", "csrf-token", now.isoformat(), now.isoformat(), now.isoformat()),
            )
        except sqlite3.OperationalError as error:
            assert str(error) == "table auth_sessions has no column named csrf_token"
        else:
            raise AssertionError("The legacy schema should reject the old registration insert.")

    initialize_database(database_path)
    with connection(database_path) as db:
        migrated_session = db.execute(
            """SELECT token_hash, csrf_token, csrf_token_hash
               FROM auth_sessions WHERE user_id = ?""",
            ("legacy-user",),
        ).fetchone()

    assert migrated_session is not None
    assert migrated_session["token_hash"] == hashlib.sha256(session_token.encode()).hexdigest()
    assert migrated_session["csrf_token"]
    assert migrated_session["csrf_token_hash"] == hashlib.sha256(
        migrated_session["csrf_token"].encode()
    ).hexdigest()

    with TestClient(create_app(database_path, demo_mode=False)) as client:
        client.cookies.set("seatable_session", session_token)
        existing_session = client.get("/api/auth/me")
        logout = client.post(
            "/api/auth/logout",
            headers={"X-CSRF-Token": existing_session.json()["csrf_token"]},
        )
        duplicate = client.post(
            "/api/auth/register",
            json={
                "full_name": "Duplicate",
                "email": "legacy@example.com",
                "password": "another-secure-password",
            },
        )
        new_account, _ = register_account(client, "new@example.com")

    assert existing_session.status_code == 200
    assert existing_session.json()["id"] == "legacy-user"
    assert logout.status_code == 200
    assert duplicate.status_code == 409
    assert new_account.status_code == 201
    with connection(database_path) as db:
        assert db.execute("SELECT COUNT(*) FROM users").fetchone()[0] == 2
        assert db.execute("SELECT COUNT(*) FROM auth_sessions").fetchone()[0] == 1


def test_authenticated_passenger_data_is_scoped_and_owned(tmp_path):
    db_path = tmp_path / "private-accounts.sqlite3"
    app = create_app(db_path, demo_mode=False)
    second_app = create_app(db_path, demo_mode=False)
    with TestClient(app) as first, TestClient(second_app) as second:
        first_registration, first_csrf = register_account(first, "first@example.com")
        second_registration, second_csrf = register_account(second, "second@example.com")
        passenger_response = first.post(
            "/api/passengers",
            headers={"X-CSRF-Token": first_csrf},
            json={
                "sample_identifier": "FIRST",
                "name": "First passenger",
                "journey_id": "journey-demo",
                "seat_id": "seat-1",
                "boarding_stop_id": "stop-central",
                "destination_stop_id": "stop-north",
                "primary_preference": "Window",
            },
        )
        passenger_id = passenger_response.json()["id"]
        first_passengers = first.get("/api/passengers/mine").json()
        second_passengers = second.get("/api/passengers/mine").json()
        stolen_profile = second.get(f"/api/passengers/{passenger_id}")
        stolen_requests = second.get(f"/api/requests/{passenger_id}")
        stolen_history = second.get(f"/api/history/{passenger_id}")
        stolen_preferences = second.put(
            f"/api/preferences/{passenger_id}",
            headers={"X-CSRF-Token": second_csrf},
            json={
                "primary_preference": "Aisle",
                "willing_to_exchange": True,
            },
        )
        seats = second.get("/api/journeys/journey-demo/seats").json()
        first_seats = first.get("/api/journeys/journey-demo/seats").json()

    assert first_registration.status_code == 201
    assert second_registration.status_code == 201
    assert passenger_response.status_code == 201
    assert [item["id"] for item in first_passengers] == [passenger_id]
    assert second_passengers == []
    assert stolen_profile.status_code == 404
    assert stolen_requests.status_code == 404
    assert stolen_history.status_code == 404
    assert stolen_preferences.status_code == 404
    seat_one = next(seat for seat in seats if seat["seat_number"] == 1)
    assert seat_one["is_occupied"] == 1
    assert seat_one["passenger_id"] is None
    assert seat_one["passenger_name"] is None
    assert seat_one["primary_preference"] is None
    own_seat_one = next(seat for seat in first_seats if seat["seat_number"] == 1)
    assert own_seat_one["passenger_id"] == passenger_id
    assert own_seat_one["passenger_name"] == "First passenger"


def test_login_attempts_are_limited_without_revealing_account_existence(tmp_path):
    app = create_app(tmp_path / "login-limit.sqlite3", demo_mode=False)
    with TestClient(app) as client:
        failures = [
            client.post(
                "/api/auth/login",
                json={"email": "missing@example.com", "password": "incorrect-password"},
            )
            for _ in range(5)
        ]
        limited = client.post(
            "/api/auth/login",
            json={"email": "missing@example.com", "password": "incorrect-password"},
        )

    assert all(response.status_code == 401 for response in failures)
    assert all(response.json()["detail"] == "Email or password is incorrect." for response in failures)
    assert limited.status_code == 429


def test_login_preserves_password_whitespace(tmp_path):
    app = create_app(tmp_path / "password-spaces.sqlite3", demo_mode=False)
    with TestClient(app) as client:
        registration, csrf_token = register_account(
            client,
            "spaces@example.com",
            "  secure password with spaces  ",
        )
        client.post("/api/auth/logout", headers={"X-CSRF-Token": csrf_token})
        trimmed_password = client.post(
            "/api/auth/login",
            json={"email": "spaces@example.com", "password": "secure password with spaces"},
        )
        exact_password = client.post(
            "/api/auth/login",
            json={"email": "spaces@example.com", "password": "  secure password with spaces  "},
        )

    assert registration.status_code == 201
    assert trimmed_password.status_code == 401
    assert exact_password.status_code == 200


def test_non_demo_reset_is_denied_without_authentication(tmp_path):
    with TestClient(create_app(tmp_path / "private-reset.sqlite3", demo_mode=False)) as client:
        response = client.post("/api/demo/reset", json={"confirm": True})

    assert response.status_code == 403


def test_demo_reset_cannot_delete_account_owned_passengers(tmp_path):
    app = create_app(tmp_path / "demo-account.sqlite3", demo_mode=True)
    with TestClient(app) as client:
        registration, csrf_token = register_account(client, "account@example.com")
        created = client.post(
            "/api/passengers",
            headers={"X-CSRF-Token": csrf_token},
            json={
                "sample_identifier": "OWNED",
                "name": "Account passenger",
                "journey_id": "journey-demo",
                "seat_id": "seat-1",
                "boarding_stop_id": "stop-central",
                "destination_stop_id": "stop-north",
                "primary_preference": "Window",
            },
        )
        reset = client.post(
            "/api/demo/reset",
            headers={"X-CSRF-Token": csrf_token},
            json={"confirm": True},
        )
        passengers = client.get("/api/passengers/mine").json()

    assert registration.status_code == 201
    assert created.status_code == 201
    assert reset.status_code == 403
    assert [item["id"] for item in passengers] == [created.json()["id"]]


def test_database_seeds_required_demo_scenario(tmp_path):
    with make_client(tmp_path) as client:
        demo_identity = client.get("/api/auth/me").json()
        passengers = client.get("/api/passengers/demo").json()
        seats = {
            seat["seat_number"]: seat
            for seat in client.get("/api/journeys/journey-demo/seats").json()
        }
        train = client.get("/api/journeys/journey-train-demo").json()
        train_seats = client.get("/api/journeys/journey-train-demo/seats").json()

    assert demo_identity == {"mode": "demo"}
    assert [(p["sample_identifier"], p["seat_number"], p["seat_type"]) for p in passengers if p["sample_identifier"] in ("A", "B", "C")] == [
        ("A", 24, "Aisle"),
        ("B", 28, "Aisle"),
        ("C", 25, "Window"),
    ]
    assert seats[24]["seat_type"] == "Aisle"
    assert seats[25]["seat_type"] == "Window"
    assert seats[28]["seat_type"] == "Aisle"
    assert seats[24]["seat_position"] == "AISLE_RIGHT"
    assert seats[25]["seat_position"] == "WINDOW_LEFT"
    assert seats[24]["is_locked"] == 0
    assert seats[24]["is_exchanged"] == 0

    assert train["transport_type"] == "Train"
    assert train["seat_count"] == 25
    assert {seat["coach"] for seat in train_seats} == {"T1", "T2"}
    assert {seat["seat_type"] for seat in train_seats} == {
        "Lower berth",
        "Middle berth",
        "Upper berth",
        "Side lower berth",
        "Side upper berth",
    }


def test_seat_map_marks_completed_exchange_seats_from_persisted_requests(tmp_path):
    from backend.database import transaction

    with make_client(tmp_path) as client:
        with transaction(client.app.state.database_path) as db:
            db.execute(
                """INSERT INTO exchange_requests
                   (id, journey_id, sender_id, receiver_id, offered_seat_id,
                    requested_seat_id, status, created_at, updated_at)
                   VALUES (?, ?, ?, ?, ?, ?, 'completed', ?, ?)""",
                (
                    "completed-demo",
                    "journey-demo",
                    "passenger-a",
                    "passenger-c",
                    "seat-24",
                    "seat-25",
                    "2026-12-26T00:00:00+00:00",
                    "2026-12-26T00:00:00+00:00",
                ),
            )
        seats = {
            seat["seat_number"]: seat
            for seat in client.get("/api/journeys/journey-demo/seats").json()
        }

    assert seats[24]["is_exchanged"] == 1
    assert seats[25]["is_exchanged"] == 1
    assert seats[28]["is_exchanged"] == 0
    assert seats[24]["passenger_id"] == "passenger-a"
    assert seats[25]["passenger_id"] == "passenger-c"


def test_registration_rejects_duplicate_seat_and_invalid_stop_order(tmp_path):
    with make_client(tmp_path) as client:
        registration = {
            "sample_identifier": "D",
            "name": "Sample D",
            "journey_id": "journey-demo",
            "seat_id": "seat-24",
            "boarding_stop_id": "stop-central",
            "destination_stop_id": "stop-north",
            "primary_preference": "Window",
        }
        duplicate = client.post("/api/passengers", json=registration)
        invalid_route = client.post(
            "/api/passengers",
            json={
                **registration,
                "sample_identifier": "E",
                "seat_id": "seat-30",
                "boarding_stop_id": "stop-north",
                "destination_stop_id": "stop-central",
            },
        )

    assert duplicate.status_code == 409
    assert "already assigned" in duplicate.json()["detail"]
    assert invalid_route.status_code == 422
    assert "must come before" in invalid_route.json()["detail"]


def test_preferences_are_persisted_and_matches_use_saved_preferences(tmp_path):
    with make_client(tmp_path) as client:
        update = client.put(
            "/api/preferences/passenger-a",
            json={
                "primary_preference": "Window",
                "secondary_preference": "Front",
                "willing_to_exchange": False,
            },
        )
        passenger = client.get("/api/passengers/passenger-a")
        matches = client.get("/api/matches/passenger-a")

    assert update.status_code == 200
    assert passenger.json()["primary_preference"] == "Window"
    assert passenger.json()["secondary_preference"] == "Front"
    assert passenger.json()["willing_to_exchange"] == 0
    assert matches.status_code == 200
    assert matches.json() == []


def test_database_survives_app_restart_and_health_reports_connection(tmp_path):
    db_path = tmp_path / "persist.sqlite3"
    first = create_app(db_path, demo_mode=True)
    with TestClient(first) as client:
        passenger_count = len(client.get("/api/passengers/demo").json())
        health = client.get("/api/health")
    with TestClient(create_app(db_path, demo_mode=True)) as restarted_client:
        after_restart = restarted_client.get("/api/passengers/demo").json()

    assert health.json() == {"status": "ok", "database": "connected"}
    assert passenger_count == 3
    assert len(after_restart) == 3


def test_registration_creates_passenger_assignment_and_preference(tmp_path):
    with make_client(tmp_path) as client:
        response = client.post(
            "/api/passengers",
            json={
                "sample_identifier": "D",
                "name": "Sample D",
                "journey_id": "journey-demo",
                "seat_id": "seat-30",
                "boarding_stop_id": "stop-central",
                "destination_stop_id": "stop-north",
                "primary_preference": "Window",
                "willing_to_exchange": True,
            },
        )
        passenger = client.get(f"/api/passengers/{response.json()['id']}")

    assert response.status_code == 201
    assert passenger.status_code == 200
    assert passenger.json()["seat_number"] == 30
    assert passenger.json()["primary_preference"] == "Window"


def test_demo_reset_requires_confirmation_and_restores_seeded_assignments(tmp_path):
    with make_client(tmp_path) as client:
        no_confirmation = client.post("/api/demo/reset", json={"confirm": False})
        reset = client.post("/api/demo/reset", json={"confirm": True})
        passengers = client.get("/api/passengers/demo").json()

    assert no_confirmation.status_code == 422
    assert reset.status_code == 200
    assert [(item["sample_identifier"], item["seat_number"]) for item in passengers] == [
        ("A", 24),
        ("B", 28),
        ("C", 25),
    ]


def test_request_creation_and_acceptance_lock_seats_without_swapping_assignments(tmp_path):
    with make_client(tmp_path) as client:
        payload = {
            "journey_id": "journey-demo",
            "sender_id": "passenger-a",
            "receiver_id": "passenger-c",
            "requested_seat_id": "seat-25",
        }
        creation = client.post("/api/requests", json=payload)
        acceptance = client.post(
            f"/api/requests/{creation.json()['id']}/accept",
            json={"passenger_id": "passenger-c"},
        )
        requests = client.get("/api/requests/passenger-a").json()
        passengers = client.get("/api/passengers/demo").json()
        seats = client.get("/api/journeys/journey-demo/seats").json()

    assert creation.status_code == 201
    assert acceptance.status_code == 200
    assert acceptance.json()["status"] == "accepted"
    assert len(acceptance.json()["locked_seat_ids"]) == 2
    assert requests[0]["status"] == "accepted"
    assert sum(seat["is_locked"] for seat in seats) == 2
    assert [(item["sample_identifier"], item["seat_number"]) for item in passengers] == [
        ("A", 24),
        ("B", 28),
        ("C", 25),
    ]


def _insert_pending_request(client, request_id="request-a-c"):
    from backend.database import transaction

    database_path = client.app.state.database_path
    with transaction(database_path) as db:
        db.execute(
            """INSERT INTO exchange_requests
               (id, journey_id, sender_id, receiver_id, offered_seat_id,
                requested_seat_id, status, created_at, updated_at)
               VALUES (?, ?, ?, ?, ?, ?, 'pending', ?, ?)""",
            (
                request_id,
                "journey-demo",
                "passenger-a",
                "passenger-c",
                "seat-24",
                "seat-25",
                "2026-12-26T00:00:00+00:00",
                "2026-12-26T00:00:00+00:00",
            ),
        )


def test_pending_request_rejection_is_authorized_and_persisted(tmp_path):
    with make_client(tmp_path) as client:
        _insert_pending_request(client)
        unauthorized = client.post(
            "/api/requests/request-a-c/reject",
            json={"passenger_id": "passenger-a"},
        )
        rejected = client.post(
            "/api/requests/request-a-c/reject",
            json={"passenger_id": "passenger-c"},
        )
        repeated = client.post(
            "/api/requests/request-a-c/reject",
            json={"passenger_id": "passenger-c"},
        )
        history = client.get("/api/history/passenger-a").json()
        activity = client.get("/api/activity/passenger-a").json()
        notifications = client.get("/api/notifications/passenger-a").json()

    assert unauthorized.status_code == 403
    assert rejected.json()["status"] == "rejected"
    assert repeated.status_code == 409
    assert history[0]["status"] == "rejected"
    assert activity[0]["action"] == "rejected"
    assert notifications[0]["event_type"] == "request_rejected"


def test_pending_request_cancellation_preserves_assignments_and_rejects_unknown_actor(tmp_path):
    with make_client(tmp_path) as client:
        _insert_pending_request(client)
        unauthorized = client.post(
            "/api/requests/request-a-c/cancel",
            json={"passenger_id": "someone-else"},
        )
        cancelled = client.post(
            "/api/requests/request-a-c/cancel",
            json={"passenger_id": "passenger-a"},
        )
        passengers = client.get("/api/passengers/demo").json()
        accepted_cancel = client.post(
            "/api/requests/request-a-c/cancel",
            json={"passenger_id": "passenger-a"},
        )

    assert unauthorized.status_code == 403
    assert cancelled.json()["status"] == "cancelled"
    assert [(item["sample_identifier"], item["seat_number"]) for item in passengers] == [
        ("A", 24),
        ("B", 28),
        ("C", 25),
    ]
    assert accepted_cancel.status_code == 409


def test_mark_all_notifications_read_only_changes_the_selected_passenger(tmp_path):
    from backend.database import transaction

    with make_client(tmp_path) as client:
        _insert_pending_request(client)
        client.post(
            "/api/requests/request-a-c/reject",
            json={"passenger_id": "passenger-c"},
        )
        response = client.post("/api/notifications/passenger-a/read-all")
        notifications = client.get("/api/notifications/passenger-a").json()
        unknown = client.post("/api/notifications/missing/read-all")

    assert response.json()["updated_count"] == 1
    assert notifications[0]["is_read"] == 1
    assert unknown.status_code == 404
