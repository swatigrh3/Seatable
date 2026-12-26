from contextlib import asynccontextmanager
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
import hashlib
import secrets
from pathlib import Path
import sqlite3
import uuid

from fastapi import Depends, FastAPI, HTTPException, Request, Response, status
from fastapi.middleware.cors import CORSMiddleware

from .config import (
    ALLOWED_ORIGINS,
    DATABASE_PATH,
    DEMO_MODE,
    SESSION_COOKIE_NAME,
    SESSION_COOKIE_SECURE,
    SESSION_MAX_AGE_SECONDS,
)
from .database import connection, initialize_database, transaction
from .models.schemas import (
    AccountLogin,
    AccountRegistration,
    DemoReset,
    ExchangeRequestCreate,
    PassengerRegistration,
    PreferenceUpdate,
    RequestActor,
)
from .seed import (
    seed_journey_catalog,
    seed_sample_data,
    seed_sample_data_in_transaction,
    utc_now,
)
from .services.authentication import hash_password, verify_password
from .services.matching import find_matches, find_matches_in_connection
from .services.seat_locking import (
    ExchangeActionError,
    accept_request as accept_exchange_request,
    cancel_exchange,
    confirm_exchange,
)


def get_database_path(request: Request) -> Path:
    return request.app.state.database_path


@dataclass(frozen=True)
class AuthenticatedUser:
    id: str | None = None
    email: str = ""
    full_name: str = ""
    csrf_token: str = ""
    csrf_token_hash: str = ""
    is_demo: bool = False


def get_current_user(
    request: Request, db_path: Path = Depends(get_database_path)
) -> AuthenticatedUser:
    session_token = request.cookies.get(SESSION_COOKIE_NAME)
    if not session_token:
        if request.app.state.demo_mode:
            return AuthenticatedUser(is_demo=True)
        raise HTTPException(status_code=401, detail="Sign in to continue.")

    token_hash = hashlib.sha256(session_token.encode("utf-8")).hexdigest()
    with connection(db_path) as db:
        row = db.execute(
            """SELECT u.id, u.email, u.full_name, s.csrf_token, s.csrf_token_hash
               FROM auth_sessions s JOIN users u ON u.id = s.user_id
               WHERE s.token_hash = ? AND s.expires_at > ?""",
            (token_hash, utc_now()),
        ).fetchone()
    if row is None:
        raise HTTPException(status_code=401, detail="Your session has expired. Sign in again.")
    return AuthenticatedUser(
        id=row["id"],
        email=row["email"],
        full_name=row["full_name"],
        csrf_token=row["csrf_token"],
        csrf_token_hash=row["csrf_token_hash"],
    )


def require_csrf(
    request: Request, user: AuthenticatedUser = Depends(get_current_user)
) -> AuthenticatedUser:
    if user.is_demo:
        return user
    supplied_token = request.headers.get("X-CSRF-Token", "")
    supplied_hash = hashlib.sha256(supplied_token.encode("utf-8")).hexdigest()
    if not supplied_token or not secrets.compare_digest(supplied_hash, user.csrf_token_hash):
        raise HTTPException(status_code=403, detail="Security token missing or invalid. Refresh and retry.")
    return user


def require_owned_passenger(
    db: sqlite3.Connection, passenger_id: str, user: AuthenticatedUser
) -> None:
    if user.is_demo:
        return
    row = db.execute(
        "SELECT 1 FROM passengers WHERE id = ? AND owner_user_id = ?",
        (passenger_id, user.id),
    ).fetchone()
    if row is None:
        raise HTTPException(status_code=404, detail="Passenger profile not found.")


def _set_session_cookie(response: Response, session_token: str) -> None:
    response.set_cookie(
        key=SESSION_COOKIE_NAME,
        value=session_token,
        max_age=SESSION_MAX_AGE_SECONDS,
        httponly=True,
        secure=SESSION_COOKIE_SECURE,
        samesite="lax",
        path="/",
    )


def _account_response(user_id: str, email: str, full_name: str, csrf_token: str) -> dict:
    return {
        "id": user_id,
        "email": email,
        "full_name": full_name,
        "csrf_token": csrf_token,
    }


def _login_rate_keys(email: str, request: Request) -> tuple[str, str]:
    remote_address = request.client.host if request.client else "unknown"
    email_hash = hashlib.sha256(email.encode("utf-8")).hexdigest()
    ip_hash = hashlib.sha256(remote_address.encode("utf-8")).hexdigest()
    return email_hash, ip_hash


