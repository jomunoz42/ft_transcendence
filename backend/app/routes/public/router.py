"""Public API endpoints — authenticated via API key, rate-limited."""

import copy
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, Query, Request
from fastapi.openapi.docs import get_swagger_ui_html, get_redoc_html
from fastapi.responses import JSONResponse
from pydantic import BaseModel, ConfigDict
from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from app.auth.api_key import api_key_user
from app.auth.rate_limit import rate_limit
from app.crud.comment import can_interact
from app.crud.avatar import DEFAULT_URL
from app.crud.friendship import is_blocked
from app.crud.profile import read_profile
from app.crud.song import search_songs
from app.crud.top10 import Top10Add, Top10Update, create_top10, read_top10s, update_top10, delete_top10
from app.crud.user import read_user
from app.db import get_session, _profile
from app.db.models import Block, Profile, User
from app.routes.v1.search import SongSearchParams, SongSearchResponse
from app.routes.v1.top10s import Top10EntryResponse
from app import errors


class ProfileResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    user_id: int
    display_name: str
    avatar_url: str
    bio: str | None
    is_top10_public: bool


class ProfileListResponse(BaseModel):
    items: list[ProfileResponse]
    page: int
    page_size: int
    total: int
    total_pages: int


class PublicTop10Add(BaseModel):
    """Public API request to add a song to the top 10. Song must already exist in the catalog."""
    song_id: int
    rank: Literal[1, 2, 3, 4, 5, 6, 7, 8, 9, 10]


ERROR_401 = {"description": "Missing or invalid API key"}
ERROR_403 = {"description": "Forbidden"}
ERROR_404 = {"description": "Not found"}
ERROR_429 = {"description": "Rate limit exceeded"}

router = APIRouter(dependencies=[Depends(rate_limit)], tags=["Public API"])

TAG = "Public API"

# --- Documentation (no auth/rate-limit required) ---

docs_router = APIRouter()


@docs_router.get("/docs", include_in_schema=False)
def public_docs():
    return get_swagger_ui_html(openapi_url="openapi.json", title="Public API docs")


@docs_router.get("/redoc", include_in_schema=False)
def public_redoc():
    return get_redoc_html(openapi_url="openapi.json", title="Public API docs")


def _collect_refs(obj, refs: set):
    """Walk a JSON-like object and collect all $ref schema names."""
    if isinstance(obj, dict):
        if "$ref" in obj:
            refs.add(obj["$ref"].split("/")[-1])
        for v in obj.values():
            _collect_refs(v, refs)
    elif isinstance(obj, list):
        for v in obj:
            _collect_refs(v, refs)


@docs_router.get("/openapi.json", include_in_schema=False)
def public_openapi(request: Request):
    full = copy.deepcopy(request.app.openapi())
    full["info"]["title"] = "Public API"
    full["paths"] = {
        path: ops for path, ops in full["paths"].items()
        if any(TAG in op.get("tags", []) for op in ops.values())
    }
    full["tags"] = [t for t in full.get("tags", []) if t["name"] == TAG]
    # Keep only schemas referenced by public paths
    all_schemas = full.get("components", {}).get("schemas", {})
    needed: set[str] = set()
    _collect_refs(full["paths"], needed)
    # Also collect schemas referenced by other needed schemas (transitive)
    changed = True
    while changed:
        changed = False
        for name in list(needed):
            if name in all_schemas:
                before = len(needed)
                _collect_refs(all_schemas[name], needed)
                changed = changed or len(needed) > before
    if all_schemas:
        full["components"]["schemas"] = {k: v for k, v in all_schemas.items() if k in needed}
    return JSONResponse(full)


# --- Profiles ---

