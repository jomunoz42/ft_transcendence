"""Two browsers change the same account's password at the same time, each in its own committed PostgreSQL transaction (#99)."""

import threading
from concurrent.futures import ThreadPoolExecutor

from fastapi import HTTPException

from app.auth.passwords import hash_password, verify_password
from app.auth.sessions import end_other_sessions, start_session, user_for_token
from app.crud.user import UserUpdate, update_user
from app.db.models import User
from test_privacy_concurrency import isolated_sessions  # noqa: F401 (fixture)

OLD = "hunter22"


def change_password(factory, barrier, user_id, token, new_password):
    """What POST /settings does for one browser; returns the status code it would answer."""
    barrier.wait(timeout=10)
    try:
        with factory.begin() as session:
            user_for_token(session, token)  # like current_user: the user is loaded before update_user runs
            update_user(user_id, UserUpdate(password=new_password, current_password=OLD), session)
            end_other_sessions(session, user_id, keep_token=token)
        return 200
    except HTTPException as error:
        return error.status_code


def test_two_password_changes_with_the_same_old_password_let_only_one_win(isolated_sessions):
    factory = isolated_sessions
    with factory.begin() as session:
        user = User(email="race@settings.test", password_hash=hash_password(OLD))
        session.add(user)
        session.flush()
        user_id = user.id
        tokens = [start_session(session, user), start_session(session, user)]
    news = ["new-pass-from-a", "new-pass-from-b"]
    barrier = threading.Barrier(2)

    with ThreadPoolExecutor(max_workers=2) as workers:
        codes = list(workers.map(lambda i: change_password(factory, barrier, user_id, tokens[i], news[i]), range(2)))

    assert sorted(codes) == [200, 403]
    winner, loser = (0, 1) if codes[0] == 200 else (1, 0)
    with factory() as session:
        stored = session.get(User, user_id).password_hash
        assert verify_password(news[winner], stored)
        assert not verify_password(news[loser], stored)
        assert user_for_token(session, tokens[winner]) is not None
        assert user_for_token(session, tokens[loser]) is None
