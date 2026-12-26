from concurrent.futures import ThreadPoolExecutor

from fastapi.testclient import TestClient

from backend.database import connection, transaction
from backend.main import create_app
from backend.services.matching import find_matches
from backend.services.seat_locking import ExchangeActionError, accept_request


def _seeded_database(tmp_path):
    database_path = tmp_path / "exchange.sqlite3"
    with TestClient(create_app(database_path, demo_mode=True)):
        pass
    return database_path


def test_matching_returns_mutually_compatible_seeded_passenger(tmp_path):
    database_path = _seeded_database(tmp_path)

    matches = find_matches("passenger-a", database_path)

    assert len(matches) == 1
    match = matches[0]
    assert match["passenger_id"] == "passenger-c"
    assert match["seat_id"] == "seat-25"
    assert match["seat_number"] == 25
    assert match["score_components"] == {
        "requester_preference": 40,
        "candidate_preference": 30,
        "journey_compatibility": 20,
        "secondary_preferences": 0,
    }
    assert match["compatibility"] == 90
    assert match["available"] is True
    assert match["reasons"]


def test_matching_excludes_unwilling_candidate(tmp_path):
    database_path = _seeded_database(tmp_path)
    with transaction(database_path) as db:
        db.execute(
            """UPDATE preferences SET willing_to_exchange = 0
               WHERE passenger_id = 'passenger-c'"""
        )

    assert find_matches("passenger-a", database_path) == []


def test_matching_requires_identical_route_segment(tmp_path):
    database_path = _seeded_database(tmp_path)
    with transaction(database_path) as db:
        db.execute(
            """UPDATE assignments
               SET boarding_stop_id = 'stop-riverside'
               WHERE passenger_id = 'passenger-c'"""
        )

    assert find_matches("passenger-a", database_path) == []


def test_matching_excludes_locked_and_completed_passengers(tmp_path):
    database_path = _seeded_database(tmp_path)
    now = "2026-12-26T00:00:00+00:00"
    with transaction(database_path) as db:
        db.execute(
            """INSERT INTO exchange_requests
               (id, journey_id, sender_id, receiver_id, offered_seat_id,
                requested_seat_id, status, created_at, updated_at)
               VALUES ('locked-request', 'journey-demo', 'passenger-a',
                       'passenger-c', 'seat-24', 'seat-25', 'accepted', ?, ?)""",
            (now, now),
        )
        db.execute(
            """INSERT INTO seat_locks (seat_id, request_id, created_at)
               VALUES ('seat-25', 'locked-request', ?)""",
            (now,),
        )
        db.execute(
            """INSERT INTO exchange_requests
               (id, journey_id, sender_id, receiver_id, offered_seat_id,
                requested_seat_id, status, created_at, updated_at)
               VALUES ('completed-request', 'journey-demo', 'passenger-b',
                       'passenger-c', 'seat-28', 'seat-25', 'completed', ?, ?)""",
            (now, now),
        )

    assert find_matches("passenger-a", database_path) == []


def test_matching_returns_no_results_for_passenger_without_assignments(tmp_path):
    database_path = _seeded_database(tmp_path)
    with transaction(database_path) as db:
        db.execute(
            """INSERT INTO passengers (id, sample_identifier, name, created_at)
               VALUES ('unassigned', 'U', 'Unassigned', '2026-12-26T00:00:00+00:00')"""
        )

    assert find_matches("unassigned", database_path) == []


