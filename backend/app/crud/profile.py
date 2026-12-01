from sqlalchemy.orm import Session
from app.db.models import Profile, User
from pydantic import BaseModel, field_validator
from typing import Optional

from app.auth.registration import MAX_DISPLAY_NAME_LENGTH

MAX_BIO_LENGTH = 5000  # same as the frontend's maxLength

class ProfileUpdate(BaseModel):
	# Not Optional: None only marks a missing field (see exclude_unset below); an explicit null must be a 422.
	display_name: str = None
	bio: Optional[str] = None
	is_top10_public: bool = None

	@field_validator("display_name")
	@classmethod
	def _display_name(cls, v: str) -> str:
		"""Same rule as registration: stripped, not empty, no NUL (PostgreSQL rejects NUL in text), at most 100 characters."""
		v = v.strip()
		if not v:
			raise ValueError("required")
		if "\x00" in v:
			raise ValueError("contains a NUL character")
		if len(v) > MAX_DISPLAY_NAME_LENGTH:
			raise ValueError(f"must be at most {MAX_DISPLAY_NAME_LENGTH} characters")
		return v

	@field_validator("bio")
	@classmethod
	def _no_nul(cls, v: Optional[str]) -> Optional[str]:
		"""No NUL (PostgreSQL rejects it, which would be a 500) and at most 5000 characters."""
		if v is not None and "\x00" in v:
			raise ValueError("contains a NUL character")
		if v is not None and len(v) > MAX_BIO_LENGTH:
			raise ValueError(f"must be at most {MAX_BIO_LENGTH} characters")
		return v

def create_profile(user_id: int, session: Session):
	profile = Profile(user_id=user_id)
	session.add(profile)
	session.flush()
	return profile

def read_profile(profile_id: int, session: Session):
	return session.query(Profile).join(User).where(Profile.id == profile_id).first()

def read_profiles(session: Session):
	return session.query(Profile).join(User).filter(User.deleted_at.is_(None)).all()

def update_profile(profile_id: int, data: ProfileUpdate, session: Session, current_user: User):
	profile = session.query(Profile).where(Profile.id == profile_id).first()
	profileData = data.model_dump(exclude_unset=True, exclude=None)
	for k, v in profileData.items():
		setattr(profile, k, v)
		session.flush()
	return profile
