"""Committed messages over actual HTTP, PostgreSQL and authenticated /ws."""

import datetime
from contextlib import AsyncExitStack
from unittest.mock import AsyncMock

import pytest
from sqlalchemy import delete, func, select

from app.auth.sessions import end_session, start_session
from app.db.models import Friendship, Message, Notification, Profile, User, UserSession
from app.main import manager
from app.routes.v1.friendships import block_user
from test_notification_delivery import call
from test_realtime_lifecycle import connected, realtime, closed
from test_websocket_postgres import postgres_sessions

pytestmark = pytest.mark.anyio
EVENT = {"type": "messages_changed", "data": {}}


@pytest.fixture
async def messaging_realtime(realtime, monkeypatch):
    factory, tokens, ids = realtime
    monkeypatch.setattr(manager, "SESSION_REVALIDATE_INTERVAL", 60)
    monkeypatch.setattr(manager, "FRIENDSHIP_REFRESH_INTERVAL", 60)
    with factory.begin() as session:
        # Use a pair with no existing presence relationship to the outsiders.
        session.add(Friendship(requester_id=ids[1], addressee_id=ids[2], status="accepted"))
        session.add_all([Profile(user_id=user_id, display_name=f"Person {user_id}") for user_id in ids])
    return factory, tokens, ids


async def send(tokens, ids):
    return await call(tokens[1], "POST", f"/messages/{ids[2]}", json={"body": "private content"})


def stored(factory):
    with factory() as session:
        return session.scalars(select(Message)).all()


async def test_events_reach_both_participants_all_sessions_only_after_commit(messaging_realtime, monkeypatch):
    factory, tokens, ids = messaging_realtime
    with factory.begin() as session:
        second_token = start_session(session, session.get(User, ids[2]))
    original = manager.send_to_user
    delivered = []

    async def check_commit(user_id, event):
        rows = stored(factory)  # Independent connection cannot see an uncommitted insert.
        assert len(rows) == 1
        assert user_id in (rows[0].sender_id, rows[0].recipient_id)
        if event["type"] == "notification":
            with factory() as session:
                notification = session.get(Notification, event["data"]["id"])
                assert notification.recipient_id == rows[0].recipient_id
        else:
            assert event == EVENT
        delivered.append((user_id, event["type"]))
        await original(user_id, event)

    async with AsyncExitStack() as stack:
        actor = await stack.enter_async_context(connected(tokens[1]))
        first = await stack.enter_async_context(connected(tokens[2], [ids[1]]))
        assert (await actor.receive_json())["type"] == "presence"
        second = await stack.enter_async_context(connected(second_token, [ids[1]]))
        outsider = await stack.enter_async_context(connected(tokens[3]))
        monkeypatch.setattr(manager, "send_to_user", check_commit)
        result = await send(tokens, ids)
        assert result.status_code == 201
        assert delivered == [
            (ids[1], "messages_changed"),
            (ids[2], "messages_changed"),
            (ids[2], "notification"),
        ]
        assert await actor.receive_json() == EVENT
        assert actor._outgoing.empty()
        for socket in (first, second):
            assert await socket.receive_json() == EVENT
            assert (await socket.receive_json())["type"] == "notification"
            assert socket._outgoing.empty()
        assert outsider._outgoing.empty()
        # Persistence survives an entirely fresh DB session and REST request.
        response = await call(second_token, "GET", f"/messages/{ids[1]}")
        assert response.json()["messages"] == [result.json()]


async def test_message_notification_is_persisted_for_the_recipient(messaging_realtime):
    _, tokens, ids = messaging_realtime
    assert (await send(tokens, ids)).status_code == 201
    assert (await call(tokens[1], "GET", "/notifications")).json() == []
    notifications = (await call(tokens[2], "GET", "/notifications")).json()
    assert len(notifications) == 1
    assert notifications[0]["actor_id"] == ids[1]
    assert notifications[0]["event_type"] == "message.created"
    assert notifications[0]["message"] == f"New message from Person {ids[1]}."


async def test_reconnect_recovers_offline_and_missed_events(messaging_realtime):
    factory, tokens, ids = messaging_realtime
    first = await send(tokens, ids)
    async with connected(tokens[2]) as socket:
        assert socket._outgoing.empty()  # /ws sends no chat replay, only its snapshot.
        assert (await call(tokens[2], "GET", f"/messages/{ids[1]}")).json()["messages"] == [first.json()]
    second = await send(tokens, ids)
    async with connected(tokens[2]) as socket:
        assert socket._outgoing.empty()
        assert (await call(tokens[2], "GET", f"/messages/{ids[1]}")).json()["messages"] == [second.json(), first.json()]


