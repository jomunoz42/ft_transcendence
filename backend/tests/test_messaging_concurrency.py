"""Messaging races use independent committed PostgreSQL transactions."""

import threading
from concurrent.futures import ThreadPoolExecutor

import pytest
from fastapi import HTTPException
from sqlalchemy import select

from app.db.models import Friendship, Message, User
from app.deletion import DeletionTokenCodec, confirm_and_delete, create_deletion_request
from app.messaging import send_message
from app.routes.v1.friendships import block_user, remove_friend
from test_privacy_concurrency import isolated_sessions


@pytest.fixture
def pair(isolated_sessions):
    factory = isolated_sessions
    with factory.begin() as session:
        users = [User(email=f"race{i}@messaging.test", password_hash="unused") for i in range(4)]
        session.add_all(users)
        session.flush()
        ids = [user.id for user in users]
        session.add_all([Friendship(requester_id=ids[0], addressee_id=ids[1], status="accepted"),
                         Friendship(requester_id=ids[2], addressee_id=ids[3], status="accepted")])
    return factory, ids


def test_concurrent_bidirectional_sends_have_distinct_persistent_ids(pair):
    factory, ids = pair
    barrier = threading.Barrier(8)
    def send(number):
        barrier.wait(timeout=10)
        with factory.begin() as session:
            a, b = ids[:2] if number % 2 else ids[1::-1]
            return send_message(session, a, b, str(number)).id
    with ThreadPoolExecutor(max_workers=8) as workers:
        saved_ids = list(workers.map(send, range(8)))
    assert len(set(saved_ids)) == 8
    with factory() as session:
        assert set(session.scalars(select(Message.id))) == set(saved_ids)
        assert set(session.scalars(select(Message.body))) == {str(i) for i in range(8)}


@pytest.mark.parametrize("operation", ["block", "remove", "delete_sender", "delete_recipient"])
@pytest.mark.parametrize("reverse", [False, True])
def test_sending_races_social_change_or_confirmed_deletion_without_orphans(pair, operation, reverse):
    factory, ids = pair
    a, b = ids[:2] if not reverse else ids[1::-1]
    codec = DeletionTokenCodec(b"ft92-disposable-concurrency-secret-key")
    target = a if operation == "delete_sender" else b
    with factory.begin() as session:
        challenge = create_deletion_request(session, target, codec)[0] if operation.startswith("delete") else None
        unrelated = send_message(session, ids[2], ids[3], "unrelated").id
    barrier = threading.Barrier(2)
    def send():
        barrier.wait(timeout=10)
        try:
            with factory.begin() as session:
                send_message(session, a, b, "racing")
            return 201
        except HTTPException as error:
            return error.status_code
    def change():
        barrier.wait(timeout=10)
        with factory.begin() as session:
            if operation == "block":
                block_user(session, b, a)
            elif operation == "remove":
                remove_friend(session, b, a)
            else:
                confirm_and_delete(session, target, challenge, codec)
    with ThreadPoolExecutor(max_workers=2) as workers:
        sending = workers.submit(send)
        changing = workers.submit(change)
        assert sending.result(timeout=10) in (201, 401, 403, 404)
        changing.result(timeout=10)
    with factory.begin() as session:
        assert session.get(Message, unrelated) is not None
        if operation.startswith("delete"):
            assert session.scalar(select(Message).where(Message.sender_id == a, Message.recipient_id == b)) is None
        with pytest.raises(HTTPException):
            send_message(session, a, b, "after change committed")
