"""Password hashing, tokens and role-based permissions."""

import hashlib
import hmac
import json
import os
from datetime import datetime, timedelta, timezone

import jwt
from fastapi import Depends, HTTPException
from fastapi.security import OAuth2PasswordBearer

from .config import JWT_SECRET, SHARED, TOKEN_HOURS
from .db import Session, get_db
from .models import User

RBAC = json.loads((SHARED / "permissions.json").read_text())
oauth = OAuth2PasswordBearer(tokenUrl="/api/v1/auth/login")


def hash_password(password: str, salt: bytes | None = None) -> str:
    salt = salt or os.urandom(16)
    digest = hashlib.scrypt(password.encode(), salt=salt, n=2**14, r=8, p=1)
    return f"{salt.hex()}${digest.hex()}"


def verify_password(password: str, stored: str) -> bool:
    salt, _ = stored.split("$")
    return hmac.compare_digest(hash_password(password, bytes.fromhex(salt)), stored)


def issue_token(user: User) -> str:
    expires = datetime.now(timezone.utc) + timedelta(hours=TOKEN_HOURS)
    return jwt.encode({"sub": user.id, "exp": expires}, JWT_SECRET, algorithm="HS256")


def current_user(token: str = Depends(oauth), db: Session = Depends(get_db)) -> User:
    try:
        subject = jwt.decode(token, JWT_SECRET, algorithms=["HS256"])["sub"]
    except jwt.PyJWTError as exc:
        raise HTTPException(401, "Your session has expired. Sign in again.") from exc
    user = db.get(User, subject)
    if user is None:
        raise HTTPException(401, "This account no longer exists.")
    return user


def grants(user: User) -> list[str]:
    return RBAC["roles"][user.role]["grants"]


def require(permission: str):
    def check(user: User = Depends(current_user)) -> User:
        if permission not in grants(user):
            raise HTTPException(403, f"Your role can't do this: {RBAC['permissions'][permission].lower()}.")
        return user

    return check