def _login_rate_limited(db_path: Path, email_hash: str, ip_hash: str) -> bool:
    cutoff = (datetime.now(timezone.utc) - timedelta(minutes=15)).isoformat()
    with connection(db_path) as db:
        row = db.execute(
            """SELECT COUNT(*) AS attempt_count FROM auth_login_attempts
               WHERE attempted_at >= ? AND (email_hash = ? OR ip_hash = ?)""",
            (cutoff, email_hash, ip_hash),
        ).fetchone()
    return row["attempt_count"] >= 5


def _record_login_failure(db_path: Path, email_hash: str, ip_hash: str) -> None:
    now = utc_now()
    cutoff = (datetime.now(timezone.utc) - timedelta(minutes=15)).isoformat()
    with transaction(db_path) as db:
        db.execute("DELETE FROM auth_login_attempts WHERE attempted_at < ?", (cutoff,))
        db.execute(
            """INSERT INTO auth_login_attempts (id, email_hash, ip_hash, attempted_at)
               VALUES (?, ?, ?, ?)""",
            (str(uuid.uuid4()), email_hash, ip_hash, now),
        )


@asynccontextmanager
async def lifespan(app: FastAPI):
    initialize_database(app.state.database_path)
    seed_journey_catalog(app.state.database_path)
    if app.state.demo_mode:
        seed_sample_data(app.state.database_path)
    yield