@router.get("/profiles", response_model=ProfileListResponse, responses={401: ERROR_401, 429: ERROR_429})
def list_profiles(
    page: int = Query(default=1, ge=1, le=10_000),
    page_size: int = Query(default=20, ge=1, le=100),
    session: Session = Depends(get_session),
    user: User = Depends(api_key_user),
):
    me = user.id
    rows = session.execute(select(Block.blocker_id, Block.blocked_id).where(
        or_(Block.blocker_id == me, Block.blocked_id == me))).all()
    hidden = {uid for row in rows for uid in row} - {me}
    query = session.query(Profile).join(User).filter(User.deleted_at.is_(None))
    total = query.count()
    profiles = query.order_by(Profile.id).offset((page - 1) * page_size).limit(page_size).all()
    items = []
    for p in profiles:
        item = _profile(p)
        if p.user_id in hidden:
            item["avatar_url"] = DEFAULT_URL
        items.append(item)
    return {
        "items": items,
        "page": page,
        "page_size": page_size,
        "total": total,
        "total_pages": (total + page_size - 1) // page_size,
    }


@router.get("/profiles/me", response_model=ProfileResponse, responses={401: ERROR_401, 429: ERROR_429})
def get_my_profile(session: Session = Depends(get_session), user: User = Depends(api_key_user)):
    profile = read_profile(profile_id=user.profile.id, session=session)
    return _profile(profile)


@router.get("/profiles/{user_id}", response_model=ProfileResponse, responses={401: ERROR_401, 404: ERROR_404, 429: ERROR_429})
def get_profile(user_id: int, session: Session = Depends(get_session), user: User = Depends(api_key_user)):
    target = read_user(user_id=user_id, session=session)
    if not target or target.deleted_at is not None:
        raise errors.HTTP_404_USER_NOT_FOUND
    if is_blocked(session, user.id, user_id):
        raise errors.HTTP_404_USER_NOT_FOUND
    profile = read_profile(profile_id=target.profile.id, session=session)
    if not profile:
        raise errors.HTTP_404_PROFILE_NOT_FOUND
    return _profile(profile)


# --- Song Search ---

@router.get("/search/songs", response_model=SongSearchResponse, responses={401: ERROR_401, 429: ERROR_429})
def search_song_catalog(params: Annotated[SongSearchParams, Query()],
                        session: Session = Depends(get_session),
                        user: User = Depends(api_key_user)):
    values = params.model_dump()
    for field in ("q", "artist", "album", "provider"):
        values[field] = values[field].strip()
    return search_songs(session, **values)


# --- Top 10 (own) ---

@router.get("/profiles/me/top10", response_model=list[Top10EntryResponse], responses={401: ERROR_401, 429: ERROR_429})
def get_my_top10(session: Session = Depends(get_session), user: User = Depends(api_key_user)):
    return read_top10s(user_id=user.id, session=session)


@router.post("/profiles/me/top10", response_model=Top10EntryResponse, responses={401: ERROR_401, 429: ERROR_429})
def add_top10(req: PublicTop10Add, session: Session = Depends(get_session), user: User = Depends(api_key_user)):
    entry = create_top10(user_id=user.id, data=Top10Add(song_id=req.song_id, rank=req.rank), session=session)
    session.commit()
    session.refresh(entry)
    return entry


@router.put("/profiles/me/top10/{top10_id}", response_model=Top10EntryResponse, responses={401: ERROR_401, 429: ERROR_429})
def edit_top10(top10_id: int, req: Top10Update, session: Session = Depends(get_session), user: User = Depends(api_key_user)):
    entry = update_top10(user_id=user.id, top10_id=top10_id, data=req, session=session)
    session.commit()
    session.refresh(entry)
    return entry


@router.delete("/profiles/me/top10/{top10_id}", responses={401: ERROR_401, 429: ERROR_429})
def remove_top10(top10_id: int, session: Session = Depends(get_session), user: User = Depends(api_key_user)):
    delete_top10(user_id=user.id, top10_id=top10_id, session=session)
    session.commit()
    return None


# --- Top 10 (others) ---

@router.get("/profiles/{user_id}/top10", response_model=list[Top10EntryResponse], responses={401: ERROR_401, 403: ERROR_403, 404: ERROR_404, 429: ERROR_429})
def get_top10(user_id: int, session: Session = Depends(get_session), user: User = Depends(api_key_user)):
    target = read_user(user_id=user_id, session=session)
    if not target or target.deleted_at is not None:
        raise errors.HTTP_404_USER_NOT_FOUND
    if not can_interact(session, user_id, user):
        raise errors.HTTP_403_FORBIDDEN
    entries = read_top10s(user_id=user_id, session=session)
    return entries
