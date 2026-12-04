"""API key management — session-authenticated users create, list and revoke their keys."""

from fastapi import APIRouter, Depends, Response
from pydantic import BaseModel, Field, field_validator
from sqlalchemy.orm import Session

from app.auth.current_user import current_user
from app.crud.api_key import create_api_key, list_api_keys, revoke_api_key
from app.db import get_session
from app.db.models import User

router = APIRouter()


def _api_key(k) -> dict:
    return {"id": k.id, "label": k.label, "created_at": k.created_at, "last_used_at": k.last_used_at, "revoked_at": k.revoked_at}


class ApiKeyCreate(BaseModel):
    label: str = Field(min_length=1, max_length=100)

    @field_validator("label")
    @classmethod
    def clean_label(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("Label must not be blank")
        if "\x00" in value:
            raise ValueError("NUL bytes are not allowed")
        return value


@router.post("")
def create_key(body: ApiKeyCreate, response: Response, current_user: User = Depends(current_user), session: Session = Depends(get_session)):
    api_key, raw_key = create_api_key(session, current_user.id, body.label)
    session.commit()
    response.headers["Cache-Control"] = "no-store"
    return _api_key(api_key) | {"key": raw_key}


@router.get("")
def list_keys(current_user: User = Depends(current_user), session: Session = Depends(get_session)):
    keys = list_api_keys(session, current_user.id)
    return [_api_key(k) for k in keys]


@router.delete("/{key_id}")
def revoke_key(key_id: int, current_user: User = Depends(current_user), session: Session = Depends(get_session)):
    revoke_api_key(session, current_user.id, key_id)
    session.commit()
    return None
