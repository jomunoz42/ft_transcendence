from fastapi import APIRouter, Depends, Request
from sqlalchemy.orm import Session

from app.auth.constants import SESSION_COOKIE_NAME
from app.auth.current_user import current_user
from app.auth.sessions import end_other_sessions
from app.crud.user import UserUpdate, update_user
from app.db import _me, get_session
from app.db.models import User

router = APIRouter()


@router.get("")
def get_me(current_user: User = Depends(current_user)):
    return _me(current_user)


@router.post("")
def update_me(data: UserUpdate, request: Request, current_user: User = Depends(current_user), session: Session = Depends(get_session)):
    """Change my email and/or password (both need current_password); a new password logs out my other browsers."""
    user = update_user(user_id=current_user.id, data=data, session=session)
    if data.password is not None:
        end_other_sessions(session, user.id, keep_token=request.cookies[SESSION_COOKIE_NAME])
    session.commit()
    return _me(user)