def test_three_independent_accounts_complete_and_cancel_conflicting_exchanges(tmp_path):
    database_path = tmp_path / "independent-accounts.sqlite3"
    app = create_app(database_path, demo_mode=False)
    with TestClient(app) as account_a, TestClient(app) as account_b, TestClient(app) as account_c:
        accounts = []
        for client, suffix in (
            (account_a, "a"),
            (account_b, "b"),
            (account_c, "c"),
        ):
            response = client.post(
                "/api/auth/register",
                json={
                    "full_name": f"Test Passenger {suffix.upper()}",
                    "email": f"exchange-{suffix}@example.test",
                    "password": "test-exchange-password",
                },
            )
            assert response.status_code == 201
            accounts.append((client, response.json()["csrf_token"]))

        passenger_ids = []
        for (client, csrf_token), suffix, name, seat_number, preference in zip(
            accounts,
            ("a", "b", "c"),
            ("Test Passenger A", "Test Passenger B", "Test Passenger C"),
            (24, 28, 25),
            ("Window", "Window", "Aisle"),
        ):
            response = client.post(
                "/api/passengers",
                headers={"X-CSRF-Token": csrf_token},
                json={
                    "sample_identifier": f"TEST-{suffix.upper()}",
                    "name": name,
                    "journey_id": "journey-demo",
                    "seat_id": f"seat-{seat_number}",
                    "boarding_stop_id": "stop-central",
                    "destination_stop_id": "stop-north",
                    "primary_preference": preference,
                    "willing_to_exchange": True,
                },
            )
            assert response.status_code == 201
            passenger_ids.append(response.json()["id"])

        passenger_a, passenger_b, passenger_c = passenger_ids
        matches_a = account_a.get(f"/api/matches/{passenger_a}").json()
        matches_b = account_b.get(f"/api/matches/{passenger_b}").json()
        match_a_to_c = next(item for item in matches_a if item["passenger_id"] == passenger_c)
        match_b_to_c = next(item for item in matches_b if item["passenger_id"] == passenger_c)
        assert match_a_to_c["seat_number"] == 25
        assert match_b_to_c["seat_number"] == 25

        request_a = account_a.post(
            "/api/requests",
            headers={"X-CSRF-Token": accounts[0][1]},
            json={
                "journey_id": "journey-demo",
                "sender_id": passenger_a,
                "receiver_id": passenger_c,
                "requested_seat_id": "seat-25",
            },
        )
        request_b = account_b.post(
            "/api/requests",
            headers={"X-CSRF-Token": accounts[1][1]},
            json={
                "journey_id": "journey-demo",
                "sender_id": passenger_b,
                "receiver_id": passenger_c,
                "requested_seat_id": "seat-25",
            },
        )
        request_a_id = request_a.json()["id"]
        request_b_id = request_b.json()["id"]
        accepted = account_c.post(
            f"/api/requests/{request_a_id}/accept",
            headers={"X-CSRF-Token": accounts[2][1]},
            json={"passenger_id": passenger_c},
        )
        competing_status = next(
            item["status"]
            for item in account_b.get(f"/api/requests/{passenger_b}").json()
            if item["id"] == request_b_id
        )
        competing_acceptance = account_c.post(
            f"/api/requests/{request_b_id}/accept",
            headers={"X-CSRF-Token": accounts[2][1]},
            json={"passenger_id": passenger_c},
        )
        locked_seat_map = account_a.get("/api/journeys/journey-demo/seats").json()
        wrong_confirmer = account_c.post(
            f"/api/requests/{request_a_id}/confirm",
            headers={"X-CSRF-Token": accounts[2][1]},
            json={"passenger_id": passenger_c},
        )
        cancelled = account_c.post(
            f"/api/requests/{request_a_id}/cancel",
            headers={"X-CSRF-Token": accounts[2][1]},
            json={"passenger_id": passenger_c},
        )
        cancelled_assignments = {
            item["id"]: item["seat_number"]
            for client, _ in accounts
            for item in client.get("/api/passengers/mine").json()
        }
        new_request = account_a.post(
            "/api/requests",
            headers={"X-CSRF-Token": accounts[0][1]},
            json={
                "journey_id": "journey-demo",
                "sender_id": passenger_a,
                "receiver_id": passenger_c,
                "requested_seat_id": "seat-25",
            },
        )
        new_request_id = new_request.json()["id"]
        accepted_again = account_c.post(
            f"/api/requests/{new_request_id}/accept",
            headers={"X-CSRF-Token": accounts[2][1]},
            json={"passenger_id": passenger_c},
        )
        confirmed = account_a.post(
            f"/api/requests/{new_request_id}/confirm",
            headers={"X-CSRF-Token": accounts[0][1]},
            json={"passenger_id": passenger_a},
        )
        repeated_confirmation = account_a.post(
            f"/api/requests/{new_request_id}/confirm",
            headers={"X-CSRF-Token": accounts[0][1]},
            json={"passenger_id": passenger_a},
        )
        final_assignments = {
            item["id"]: item["seat_number"]
            for client, _ in accounts
            for item in client.get("/api/passengers/mine").json()
        }
        history = account_a.get(f"/api/history/{passenger_a}").json()

    assert request_a.status_code == 201
    assert request_b.status_code == 201
    assert accepted.status_code == 200
    assert accepted.json()["status"] == "accepted"
    assert competing_status == "rejected"
    assert competing_acceptance.status_code == 409
    assert sum(bool(seat["is_locked"]) for seat in locked_seat_map) == 2
    assert wrong_confirmer.status_code == 403
    assert cancelled.json()["status"] == "cancelled"
    assert cancelled_assignments == {
        passenger_a: 24,
        passenger_b: 28,
        passenger_c: 25,
    }
    assert accepted_again.status_code == 200
    assert confirmed.status_code == 200
    assert confirmed.json()["status"] == "completed"
    assert repeated_confirmation.json()["already_completed"] is True
    assert final_assignments == {
        passenger_a: 25,
        passenger_b: 28,
        passenger_c: 24,
    }
    assert history[0]["status"] == "completed"

    with connection(database_path) as db:
        assert db.execute("SELECT COUNT(*) FROM seat_locks").fetchone()[0] == 0
        assert db.execute(
            "SELECT COUNT(*) FROM passenger_exchange_locks"
        ).fetchone()[0] == 0
        assert db.execute(
            """SELECT COUNT(*) FROM (
                   SELECT journey_id, seat_id FROM assignments
                   GROUP BY journey_id, seat_id HAVING COUNT(*) > 1
               )"""
        ).fetchone()[0] == 0