def create_app(
    database_path: Path = DATABASE_PATH, demo_mode: bool = DEMO_MODE
) -> FastAPI:
    app = FastAPI(
        title="Seatable API",
        description=(
            "Database-backed transport seat matching and transactional exchange API."
        ),
        version="0.1.0",
        lifespan=lifespan,
    )
    app.state.database_path = Path(database_path)
    app.state.demo_mode = demo_mode
    app.add_middleware(
        CORSMiddleware,
        allow_origins=ALLOWED_ORIGINS,
        allow_credentials=True,
        allow_methods=["GET", "POST", "PUT"],
        allow_headers=["Content-Type", "X-CSRF-Token"],
    )

    @app.post("/api/auth/register", status_code=status.HTTP_201_CREATED)
    def register_account(
        payload: AccountRegistration,
        response: Response,
        db_path: Path = Depends(get_database_path),
    ):
        user_id = str(uuid.uuid4())
        password_hash = hash_password(payload.password)
        session_token = secrets.token_urlsafe(32)
        csrf_token = secrets.token_urlsafe(32)
        csrf_token_hash = hashlib.sha256(csrf_token.encode("utf-8")).hexdigest()
        now = datetime.now(timezone.utc)
        expires_at = (now + timedelta(seconds=SESSION_MAX_AGE_SECONDS)).isoformat()
        try:
            with transaction(db_path) as db:
                db.execute(
                    """INSERT INTO users (id, email, full_name, password_hash, created_at)
                       VALUES (?, ?, ?, ?, ?)""",
                    (user_id, payload.email, payload.full_name, password_hash, now.isoformat()),
                )
                db.execute(
                    """INSERT INTO auth_sessions
                       (token_hash, user_id, csrf_token, csrf_token_hash,
                        created_at, expires_at, last_seen_at)
                       VALUES (?, ?, ?, ?, ?, ?, ?)""",
                    (
                        hashlib.sha256(session_token.encode("utf-8")).hexdigest(),
                        user_id,
                        csrf_token,
                        csrf_token_hash,
                        now.isoformat(),
                        expires_at,
                        now.isoformat(),
                    ),
                )
        except sqlite3.IntegrityError as error:
            if "users.email" in str(error).lower() or "unique constraint" in str(error).lower():
                raise HTTPException(status_code=409, detail="An account with that email already exists.") from error
            raise
        _set_session_cookie(response, session_token)
        return _account_response(user_id, payload.email, payload.full_name, csrf_token)

    @app.post("/api/auth/login")
    def login(
        payload: AccountLogin,
        request: Request,
        response: Response,
        db_path: Path = Depends(get_database_path),
    ):
        email_hash, ip_hash = _login_rate_keys(payload.email, request)
        if _login_rate_limited(db_path, email_hash, ip_hash):
            raise HTTPException(status_code=429, detail="Too many sign-in attempts. Try again in 15 minutes.")
        with connection(db_path) as db:
            user_row = db.execute(
                "SELECT id, email, full_name, password_hash FROM users WHERE email = ? COLLATE NOCASE",
                (payload.email,),
            ).fetchone()
        if user_row is None or not verify_password(
            payload.password, user_row["password_hash"] if user_row else None
        ):
            _record_login_failure(db_path, email_hash, ip_hash)
            raise HTTPException(status_code=401, detail="Email or password is incorrect.")

        session_token = secrets.token_urlsafe(32)
        csrf_token = secrets.token_urlsafe(32)
        csrf_token_hash = hashlib.sha256(csrf_token.encode("utf-8")).hexdigest()
        now = datetime.now(timezone.utc)
        expires_at = (now + timedelta(seconds=SESSION_MAX_AGE_SECONDS)).isoformat()
        with transaction(db_path) as db:
            db.execute(
                """INSERT INTO auth_sessions
                   (token_hash, user_id, csrf_token, csrf_token_hash,
                    created_at, expires_at, last_seen_at)
                   VALUES (?, ?, ?, ?, ?, ?, ?)""",
                (
                    hashlib.sha256(session_token.encode("utf-8")).hexdigest(),
                    user_row["id"],
                    csrf_token,
                    csrf_token_hash,
                    now.isoformat(),
                    expires_at,
                    now.isoformat(),
                ),
            )
            db.execute(
                "DELETE FROM auth_login_attempts WHERE email_hash = ? OR ip_hash = ?",
                (email_hash, ip_hash),
            )
        _set_session_cookie(response, session_token)
        return _account_response(user_row["id"], user_row["email"], user_row["full_name"], csrf_token)

    @app.get("/api/auth/me")
    def current_account(user: AuthenticatedUser = Depends(get_current_user)):
        if user.id is None:
            return {"mode": "demo"}
        return _account_response(user.id, user.email, user.full_name, user.csrf_token)

    @app.post("/api/auth/logout")
    def logout(
        response: Response,
        request: Request,
        user: AuthenticatedUser = Depends(require_csrf),
        db_path: Path = Depends(get_database_path),
    ):
        session_token = request.cookies.get(SESSION_COOKIE_NAME)
        if session_token:
            token_hash = hashlib.sha256(session_token.encode("utf-8")).hexdigest()
            with transaction(db_path) as db:
                db.execute("DELETE FROM auth_sessions WHERE token_hash = ?", (token_hash,))
        response.delete_cookie(
            key=SESSION_COOKIE_NAME,
            path="/",
            httponly=True,
            secure=SESSION_COOKIE_SECURE,
            samesite="lax",
        )
        return {"message": "Signed out."}

    @app.get("/api/health")
    def health(db_path: Path = Depends(get_database_path)):
        with connection(db_path) as db:
            db.execute("SELECT 1").fetchone()
        return {"status": "ok", "database": "connected"}

    @app.get("/api/journeys")
    def list_journeys(
        db_path: Path = Depends(get_database_path),
        user: AuthenticatedUser = Depends(get_current_user),
    ):
        with connection(db_path) as db:
            rows = db.execute(
                """SELECT j.*,
                          (SELECT COUNT(*) FROM assignments a WHERE a.journey_id = j.id)
                              AS assigned_passenger_count
                   FROM journeys j ORDER BY j.travel_date, j.journey_number"""
            ).fetchall()
        return [dict(row) for row in rows]

    @app.get("/api/journeys/{journey_id}")
    def get_journey(
        journey_id: str,
        db_path: Path = Depends(get_database_path),
        user: AuthenticatedUser = Depends(get_current_user),
    ):
        with connection(db_path) as db:
            row = db.execute(
                """SELECT j.*,
                          (SELECT COUNT(*) FROM seats s WHERE s.journey_id = j.id) AS seat_count,
                          (SELECT COUNT(*) FROM assignments a WHERE a.journey_id = j.id)
                              AS assigned_passenger_count
                   FROM journeys j WHERE j.id = ?""",
                (journey_id,),
            ).fetchone()
        if row is None:
            raise HTTPException(status_code=404, detail="Journey not found.")
        return dict(row)

    @app.get("/api/journeys/{journey_id}/stops")
    def get_stops(
        journey_id: str,
        db_path: Path = Depends(get_database_path),
        user: AuthenticatedUser = Depends(get_current_user),
    ):
        with connection(db_path) as db:
            rows = db.execute(
                """SELECT id, journey_id, station_name, stop_order
                   FROM route_stops WHERE journey_id = ? ORDER BY stop_order""",
                (journey_id,),
            ).fetchall()
        if not rows:
            raise HTTPException(status_code=404, detail="Journey or route stops not found.")
        return [dict(row) for row in rows]

    @app.get("/api/journeys/{journey_id}/seats")
    def get_seats(
        journey_id: str,
        db_path: Path = Depends(get_database_path),
        user: AuthenticatedUser = Depends(get_current_user),
    ):
        with connection(db_path) as db:
            journey = db.execute(
                "SELECT id FROM journeys WHERE id = ?", (journey_id,)
            ).fetchone()
            if journey is None:
                raise HTTPException(status_code=404, detail="Journey not found.")
            rows = db.execute(
                """SELECT s.id, s.journey_id, s.coach, s.seat_number,
                          s.seat_type, s.seat_position,
                          CASE WHEN ? = 1 OR p.owner_user_id = ?
                               THEN a.passenger_id END AS passenger_id,
                          CASE WHEN ? = 1 OR p.owner_user_id = ?
                               THEN p.name END AS passenger_name,
                          CASE WHEN a.passenger_id IS NOT NULL THEN 1 ELSE 0 END AS is_occupied,
                          CASE WHEN ? = 1 OR p.owner_user_id = ?
                               THEN pref.primary_preference END AS primary_preference,
                          CASE WHEN ? = 1 OR p.owner_user_id = ?
                               THEN pref.secondary_preference END AS secondary_preference,
                          CASE WHEN ? = 1 OR p.owner_user_id = ?
                               THEN pref.accessibility_preference END AS accessibility_preference,
                          CASE WHEN ? = 1 OR p.owner_user_id = ?
                               THEN pref.willing_to_exchange END AS willing_to_exchange,
                          CASE WHEN sl.seat_id IS NOT NULL THEN 1 ELSE 0 END AS is_locked,
                          EXISTS (
                              SELECT 1 FROM exchange_requests er
                              WHERE er.status = 'completed'
                                AND (er.offered_seat_id = s.id OR er.requested_seat_id = s.id)
                          ) AS is_exchanged
                   FROM seats s
                   LEFT JOIN assignments a ON a.seat_id = s.id AND a.journey_id = s.journey_id
                   LEFT JOIN passengers p ON p.id = a.passenger_id
                   LEFT JOIN preferences pref
                     ON pref.passenger_id = p.id AND pref.journey_id = s.journey_id
                   LEFT JOIN seat_locks sl ON sl.seat_id = s.id
                   WHERE s.journey_id = ?
                   ORDER BY s.coach, s.seat_number""",
                (
                    int(user.is_demo), user.id or "",
                    int(user.is_demo), user.id or "",
                    int(user.is_demo), user.id or "",
                    int(user.is_demo), user.id or "",
                    int(user.is_demo), user.id or "",
                    int(user.is_demo), user.id or "",
                    journey_id,
                ),
            ).fetchall()
        return [dict(row) for row in rows]

    @app.get("/api/passengers/demo")
    def get_demo_passengers(db_path: Path = Depends(get_database_path)):
        if not app.state.demo_mode:
            raise HTTPException(status_code=404, detail="Not found.")
        with connection(db_path) as db:
            rows = db.execute(
                """SELECT p.id, p.sample_identifier, p.name, a.journey_id,
                          s.seat_number, s.seat_type, s.coach,
                          pref.primary_preference, pref.secondary_preference,
                          pref.accessibility_preference,
                          pref.willing_to_exchange,
                          boarding.station_name AS boarding_station,
                          destination.station_name AS destination_station,
                          j.transport_type, j.journey_number, j.travel_date
                   FROM passengers p
                   JOIN assignments a ON a.passenger_id = p.id
                   JOIN journeys j ON j.id = a.journey_id
                   JOIN seats s ON s.id = a.seat_id
                   LEFT JOIN preferences pref
                     ON pref.passenger_id = p.id AND pref.journey_id = a.journey_id
                   LEFT JOIN route_stops boarding ON boarding.id = a.boarding_stop_id
                   LEFT JOIN route_stops destination ON destination.id = a.destination_stop_id
                   ORDER BY p.created_at, p.sample_identifier"""
            ).fetchall()
        return [dict(row) for row in rows]

    @app.get("/api/passengers/mine")
    def get_my_passengers(
        db_path: Path = Depends(get_database_path),
        user: AuthenticatedUser = Depends(get_current_user),
    ):
        with connection(db_path) as db:
            if user.is_demo:
                owner_clause = "p.owner_user_id IS NULL"
                parameters: tuple[str, ...] = ()
            else:
                owner_clause = "p.owner_user_id = ?"
                parameters = (user.id or "",)
            rows = db.execute(
                f"""SELECT p.id, p.sample_identifier, p.name, a.journey_id,
                           s.seat_number, s.seat_type, s.coach,
                           pref.primary_preference, pref.secondary_preference,
                           pref.accessibility_preference, pref.willing_to_exchange,
                           boarding.station_name AS boarding_station,
                           destination.station_name AS destination_station,
                           j.transport_type, j.journey_number, j.travel_date
                    FROM passengers p
                    JOIN assignments a ON a.passenger_id = p.id
                    JOIN journeys j ON j.id = a.journey_id
                    JOIN seats s ON s.id = a.seat_id
                    LEFT JOIN preferences pref
                      ON pref.passenger_id = p.id AND pref.journey_id = a.journey_id
                    LEFT JOIN route_stops boarding ON boarding.id = a.boarding_stop_id
                    LEFT JOIN route_stops destination ON destination.id = a.destination_stop_id
                    WHERE {owner_clause}
                    ORDER BY p.created_at, p.sample_identifier""",
                parameters,
            ).fetchall()
        return [dict(row) for row in rows]

    @app.get("/api/passengers/{passenger_id}")
    def get_passenger(
        passenger_id: str,
        db_path: Path = Depends(get_database_path),
        user: AuthenticatedUser = Depends(get_current_user),
    ):
        with connection(db_path) as db:
            require_owned_passenger(db, passenger_id, user)
            row = db.execute(
                """SELECT p.id, p.sample_identifier, p.name, a.journey_id,
                          a.boarding_stop_id, a.destination_stop_id,
                          s.seat_number, s.seat_type, s.coach,
                          j.transport_type, j.journey_number, j.travel_date,
                          boarding.station_name AS boarding_station,
                          destination.station_name AS destination_station,
                          pref.primary_preference, pref.secondary_preference,
                          pref.accessibility_preference,
                          pref.willing_to_exchange
                   FROM passengers p
                   LEFT JOIN assignments a ON a.passenger_id = p.id
                   LEFT JOIN seats s ON s.id = a.seat_id
                   LEFT JOIN journeys j ON j.id = a.journey_id
                   LEFT JOIN route_stops boarding ON boarding.id = a.boarding_stop_id
                   LEFT JOIN route_stops destination ON destination.id = a.destination_stop_id
                   LEFT JOIN preferences pref
                     ON pref.passenger_id = p.id AND pref.journey_id = a.journey_id
                   WHERE p.id = ?""",
                (passenger_id,),
            ).fetchone()
        if row is None:
            raise HTTPException(status_code=404, detail="Passenger not found.")
        return dict(row)

    @app.post("/api/passengers", status_code=status.HTTP_201_CREATED)
    def register_passenger(
        payload: PassengerRegistration,
        db_path: Path = Depends(get_database_path),
        user: AuthenticatedUser = Depends(require_csrf),
    ):
        passenger_id = str(uuid.uuid4())
        try:
            with transaction(db_path) as db:
                journey = db.execute(
                    "SELECT id FROM journeys WHERE id = ?", (payload.journey_id,)
                ).fetchone()
                seat = db.execute(
                    """SELECT id, journey_id FROM seats WHERE id = ?""",
                    (payload.seat_id,),
                ).fetchone()
                boarding = db.execute(
                    """SELECT stop_order FROM route_stops
                       WHERE id = ? AND journey_id = ?""",
                    (payload.boarding_stop_id, payload.journey_id),
                ).fetchone()
                destination = db.execute(
                    """SELECT stop_order FROM route_stops
                       WHERE id = ? AND journey_id = ?""",
                    (payload.destination_stop_id, payload.journey_id),
                ).fetchone()
                if journey is None or seat is None or seat["journey_id"] != payload.journey_id:
                    raise HTTPException(status_code=422, detail="Choose a seat on a valid journey.")
                if boarding is None or destination is None:
                    raise HTTPException(status_code=422, detail="Choose stops on this journey.")
                if boarding["stop_order"] >= destination["stop_order"]:
                    raise HTTPException(
                        status_code=422,
                        detail="Boarding point must come before the destination.",
                    )

                now = utc_now()
                db.execute(
                    """INSERT INTO passengers
                       (id, sample_identifier, name, created_at, owner_user_id)
                       VALUES (?, ?, ?, ?, ?)""",
                    (
                        passenger_id,
                        payload.sample_identifier,
                        payload.name.strip(),
                        now,
                        user.id,
                    ),
                )
                db.execute(
                    """INSERT INTO assignments
                       (id, passenger_id, journey_id, seat_id, boarding_stop_id, destination_stop_id)
                       VALUES (?, ?, ?, ?, ?, ?)""",
                    (
                        str(uuid.uuid4()),
                        passenger_id,
                        payload.journey_id,
                        payload.seat_id,
                        payload.boarding_stop_id,
                        payload.destination_stop_id,
                    ),
                )
                db.execute(
                    """INSERT INTO preferences
                       (id, passenger_id, journey_id, primary_preference,
                        secondary_preference, accessibility_preference, willing_to_exchange)
                       VALUES (?, ?, ?, ?, ?, ?, ?)""",
                    (
                        str(uuid.uuid4()),
                        passenger_id,
                        payload.journey_id,
                        payload.primary_preference,
                        payload.secondary_preference,
                        payload.accessibility_preference,
                        int(payload.willing_to_exchange),
                    ),
                )
        except sqlite3.IntegrityError as error:
            message = (
                "That seat is already assigned on this journey."
                if "assignments.journey_id, assignments.seat_id" in str(error)
                else "Passenger or journey details conflict with an existing record."
            )
            raise HTTPException(status_code=409, detail=message) from error
        return {"id": passenger_id, "message": "Passenger profile registered."}

    @app.put("/api/preferences/{passenger_id}")
    def update_preferences(
        passenger_id: str,
        payload: PreferenceUpdate,
        db_path: Path = Depends(get_database_path),
        user: AuthenticatedUser = Depends(require_csrf),
    ):
        with transaction(db_path) as db:
            require_owned_passenger(db, passenger_id, user)
            result = db.execute(
                """UPDATE preferences SET primary_preference = ?,
                          secondary_preference = ?, accessibility_preference = ?,
                          willing_to_exchange = ?
                   WHERE passenger_id = ?""",
                (
                    payload.primary_preference,
                    payload.secondary_preference,
                    payload.accessibility_preference,
                    int(payload.willing_to_exchange),
                    passenger_id,
                ),
            )
            if result.rowcount == 0:
                raise HTTPException(status_code=404, detail="Passenger preferences not found.")
        return {"message": "Preferences updated."}

    @app.get("/api/matches/{passenger_id}")
    def list_matches(
        passenger_id: str,
        db_path: Path = Depends(get_database_path),
        user: AuthenticatedUser = Depends(get_current_user),
    ):
        with connection(db_path) as db:
            require_owned_passenger(db, passenger_id, user)
        return find_matches(passenger_id, db_path)

    @app.post("/api/requests", status_code=status.HTTP_201_CREATED)
    def create_request(
        payload: ExchangeRequestCreate,
        db_path: Path = Depends(get_database_path),
        user: AuthenticatedUser = Depends(require_csrf),
    ):
        now = utc_now()
        with transaction(db_path) as db:
            require_owned_passenger(db, payload.sender_id, user)
            match = next(
                (
                    candidate
                    for candidate in find_matches_in_connection(db, payload.sender_id)
                    if candidate["journey_id"] == payload.journey_id
                    and candidate["passenger_id"] == payload.receiver_id
                    and candidate["seat_id"] == payload.requested_seat_id
                ),
                None,
            )
            if match is None:
                raise HTTPException(
                    status_code=409,
                    detail="The selected passenger and seat are no longer eligible for exchange.",
                )
            request_id = str(uuid.uuid4())
            db.execute(
                """INSERT INTO exchange_requests
                   (id, journey_id, sender_id, receiver_id, offered_seat_id,
                    requested_seat_id, status, created_at, updated_at)
                   VALUES (?, ?, ?, ?, ?, ?, 'pending', ?, ?)""",
                (
                    request_id,
                    payload.journey_id,
                    payload.sender_id,
                    payload.receiver_id,
                    match["offered_seat_id"],
                    payload.requested_seat_id,
                    now,
                    now,
                ),
            )
            _record_activity(db, request_id, "requested", "Seat exchange request sent.", now)
            _notify(
                db,
                payload.receiver_id,
                "A passenger sent you a seat exchange request.",
                "request_received",
                now,
            )
        return {"id": request_id, "status": "pending"}

    @app.get("/api/requests/{passenger_id}")
    def list_requests(
        passenger_id: str,
        db_path: Path = Depends(get_database_path),
        user: AuthenticatedUser = Depends(get_current_user),
    ):
        with connection(db_path) as db:
            require_owned_passenger(db, passenger_id, user)
            rows = db.execute(
                """SELECT r.*, sender.name AS sender_name, receiver.name AS receiver_name,
                          offered.seat_number AS offered_seat_number,
                          requested.seat_number AS requested_seat_number,
                          offered.seat_type AS offered_seat_type,
                          requested.seat_type AS requested_seat_type,
                          offered.coach AS offered_coach,
                          requested.coach AS requested_coach,
                          EXISTS (SELECT 1 FROM seat_locks sl
                                  WHERE sl.seat_id = offered.id) AS offered_is_locked,
                          EXISTS (SELECT 1 FROM seat_locks sl
                                  WHERE sl.seat_id = requested.id) AS requested_is_locked,
                          j.journey_number, j.transport_type, j.travel_date
                   FROM exchange_requests r
                   JOIN passengers sender ON sender.id = r.sender_id
                   JOIN passengers receiver ON receiver.id = r.receiver_id
                   JOIN seats offered ON offered.id = r.offered_seat_id
                   JOIN seats requested ON requested.id = r.requested_seat_id
                   JOIN journeys j ON j.id = r.journey_id
                   WHERE r.sender_id = ? OR r.receiver_id = ?
                   ORDER BY r.created_at DESC""",
                (passenger_id, passenger_id),
            ).fetchall()
        return [dict(row) for row in rows]

    @app.post("/api/requests/{request_id}/accept")
    def accept_request(
        request_id: str,
        actor: RequestActor,
        db_path: Path = Depends(get_database_path),
        user: AuthenticatedUser = Depends(require_csrf),
    ):
        with connection(db_path) as db:
            require_owned_passenger(db, actor.passenger_id, user)
        try:
            return accept_exchange_request(request_id, actor.passenger_id, db_path)
        except ExchangeActionError as error:
            raise HTTPException(
                status_code=error.status_code, detail=error.detail
            ) from error

    @app.post("/api/requests/{request_id}/reject")
    def reject_request(
        request_id: str,
        actor: RequestActor,
        user: AuthenticatedUser = Depends(require_csrf),
    ):
        db_path = app.state.database_path
        now = utc_now()
        with transaction(db_path) as db:
            require_owned_passenger(db, actor.passenger_id, user)
            request_row = db.execute(
                "SELECT * FROM exchange_requests WHERE id = ?", (request_id,)
            ).fetchone()
            if request_row is None:
                raise HTTPException(status_code=404, detail="Exchange request not found.")
            if request_row["receiver_id"] != actor.passenger_id:
                raise HTTPException(status_code=403, detail="Only the receiving passenger can reject this request.")
            if request_row["status"] != "pending":
                raise HTTPException(
                    status_code=409,
                    detail=f"This request is {request_row['status']} and can no longer be rejected.",
                )
            db.execute(
                """UPDATE exchange_requests
                   SET status = 'rejected', rejection_reason = ?, updated_at = ?
                   WHERE id = ? AND status = 'pending'""",
                ("Rejected by the receiving passenger.", now, request_id),
            )
            _record_activity(db, request_id, "rejected", "Rejected by receiving passenger.", now)
            _notify(
                db,
                request_row["sender_id"],
                "Your seat exchange request was declined.",
                "request_rejected",
                now,
            )
        return {"id": request_id, "status": "rejected"}

    @app.post("/api/requests/{request_id}/confirm")
    def confirm_request(
        request_id: str,
        actor: RequestActor,
        db_path: Path = Depends(get_database_path),
        user: AuthenticatedUser = Depends(require_csrf),
    ):
        with connection(db_path) as db:
            require_owned_passenger(db, actor.passenger_id, user)
        try:
            return confirm_exchange(request_id, actor.passenger_id, db_path)
        except ExchangeActionError as error:
            raise HTTPException(
                status_code=error.status_code, detail=error.detail
            ) from error

    @app.post("/api/requests/{request_id}/cancel")
    def cancel_request(
        request_id: str,
        actor: RequestActor,
        db_path: Path = Depends(get_database_path),
        user: AuthenticatedUser = Depends(require_csrf),
    ):
        with connection(db_path) as db:
            require_owned_passenger(db, actor.passenger_id, user)
        try:
            return cancel_exchange(request_id, actor.passenger_id, db_path)
        except ExchangeActionError as error:
            raise HTTPException(
                status_code=error.status_code, detail=error.detail
            ) from error

    @app.get("/api/notifications/{passenger_id}")
    def list_notifications(
        passenger_id: str,
        db_path: Path = Depends(get_database_path),
        user: AuthenticatedUser = Depends(get_current_user),
    ):
        with connection(db_path) as db:
            require_owned_passenger(db, passenger_id, user)
            rows = db.execute(
                """SELECT id, passenger_id, message, event_type, is_read, created_at
                   FROM notifications WHERE passenger_id = ? ORDER BY created_at DESC""",
                (passenger_id,),
            ).fetchall()
        return [dict(row) for row in rows]

    @app.post("/api/notifications/{notification_id}/read")
    def mark_notification_read(
        notification_id: str,
        db_path: Path = Depends(get_database_path),
        user: AuthenticatedUser = Depends(require_csrf),
    ):
        with transaction(db_path) as db:
            if user.is_demo:
                result = db.execute(
                    "UPDATE notifications SET is_read = 1 WHERE id = ?",
                    (notification_id,),
                )
            else:
                result = db.execute(
                    """UPDATE notifications SET is_read = 1
                       WHERE id = ? AND EXISTS (
                           SELECT 1 FROM passengers p
                           WHERE p.id = notifications.passenger_id AND p.owner_user_id = ?
                       )""",
                    (notification_id, user.id),
                )
            if result.rowcount == 0:
                raise HTTPException(status_code=404, detail="Notification not found.")
        return {"message": "Notification marked as read."}

    @app.post("/api/notifications/{passenger_id}/read-all")
    def mark_all_notifications_read(
        passenger_id: str,
        db_path: Path = Depends(get_database_path),
        user: AuthenticatedUser = Depends(require_csrf),
    ):
        with transaction(db_path) as db:
            if user.is_demo and db.execute(
                "SELECT 1 FROM passengers WHERE id = ?", (passenger_id,)
            ).fetchone() is None:
                raise HTTPException(status_code=404, detail="Passenger profile not found.")
            require_owned_passenger(db, passenger_id, user)
            result = db.execute(
                "UPDATE notifications SET is_read = 1 WHERE passenger_id = ? AND is_read = 0",
                (passenger_id,),
            )
        return {"updated_count": result.rowcount}

    @app.get("/api/activity/{passenger_id}")
    def get_activity(
        passenger_id: str,
        db_path: Path = Depends(get_database_path),
        user: AuthenticatedUser = Depends(get_current_user),
    ):
        with connection(db_path) as db:
            require_owned_passenger(db, passenger_id, user)
            rows = db.execute(
                """SELECT l.id, l.request_id, l.action, l.details, l.timestamp,
                          sender.name AS sender_name, receiver.name AS receiver_name,
                          offered.seat_number AS offered_seat_number,
                          requested.seat_number AS requested_seat_number,
                          j.journey_number
                   FROM activity_logs l
                   JOIN exchange_requests r ON r.id = l.request_id
                   JOIN passengers sender ON sender.id = r.sender_id
                   JOIN passengers receiver ON receiver.id = r.receiver_id
                   JOIN seats offered ON offered.id = r.offered_seat_id
                   JOIN seats requested ON requested.id = r.requested_seat_id
                   JOIN journeys j ON j.id = r.journey_id
                   WHERE r.sender_id = ? OR r.receiver_id = ?
                   ORDER BY l.timestamp DESC, l.id DESC""",
                (passenger_id, passenger_id),
            ).fetchall()
        return [dict(row) for row in rows]

    @app.get("/api/history/{passenger_id}")
    def get_history(
        passenger_id: str,
        db_path: Path = Depends(get_database_path),
        user: AuthenticatedUser = Depends(get_current_user),
    ):
        with connection(db_path) as db:
            require_owned_passenger(db, passenger_id, user)
            rows = db.execute(
                """SELECT r.id AS request_id, r.status, r.created_at, r.updated_at,
                          sender.name AS sender_name, receiver.name AS receiver_name,
                          offered.seat_number AS offered_seat_number,
                          requested.seat_number AS requested_seat_number,
                          offered.seat_type AS offered_seat_type,
                          requested.seat_type AS requested_seat_type,
                          j.journey_number, j.transport_type, j.travel_date
                   FROM exchange_requests r
                   JOIN passengers sender ON sender.id = r.sender_id
                   JOIN passengers receiver ON receiver.id = r.receiver_id
                   JOIN seats offered ON offered.id = r.offered_seat_id
                   JOIN seats requested ON requested.id = r.requested_seat_id
                   JOIN journeys j ON j.id = r.journey_id
                   WHERE r.sender_id = ? OR r.receiver_id = ?
                   ORDER BY r.updated_at DESC""",
                (passenger_id, passenger_id),
            ).fetchall()
        return [dict(row) for row in rows]

    @app.post("/api/demo/reset")
    def reset_demo(
        request: Request,
        payload: DemoReset,
        db_path: Path = Depends(get_database_path),
    ):
        if not app.state.demo_mode:
            raise HTTPException(status_code=403, detail="Demo reset is disabled.")
        user = get_current_user(request, db_path)
        require_csrf(request, user)
        with connection(db_path) as db:
            if db.execute("SELECT 1 FROM users LIMIT 1").fetchone():
                raise HTTPException(status_code=403, detail="Demo reset is disabled while accounts exist.")
        if not payload.confirm:
            raise HTTPException(status_code=422, detail="Confirm the demo reset to continue.")
        with transaction(db_path) as db:
            for table in (
                "activity_logs",
                "notifications",
                "passenger_exchange_locks",
                "seat_locks",
                "exchange_requests",
                "assignments",
                "preferences",
                "passengers",
                "seats",
                "route_stops",
                "journeys",
            ):
                db.execute(f"DELETE FROM {table}")
            seed_sample_data_in_transaction(db)
        return {"message": "Demo data reset."}

    return app


def _record_activity(db: sqlite3.Connection, request_id: str, action: str, details: str, now: str) -> None:
    db.execute(
        """INSERT INTO activity_logs (id, request_id, action, details, timestamp)
           VALUES (?, ?, ?, ?, ?)""",
        (str(uuid.uuid4()), request_id, action, details, now),
    )


def _notify(db: sqlite3.Connection, passenger_id: str, message: str, event_type: str, now: str) -> None:
    db.execute(
        """INSERT INTO notifications
           (id, passenger_id, message, event_type, is_read, created_at)
           VALUES (?, ?, ?, ?, 0, ?)""",
        (str(uuid.uuid4()), passenger_id, message, event_type, now),
    )


app = create_app()
