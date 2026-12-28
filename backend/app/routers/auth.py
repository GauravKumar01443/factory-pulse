from fastapi import APIRouter, Depends, HTTPException
from fastapi.security import OAuth2PasswordRequestForm

from ..db import Session, get_db
from ..models import User
from ..security import RBAC, current_user, grants, issue_token, verify_password

router = APIRouter(prefix="/auth", tags=["auth"])


def profile(user: User) -> dict:
    return {"id": user.id, "name": user.name, "role": user.role, "roleLabel": RBAC["roles"][user.role]["label"], "grants": grants(user)}


@router.post("/login")
def login(form: OAuth2PasswordRequestForm = Depends(), db: Session = Depends(get_db)):
    user = db.get(User, form.username.strip().lower())
    if user is None or not verify_password(form.password, user.password_hash):
        raise HTTPException(401, "That user name and password don't match.")
    return {"access_token": issue_token(user), "token_type": "bearer", "user": profile(user)}


@router.get("/me")
def me(user: User = Depends(current_user)):
    return profile(user)
