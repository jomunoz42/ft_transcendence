from app.db.models import User, Profile
from sqlalchemy.orm import Session
from pydantic import BaseModel
from typing import Optional
from sqlalchemy.exc import IntegrityError
from app.auth.passwords import hash_password, verify_password
from app.auth.registration import check_email, check_password
from app import errors

class UserUpdate(BaseModel):
	email: Optional[str] = None
	password: Optional[str] = None
	current_password: Optional[str] = None

def read_user(user_id: int, session: Session):
	return session.query(User).where(User.id == user_id).first()

def update_user(user_id: int, data: UserUpdate, session: Session):
	"""Change the user's email and/or password with the same rules as registration.

	Either change needs the current password. Raises 422 on bad input or a missing
	current password, 403 if it is wrong or the account has none (42 login only),
	409 if the email is taken; never commits. Locks the user row, so two changes
	at once run one after the other and the second is checked against the new password.
	"""
	email = check_email(data.email) if data.email is not None else None
	if data.password is not None:
		check_password(data.password)
	user = session.query(User).where(User.id == user_id).with_for_update().populate_existing().first()
	if email is not None or data.password is not None:
		if user.password_hash is None:
			raise errors.HTTP_403_NO_PASSWORD
		if data.current_password is None:
			raise errors.http_422_registration("current_password", "required")
		if not verify_password(data.current_password, user.password_hash):
			raise errors.HTTP_403_WRONG_PASSWORD
	session.flush()
	try:
		with session.begin_nested():
			if data.password is not None:
				user.password_hash = hash_password(data.password)
			if email is not None:
				user.email = email
				user.is_verified = False
	except IntegrityError:
		raise errors.HTTP_409_EMAIL_TAKEN from None
	return user
