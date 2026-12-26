import os
from pathlib import Path


BACKEND_DIR = Path(__file__).resolve().parent
DATABASE_PATH = Path(
    os.environ.get("SEATABLE_DATABASE_PATH", BACKEND_DIR / "seatable.db")
)
DEMO_MODE = os.environ.get("SEATABLE_DEMO_MODE", "false").lower() == "true"
SESSION_COOKIE_SECURE = os.environ.get(
    "SEATABLE_SESSION_COOKIE_SECURE", "false"
).lower() == "true"
SESSION_MAX_AGE_SECONDS = int(
    os.environ.get("SEATABLE_SESSION_MAX_AGE_SECONDS", str(7 * 24 * 60 * 60))
)
SESSION_COOKIE_NAME = "seatable_session"
ALLOWED_ORIGINS = [
    origin.strip()
    for origin in os.environ.get(
        "SEATABLE_ALLOWED_ORIGINS", "http://localhost:5173"
    ).split(",")
    if origin.strip()
]
