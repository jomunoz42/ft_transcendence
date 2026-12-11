from sqlalchemy.orm import Session
from sqlalchemy.exc import IntegrityError
from sqlalchemy import and_, case, update
from pydantic import BaseModel, model_validator
from typing import Literal
from app.db.models import Top10Entry, Song
from app import errors

class SongAdd(BaseModel):
	provider_id: str
	title: str
	artist: str
	album: str | None = None
	cover_url: str | None = None
	duration_ms: int | None = None

class Top10Add(BaseModel):
	song: SongAdd | None = None
	song_id: int | None = None
	rank: Literal[1, 2, 3, 4, 5, 6, 7, 8, 9, 10]

	@model_validator(mode="after")
	def _exactly_one_song_source(self):
		if self.song is not None and self.song_id is not None:
			raise ValueError("provide song or song_id, not both")
		if self.song is None and self.song_id is None:
			raise ValueError("provide song or song_id")
		return self

class Top10Update(BaseModel):
	rank: Literal[1, 2, 3, 4, 5, 6, 7, 8, 9, 10]

def _get_or_create_song(song_data: SongAdd, session: Session) -> Song:
	song = session.query(Song).filter(
		and_(Song.provider == "spotify", Song.provider_id == song_data.provider_id)
	).first()
	if song is None:
		song = Song(
			provider="spotify",
			provider_id=song_data.provider_id,
			title=song_data.title,
			artist=song_data.artist,
			album=song_data.album,
			cover_url=song_data.cover_url,
			duration_ms=song_data.duration_ms,
		)
		try:
			with session.begin_nested():
				session.add(song)
				session.flush()
		except IntegrityError:
			song = session.query(Song).filter(
				and_(Song.provider == "spotify", Song.provider_id == song_data.provider_id)
			).first()
	return song

def create_top10(user_id: int, data: Top10Add, session: Session) -> Top10Entry:
	# Lock all entries in id order to prevent deadlocks
	entries = session.query(Top10Entry).filter(
		Top10Entry.user_id == user_id
	).order_by(Top10Entry.id).populate_existing().with_for_update().all()
	if data.song_id is not None:
		song = session.query(Song).filter(Song.id == data.song_id).first()
		if not song:
			raise errors.HTTP_404_NOT_FOUND
	else:
		song = _get_or_create_song(data.song, session)
	# Check if this user already has this song in their top10
	if any(e.song_id == song.id for e in entries):
		raise errors.HTTP_409_CONFLICT
	# Shift entries at >= requested rank down by 1 to make room (only if rank is taken)
	rank_taken = any(e.rank == data.rank for e in entries)
	if rank_taken:
		# If full, drop the last-ranked entry before shifting to avoid rank > 10
		if len(entries) >= 10:
			last = max(entries, key=lambda e: e.rank)
			session.delete(last)
			session.flush()
			entries = [e for e in entries if e.id != last.id]
		to_shift = {e.id: e.rank + 1 for e in entries if e.rank >= data.rank}
		if to_shift:
			with session.begin_nested():
				session.execute(update(Top10Entry).where(Top10Entry.id.in_(to_shift)).values(
					rank=case(to_shift, value=Top10Entry.id)
				))
	elif len(entries) >= 10:
		# Rank is free but list is full — drop the last entry
		last = max(entries, key=lambda e: e.rank)
		session.delete(last)
		session.flush()
	entry = Top10Entry(user_id=user_id, song_id=song.id, rank=data.rank)
	try:
		with session.begin_nested():
			session.add(entry)
			session.flush()
	except IntegrityError:
		raise errors.HTTP_409_CONFLICT
	return entry

def read_top10s(user_id: int, session: Session) -> list[Top10Entry]:
	return session.query(Top10Entry).filter(
		Top10Entry.user_id == user_id
	).order_by(Top10Entry.rank).all()

def read_top10(user_id: int, top10_id: int, session: Session) -> Top10Entry | None:
	return session.query(Top10Entry).filter(
		and_(Top10Entry.id == top10_id, Top10Entry.user_id == user_id)
	).first()

def update_top10(user_id: int, top10_id: int, data: Top10Update, session: Session) -> Top10Entry:
	"""Move one of the user's entries to `data.rank`; entries in between shift to fill the gap.

	E.g. moving rank 10 to rank 1: entries at ranks 1-9 shift to 2-10.
	E.g. moving rank 1 to rank 5: entries at ranks 2-5 shift to 1-4.
	All the user's entries are locked in id order first, so concurrent
	moves on the same Top 10 wait for each other instead of deadlocking.
	"""
	entries = session.query(Top10Entry).filter(Top10Entry.user_id == user_id).order_by(Top10Entry.id).populate_existing().with_for_update().all()
	entry = next((e for e in entries if e.id == top10_id), None)
	if not entry:
		raise errors.HTTP_404_NOT_FOUND
	if entry.rank == data.rank:
		return entry
	old_rank = entry.rank
	new_rank = data.rank
	new_rank_by_id = {entry.id: new_rank}
	if new_rank < old_rank:
		# Moving up: shift entries in [new_rank, old_rank) down by +1
		for e in entries:
			if e.id != entry.id and new_rank <= e.rank < old_rank:
				new_rank_by_id[e.id] = e.rank + 1
	else:
		# Moving down: shift entries in (old_rank, new_rank] up by -1
		for e in entries:
			if e.id != entry.id and old_rank < e.rank <= new_rank:
				new_rank_by_id[e.id] = e.rank - 1
	try:
		with session.begin_nested():
			session.execute(update(Top10Entry).where(Top10Entry.id.in_(new_rank_by_id)).values(rank=case(new_rank_by_id, value=Top10Entry.id)))
	except IntegrityError:
		raise errors.HTTP_409_CONFLICT
	return entry

def delete_top10(user_id: int, top10_id: int, session: Session):
	entries = session.query(Top10Entry).filter(
		Top10Entry.user_id == user_id
	).order_by(Top10Entry.id).populate_existing().with_for_update().all()
	entry = next((e for e in entries if e.id == top10_id), None)
	if not entry:
		raise errors.HTTP_404_NOT_FOUND
	session.delete(entry)
	session.flush()
	# Re-compact ranks so there are no gaps
	remaining = sorted([e for e in entries if e.id != top10_id], key=lambda e: e.rank)
	compacted = {e.id: new_rank for new_rank, e in enumerate(remaining, start=1) if e.rank != new_rank}
	if compacted:
		with session.begin_nested():
			session.execute(update(Top10Entry).where(Top10Entry.id.in_(compacted)).values(
				rank=case(compacted, value=Top10Entry.id)
			))
