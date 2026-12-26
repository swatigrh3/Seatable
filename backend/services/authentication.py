from argon2 import PasswordHasher, Type
from argon2.exceptions import VerificationError


_password_hasher = PasswordHasher(type=Type.ID)
_dummy_password_hash = _password_hasher.hash("seatable-invalid-account-password")


def hash_password(password: str) -> str:
    return _password_hasher.hash(password)


def verify_password(password: str, password_hash: str | None) -> bool:
    if password_hash is None:
        try:
            _password_hasher.verify(_dummy_password_hash, password)
        except VerificationError:
            pass
        return False
    try:
        return _password_hasher.verify(password_hash, password)
    except VerificationError:
        return False
