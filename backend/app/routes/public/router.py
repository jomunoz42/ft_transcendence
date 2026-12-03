"""Public API endpoints — authenticated via API key, rate-limited."""

from datetime import datetime
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel, ConfigDict, Field, field_validator
from sqlalchemy.orm import Session

from app.auth.api_key import api_key_user
from app.auth.rate_limit import rate_limit
from app.crud.comment import can_interact
from app.crud.friendship import is_blocked
from app.crud.profile import read_profile, read_profiles
from app.crud.song import search_songs
from app.crud.top10 import Top10Add, Top10Update, create_top10, read_top10s, update_top10, delete_top10
from app.crud.user import read_user
from app.db import get_session
from app.db.models import User
from app import errors

router = APIRouter(dependencies=[Depends(rate_limit)], tags=["Public API"])


# --- Profiles ---

@router.get("/profiles")
def list_profiles(session: Session = Depends(get_session), user: User = Depends(api_key_user)):
    profiles = read_profiles(session)
    return [
        {
            "id": p.id,
            "user_id": p.user_id,
            "display_name": p.display_name,
            "avatar_url": p.avatar_url,
            "bio": p.bio,
            "is_top10_public": p.is_top10_public,
        }
        for p in profiles
    ]


@router.get("/profiles/{user_id}")
def get_profile(user_id: int, session: Session = Depends(get_session), user: User = Depends(api_key_user)):
    target = read_user(user_id=user_id, session=session)
    if not target:
        raise errors.HTTP_404_USER_NOT_FOUND
    if is_blocked(session, user.id, user_id):
        raise errors.HTTP_404_USER_NOT_FOUND
    profile = read_profile(profile_id=target.profile.id, session=session)
    if not profile:
        raise errors.HTTP_404_PROFILE_NOT_FOUND
    return {
        "id": profile.id,
        "user_id": profile.user_id,
        "display_name": profile.display_name,
        "avatar_url": profile.avatar_url,
        "bio": profile.bio,
        "is_top10_public": profile.is_top10_public,
    }


# --- Song Search ---

class SongSearchParams(BaseModel):
    q: str = Field(default="", max_length=200)
    artist: str = Field(default="", max_length=200)
    album: str = Field(default="", max_length=200)
    provider: str = Field(default="", max_length=50)
    sort: Literal["title", "artist", "created_at"] = "title"
    order: Literal["asc", "desc"] = "asc"
    page: int = Field(default=1, ge=1, le=10_000)
    page_size: int = Field(default=20, ge=1, le=100)

    @field_validator("q", "artist", "album", "provider")
    @classmethod
    def reject_nul(cls, value: str) -> str:
        if "\x00" in value:
            raise ValueError("NUL bytes are not allowed in search parameters")
        return value


class SongResult(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    title: str
    artist: str
    album: str | None
    provider: str
    provider_id: str
    cover_url: str | None
    duration_ms: int | None
    created_at: datetime


class SongSearchResponse(BaseModel):
    items: list[SongResult]
    page: int
    page_size: int
    total: int
    total_pages: int


@router.get("/search/songs", response_model=SongSearchResponse)
def search_song_catalog(params: Annotated[SongSearchParams, Query()],
                        session: Session = Depends(get_session),
                        user: User = Depends(api_key_user)):
    values = params.model_dump()
    for field in ("q", "artist", "album", "provider"):
        values[field] = values[field].strip()
    return search_songs(session, **values)


# --- Top 10 ---

@router.get("/profiles/{user_id}/top10")
def get_top10(user_id: int, session: Session = Depends(get_session), user: User = Depends(api_key_user)):
    target = read_user(user_id=user_id, session=session)
    if not target:
        raise errors.HTTP_404_USER_NOT_FOUND
    if not can_interact(session, user_id, user):
        raise errors.HTTP_403_FORBIDDEN
    entries = read_top10s(user_id=user_id, session=session)
    return entries


@router.post("/profiles/{user_id}/top10")
def add_top10(user_id: int, req: Top10Add, session: Session = Depends(get_session), user: User = Depends(api_key_user)):
    if user_id != user.id:
        raise errors.HTTP_403_FORBIDDEN
    entry = create_top10(user_id=user.id, data=req, session=session)
    session.commit()
    session.refresh(entry)
    return entry


@router.put("/profiles/{user_id}/top10/{top10_id}")
def edit_top10(user_id: int, top10_id: int, req: Top10Update, session: Session = Depends(get_session), user: User = Depends(api_key_user)):
    if user_id != user.id:
        raise errors.HTTP_403_FORBIDDEN
    entry = update_top10(user_id=user.id, top10_id=top10_id, data=req, session=session)
    session.commit()
    session.refresh(entry)
    return entry


@router.delete("/profiles/{user_id}/top10/{top10_id}")
def remove_top10(user_id: int, top10_id: int, session: Session = Depends(get_session), user: User = Depends(api_key_user)):
    if user_id != user.id:
        raise errors.HTTP_403_FORBIDDEN
    delete_top10(user_id=user.id, top10_id=top10_id, session=session)
    session.commit()
    return None
