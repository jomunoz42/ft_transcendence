"""Participant-scoped messaging rules and queries. Never commits."""

from sqlalchemy import and_, case, exists, func, or_, select, tuple_
from sqlalchemy.orm import Session

from app import errors
from app.crud.friendship import is_blocked, read_friendship
from app.db.models import Block, Friendship, Message, Profile, User

DEFAULT_LIMIT = 50
MAX_LIMIT = 100
MAX_ID = 2**63 - 1


def valid_id(value: int) -> None:
    if type(value) is not int or not 1 <= value <= MAX_ID:
        raise errors.HTTP_400_BAD_REQUEST


def validate_body(body: str) -> str:
    if not isinstance(body, str):
        raise errors.HTTP_400_BAD_REQUEST
    body = body.strip()
    if not 1 <= len(body) <= 1000 or "\x00" in body:
        raise errors.HTTP_400_BAD_REQUEST
    try:
        body.encode("utf-8")
    except UnicodeError:
        raise errors.HTTP_400_BAD_REQUEST from None
    return body


def _page(limit: int, cursor: int | None) -> None:
    if type(limit) is not int or not 1 <= limit <= MAX_LIMIT:
        raise errors.HTTP_400_BAD_REQUEST
    if cursor is not None:
        valid_id(cursor)


def _active(session: Session, me_id: int) -> None:
    valid_id(me_id)
    if session.scalar(select(User.id).where(User.id == me_id, User.deleted_at.is_(None))) is None:
        raise errors.HTTP_401_UNAUTHORIZED


def _peer(session: Session, me_id: int, peer_id: int) -> User:
    valid_id(peer_id)
    if me_id == peer_id:
        raise errors.HTTP_422_UNPROCESSABLE_CONTENT
    peer = session.scalar(select(User).where(User.id == peer_id, User.deleted_at.is_(None)))
    if peer is None:
        raise errors.HTTP_404_NOT_FOUND
    # Preserve the social API's asymmetric errors without revealing inbound blocks.
    if session.get(Block, (me_id, peer_id)) is not None:
        raise errors.HTTP_409_CONFLICT_UNBLOCK_FIRST
    if is_blocked(session, me_id, peer_id):
        raise errors.HTTP_404_NOT_FOUND
    return peer


def _pair(me_id: int, peer_id: int):
    return or_(
        and_(Message.sender_id == me_id, Message.recipient_id == peer_id),
        and_(Message.sender_id == peer_id, Message.recipient_id == me_id),
    )


def _friend(me_id, peer_id):
    return exists(select(Friendship.id).where(
        Friendship.status == "accepted",
        or_(and_(Friendship.requester_id == me_id, Friendship.addressee_id == peer_id),
            and_(Friendship.requester_id == peer_id, Friendship.addressee_id == me_id)),
    ))


def _blocked(me_id, peer_id):
    return exists(select(Block.blocker_id).where(or_(
        and_(Block.blocker_id == me_id, Block.blocked_id == peer_id),
        and_(Block.blocker_id == peer_id, Block.blocked_id == me_id),
    )))


def participant(user: User) -> dict:
    profile = user.profile
    return {"id": user.id, "display_name": profile.display_name if profile else "User",
            "avatar_url": profile.avatar_url if profile else "/api/v1/avatars/default"}


def send_message(session: Session, me_id: int, peer_id: int, body: str) -> Message:
    """Caller supplies the authenticated actor, never a request body's sender.

    SHARE user locks conflict with deletion/soft deletion, but not reciprocal
    sends. Acquire users before friendship (GDPR deletes in that same order).
    The friendship UPDATE lock serializes sending with block/removal and other
    sends for this pair. Recheck blocks after waiting, using a fresh query.
    """
    valid_id(me_id)
    valid_id(peer_id)
    body = validate_body(body)
    users = session.scalars(select(User).where(User.id.in_([me_id, peer_id]))
                            .order_by(User.id).with_for_update(read=True)
                            .execution_options(populate_existing=True)).all()
    if not any(user.id == me_id and user.deleted_at is None for user in users):
        raise errors.HTTP_401_UNAUTHORIZED
    _peer(session, me_id, peer_id)
    friendship = read_friendship(session, me_id, peer_id, for_update=True)
    _peer(session, me_id, peer_id)
    if friendship is None or friendship.status != "accepted":
        raise errors.HTTP_403_NOT_FRIEND
    message = Message(sender_id=me_id, recipient_id=peer_id, body=body)
    session.add(message)
    session.flush()
    return message


def history(session: Session, me_id: int, peer_id: int, *, limit=DEFAULT_LIMIT, before_id=None) -> dict:
    _page(limit, before_id)
    _active(session, me_id)
    peer = _peer(session, me_id, peer_id)
    query = select(Message).where(_pair(me_id, peer_id))
    if before_id is not None:
        # Resolve the cursor only inside this authenticated pair. A foreign ID
        # has the same response as a nonexistent one; never query it globally.
        anchor = session.scalar(query.where(Message.id == before_id))
        if anchor is None:
            raise errors.HTTP_404_NOT_FOUND
        query = query.where(tuple_(Message.created_at, Message.id) < (anchor.created_at, anchor.id))
    rows = list(session.scalars(query.order_by(Message.created_at.desc(), Message.id.desc()).limit(limit + 1)))
    return {"participant": participant(peer), "can_send": bool(session.scalar(select(_friend(me_id, peer_id)))),
            "messages": rows[:limit], "next_before_id": rows[limit - 1].id if len(rows) > limit else None}


def conversations(session: Session, me_id: int, *, limit=DEFAULT_LIMIT, after_user_id=None) -> dict:
    _page(limit, after_user_id)
    _active(session, me_id)
    peer = case((Message.sender_id == me_id, Message.recipient_id), else_=Message.sender_id)
    ranked = select(
        Message.id.label("message_id"), peer.label("peer_id"),
        func.row_number().over(partition_by=peer, order_by=(Message.created_at.desc(), Message.id.desc())).label("position"),
    ).where(or_(Message.sender_id == me_id, Message.recipient_id == me_id)).subquery()
    query = (select(User.id, Profile.display_name, Profile.avatar_url, Message, _friend(me_id, User.id).label("can_send"))
             .join(ranked, ranked.c.peer_id == User.id)
             .join(Message, Message.id == ranked.c.message_id)
             .outerjoin(Profile, Profile.user_id == User.id)
             .where(ranked.c.position == 1, User.deleted_at.is_(None), ~_blocked(me_id, User.id)))
    if after_user_id is not None:
        query = query.where(User.id > after_user_id)
    rows = session.execute(query.order_by(User.id).limit(limit + 1)).all()
    return {"conversations": [
        {"participant": {"id": row.id, "display_name": row.display_name or "User",
                         "avatar_url": row.avatar_url or "/api/v1/avatars/default"},
         "can_send": row.can_send, "last_message": row.Message} for row in rows[:limit]
    ], "next_after_user_id": rows[limit - 1].id if len(rows) > limit else None}
