"""Auth routes (issue #15): a thin HTTP layer over app.auth. These routes commit; app.auth never does."""

from fastapi import APIRouter, Cookie, Depends, HTTPException, Response, status
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app.auth.constants import SESSION_COOKIE_NAME
from app.auth.current_user import current_user
from app.auth.login import authenticate
from app.auth.registration import register_user
from app.auth.sessions import end_session, set_session_cookie, start_session, user_for_token
from app.db import get_session, _public
from app.db.models import User
from app.realtime.notifications import LogoutNotifier, get_logout_notifier
from app import errors

router = APIRouter()

class RegisterBody(BaseModel):
    email: str
    password: str
    display_name: str


class LoginBody(BaseModel):
    email: str
    password: str

@router.post("/register", status_code=status.HTTP_201_CREATED)
def register(body: RegisterBody, session: Session = Depends(get_session)) -> dict:
    """Create an account and its profile; 201 with the public user, 422 naming the bad field, 409 if the email is taken."""
    user = register_user(session, body.email, body.password, body.display_name)
    session.commit()
    return _public(user)


@router.post("/login")
def login(body: LoginBody, response: Response, session: Session = Depends(get_session)) -> dict:
    """Log in; 200 with the public user and the session cookie set, 401 for any refusal."""
    try:
        user = authenticate(session, body.email, body.password)
    except HTTPException:
        session.commit()  # keep: saves the failed-attempt count, or the lockout never triggers
        raise
    token = start_session(session, user)
    session.commit()
    set_session_cookie(response, token)
    return _public(user)


@router.get("/me")
def me(user: User = Depends(current_user)) -> dict:
    """The logged-in user; 401 without a valid session cookie."""
    return _public(user)


@router.get("/session")
def session_status(
    response: Response,
    session: Session = Depends(get_session),
    token: str | None = Cookie(default=None, alias=SESSION_COOKIE_NAME),
) -> dict:
    """Public bootstrap check; disclose no user data or token details."""
    response.headers["Cache-Control"] = "no-store"
    user = user_for_token(session, token)
    return {"authenticated": user is not None}


@router.post("/logout", status_code=status.HTTP_204_NO_CONTENT)
def logout(
    response: Response,
    session: Session = Depends(get_session),
    token: str | None = Cookie(default=None, alias=SESSION_COOKIE_NAME),
    notify_logout: LogoutNotifier = Depends(get_logout_notifier),
) -> None:
    """End this browser's session and clear its cookie; 204 even if it was not logged in."""
    if token:
        end_session(session, token)
        session.commit()
        notify_logout(token)
    response.delete_cookie(SESSION_COOKIE_NAME, httponly=True, secure=True, samesite="lax")