async def test_delivery_failure_does_not_undo_committed_message_or_log_content(messaging_realtime, monkeypatch, caplog):
    factory, tokens, ids = messaging_realtime
    original = manager.send_to_user
    async def broken_sender(user_id, event):
        if user_id == ids[1]:
            raise RuntimeError("private content " + tokens[1])
        await original(user_id, event)
    async with connected(tokens[2]) as socket:
        monkeypatch.setattr(manager, "send_to_user", broken_sender)
        response = await send(tokens, ids)
        assert response.status_code == 201
        assert len(stored(factory)) == 1
        assert await socket.receive_json() == EVENT
        assert "private content" not in caplog.text and tokens[1] not in caplog.text
        assert "Realtime messaging delivery failed" in caplog.text


async def test_failed_real_insert_generates_no_event(messaging_realtime, monkeypatch):
    factory, tokens, ids = messaging_realtime
    # Force a database constraint failure after normal authorization, not a mocked commit.
    from sqlalchemy import event
    def invalid_body(mapper, connection, target):
        target.body = " "
    event.listen(Message, "before_insert", invalid_body)
    try:
        async with connected(tokens[2]) as socket:
            response = await send(tokens, ids)
            assert response.status_code == 503
            assert socket._outgoing.empty()
            assert stored(factory) == []
    finally:
        event.remove(Message, "before_insert", invalid_body)


@pytest.mark.parametrize("state", ["revoked", "expired"])
async def test_invalid_socket_is_closed_while_other_login_receives_event(messaging_realtime, state):
    factory, tokens, ids = messaging_realtime
    with factory.begin() as session:
        other_token = start_session(session, session.get(User, ids[2]))
    async with AsyncExitStack() as stack:
        stale = await stack.enter_async_context(connected(tokens[2]))
        healthy = await stack.enter_async_context(connected(other_token))
        with factory.begin() as session:
            if state == "revoked":
                end_session(session, tokens[2])
            else:
                session.scalar(select(UserSession).where(UserSession.user_id == ids[2]).order_by(UserSession.id)).expires_at = func.now() - datetime.timedelta(days=1)
        assert (await send(tokens, ids)).status_code == 201
        await closed(stale)
        assert await healthy.receive_json() == EVENT


async def test_broken_tab_does_not_prevent_other_tab_delivery(messaging_realtime, monkeypatch):
    factory, tokens, ids = messaging_realtime
    async with AsyncExitStack() as stack:
        broken = await stack.enter_async_context(connected(tokens[2]))
        transport = next(iter(manager.active_connections[ids[2]]))
        healthy = await stack.enter_async_context(connected(tokens[2]))
        monkeypatch.setattr(transport, "send_json", AsyncMock(side_effect=OSError("private socket detail")))
        assert (await send(tokens, ids)).status_code == 201
        assert await healthy.receive_json() == EVENT
        await closed(broken, 1011)


@pytest.mark.parametrize("change", ["block", "delete"])
async def test_change_after_commit_before_delivery_cannot_leak_message_or_peer(messaging_realtime, monkeypatch, change):
    factory, tokens, ids = messaging_realtime
    original = manager.send_to_user
    changed = False
    async def change_before_delivery(user_id, event):
        nonlocal changed
        if not changed:
            with factory.begin() as session:
                if change == "block":
                    block_user(session, ids[2], ids[1])
                else:
                    session.execute(delete(User).where(User.id == ids[1]))
            changed = True
        await original(user_id, event)
    async with connected(tokens[2]) as socket:
        monkeypatch.setattr(manager, "send_to_user", change_before_delivery)
        assert (await send(tokens, ids)).status_code == 201
        assert await socket.receive_json() == EVENT  # Contains no private content or IDs.
        response = await call(tokens[2], "GET", f"/messages/{ids[1]}")
        assert response.status_code == (409 if change == "block" else 404)
        assert (await call(tokens[2], "GET", "/messages/conversations")).json()["conversations"] == []


async def test_deleted_recipient_sessions_fail_outbound_and_idle_checks(messaging_realtime, monkeypatch):
    factory, tokens, ids = messaging_realtime
    async with connected(tokens[2]) as socket:
        with factory.begin() as session:
            session.execute(delete(User).where(User.id == ids[2]))
        await manager.send_to_user(ids[2], EVENT)
        await closed(socket)
    assert (await send(tokens, ids)).status_code == 404
