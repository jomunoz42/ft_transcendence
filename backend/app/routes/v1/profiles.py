from fastapi import APIRouter, Depends, responses
from fastapi.encoders import jsonable_encoder
from sqlalchemy import or_, select
from sqlalchemy.orm import Session
from app.db import get_session
from app.auth.current_user import current_user
from app.crud.avatar import DEFAULT_URL
from app.crud.profile import read_profile, read_profiles, update_profile, ProfileUpdate
from app.crud.user import read_user
from app.db import _profile
from app.db.models import Block, Top10Entry, User, Top10Comment, Top10Reaction
from sqlalchemy.orm import joinedload
from app.crud.friendship import are_friends, is_blocked
from app import errors

router = APIRouter()


def _serialize_comment(c):
	return {"id": c.id, "author_id": c.author_id, "body": c.body,
			"author_name": c.author.profile.display_name if c.author and c.author.profile else None,
			"updated_at": c.updated_at.isoformat() if c.updated_at else None}


def _serialize_reaction(r):
	return {"id": r.id, "author_id": r.author_id, "reaction": r.reaction,
			"author_name": r.author.profile.display_name if r.author and r.author.profile else None,
			"updated_at": r.updated_at.isoformat() if r.updated_at else None}


def _load_comments(session, owner_id):
	return [_serialize_comment(c) for c in session.query(Top10Comment)
			.options(joinedload(Top10Comment.author).joinedload(User.profile))
			.filter(Top10Comment.top10_owner_id == owner_id)
			.order_by(Top10Comment.updated_at.desc()).all()]


def _load_reactions(session, owner_id):
	return [_serialize_reaction(r) for r in session.query(Top10Reaction)
			.options(joinedload(Top10Reaction.author).joinedload(User.profile))
			.filter(Top10Reaction.top10_owner_id == owner_id)
			.order_by(Top10Reaction.updated_at.desc()).all()]


@router.get("")
def get_profiles(session: Session = Depends(get_session), current_user: User = Depends(current_user)):
	"""Every profile; across a block, either way, the avatar is the default one."""
	me = current_user.id
	rows = session.execute(select(Block.blocker_id, Block.blocked_id).where(
		or_(Block.blocker_id == me, Block.blocked_id == me))).all()
	hidden = {uid for row in rows for uid in row} - {me}
	result = []
	for profile in read_profiles(session):
		item = jsonable_encoder(profile)
		if profile.user_id in hidden:
			item["avatar_url"] = DEFAULT_URL
		result.append(item)
	return result

@router.get("/me")
def get_me(session: Session = Depends(get_session), current_user: User = Depends(current_user)):
	profile = read_profile(profile_id=current_user.profile.id, session=session)
	user = read_user(user_id=current_user.id, session=session)
	if not profile:
		raise errors.HTTP_404_PROFILE_NOT_FOUND
	return _profile(profile) |\
		{"top10_entries": session.query(Top10Entry).options(joinedload(Top10Entry.song)).filter(
			Top10Entry.user_id == current_user.id
		).order_by(Top10Entry.rank).all(),
		 "comments": _load_comments(session, current_user.id),
		 "reactions": _load_reactions(session, current_user.id)}

@router.post("/me")
def edit_me(data: ProfileUpdate, session: Session = Depends(get_session), current_user: User = Depends(current_user)):
	profile = update_profile(profile_id=current_user.profile.id, data=data, session=session, current_user=current_user)
	session.commit()
	return _profile(profile)

@router.get("/{user_id}")
def get_profile(user_id: int, session: Session = Depends(get_session), current_user: User = Depends(current_user)):
	is_owner = (user_id == current_user.id)
	if is_owner:
		return responses.RedirectResponse(url="me", status_code=303)
	user = read_user(user_id=user_id, session=session)
	if not user:
		raise errors.HTTP_404_USER_NOT_FOUND
	if is_blocked(session, user_id, current_user.id):
		raise errors.HTTP_404_NOT_FOUND
	profile = read_profile(profile_id=user.profile.id, session=session)
	if not profile:
		raise errors.HTTP_404_PROFILE_NOT_FOUND
	is_friend = are_friends(session, current_user.id, user_id)
	can_view = profile.is_top10_public or is_friend
	result = {
		"avatar_url": profile.avatar_url,
		"display_name": profile.display_name,
		"bio": profile.bio,
	}
	if can_view:
		result["top10_entries"] = session.query(Top10Entry).options(joinedload(Top10Entry.song)).filter(
			Top10Entry.user_id == user_id
		).order_by(Top10Entry.rank).all()
		result["comments"] = _load_comments(session, user_id)
		result["reactions"] = _load_reactions(session, user_id)
	return result