def test_only_one_concurrent_request_can_lock_the_same_receiver_seat(tmp_path):
    database_path = _seeded_database(tmp_path)
    now = "2026-12-26T00:00:00+00:00"
    with transaction(database_path) as db:
        db.executemany(
            """INSERT INTO exchange_requests
               (id, journey_id, sender_id, receiver_id, offered_seat_id,
                requested_seat_id, status, created_at, updated_at)
               VALUES (?, 'journey-demo', ?, 'passenger-c', ?, 'seat-25',
                       'pending', ?, ?)""",
            (
                ("request-a", "passenger-a", "seat-24", now, now),
                ("request-b", "passenger-b", "seat-28", now, now),
            ),
        )

    def accept(request_id):
        try:
            return accept_request(request_id, "passenger-c", database_path)["status"]
        except ExchangeActionError as error:
            return error.status_code

    with ThreadPoolExecutor(max_workers=2) as executor:
        outcomes = list(executor.map(accept, ("request-a", "request-b")))

    assert outcomes.count("accepted") == 1
    assert outcomes.count(409) == 1
    with connection(database_path) as db:
        statuses = {
            row["status"]
            for row in db.execute(
                "SELECT status FROM exchange_requests WHERE id IN ('request-a', 'request-b')"
            )
        }
        assert statuses == {"accepted", "rejected"}
        assert db.execute("SELECT COUNT(*) FROM seat_locks").fetchone()[0] == 2
        assert db.execute(
            "SELECT COUNT(*) FROM passenger_exchange_locks"
        ).fetchone()[0] == 2
