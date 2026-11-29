"""Messaging's serialized HTTP/security contract on PostgreSQL."""

import datetime
from unittest.mock import Mock

import pytest
from sqlalchemy import delete, func, select
from sqlalchemy.exc import IntegrityError

from app import messaging
from app.auth.constants import SESSION_COOKIE_NAME
from app.auth.sessions import end_session, start_session
from app.db.models import Block, Friendship, Message, Profile, User, UserSession
from app.main import app
from app.realtime.notifications import get_messages_notifier
from test_privacy_deletion import mailer, request_token, confirm

URL = "/api/v1/messages"


@pytest.fixture
def people(session, client):
    users = [User(email=f"person{i}@messaging.test", password_hash="unused",
                  profile=Profile(display_name=f"Person {i}")) for i in range(4)]
    session.add_all(users)
    session.flush()
    ids = [user.id for user in users]
    tokens = [start_session(session, user) for user in users]
    session.add_all([Friendship(requester_id=ids[0], addressee_id=ids[1], status="accepted"),
                     Friendship(requester_id=ids[2], addressee_id=ids[0], status="accepted"),
                     Friendship(requester_id=ids[2], addressee_id=ids[3], status="accepted")])
    session.commit()
    client.cookies.set(SESSION_COOKIE_NAME, tokens[0])
    return ids, tokens


def login(client, token):
    client.cookies.clear()
    client.cookies.set(SESSION_COOKIE_NAME, token)


def post(client, peer, body="Hello"):
    return client.post(f"{URL}/{peer}", json={"body": body})


@pytest.mark.parametrize("method,path", [("get", "/conversations"), ("get", "/1"), ("post", "/1")])
@pytest.mark.parametrize("state", ["missing", "unknown", "expired", "revoked", "deleted", "hard_deleted"])
def test_live_session_required(session, client, people, method, path, state):
    ids, tokens = people
    if state == "missing":
        client.cookies.clear()
    elif state == "unknown":
        login(client, "unknown")
    elif state == "expired":
        session.scalar(select(UserSession).where(UserSession.user_id == ids[0])).expires_at = datetime.datetime.now(datetime.timezone.utc) - datetime.timedelta(days=1)
    elif state == "revoked":
        end_session(session, tokens[0])
    elif state == "deleted":
        session.get(User, ids[0]).deleted_at = func.now()
    else:
        session.execute(delete(User).where(User.id == ids[0]))
    session.commit()
    response = client.request(method, URL + path, **({"json": {"body": "hello"}} if method == "post" else {}))
    assert response.status_code == 401
    assert response.headers["cache-control"] == "no-store"


def test_two_way_persistence_plain_text_and_allowlists(session, client, people):
    ids, tokens = people
    response = post(client, ids[1], "  <script>alert('x')</script> 🎵  ")
    assert response.status_code == 201
    first = response.json()
    assert set(first) == {"id", "sender_id", "recipient_id", "body", "created_at"}
    assert first["sender_id"] == ids[0] and first["recipient_id"] == ids[1]
    assert first["body"] == "<script>alert('x')</script> 🎵"
    assert datetime.datetime.fromisoformat(first["created_at"]).tzinfo is not None
    assert response.headers["cache-control"] == "no-store"
    login(client, tokens[1])
    second = post(client, ids[0], "Reply").json()
    response = client.get(f"{URL}/{ids[0]}")
    assert response.status_code == 200
    assert response.json()["messages"] == [second, first]
    assert response.json()["participant"] == {"id": ids[0], "display_name": "Person 0", "avatar_url": "/api/v1/avatars/default"}
    assert response.json()["can_send"] is True
    assert response.json()["next_before_id"] is None
    # A fresh login and expired ORM cache still see persisted history.
    end_session(session, tokens[0])
    new_token = start_session(session, session.get(User, ids[0]))
    session.commit()
    session.expire_all()
    login(client, new_token)
    assert client.get(f"{URL}/{ids[1]}").json()["messages"] == [second, first]
    assert session.get(Message, first["id"]).body == first["body"]


def test_empty_history_for_friend_and_nonfriend(client, people):
    ids, _ = people
    assert client.get(URL + "/conversations").json() == {"conversations": [], "next_after_user_id": None}
    for peer, can_send in [(ids[1], True), (ids[3], False)]:
        result = client.get(f"{URL}/{peer}")
        assert result.status_code == 200
        assert result.json()["messages"] == []
        assert result.json()["can_send"] is can_send
        assert result.json()["next_before_id"] is None


@pytest.mark.parametrize("field", ["sender_id", "recipient_id", "user_id", "created_at", "id"])
def test_sender_and_server_fields_cannot_be_supplied(client, people, field):
    ids, _ = people
    result = client.post(f"{URL}/{ids[1]}", json={"body": "hello", field: ids[2]})
    assert result.status_code == 422
    assert result.json() == {"detail": "Invalid messaging request"}
    assert client.get(f"{URL}/{ids[1]}").json()["messages"] == []


def test_third_party_cannot_select_another_pair_or_use_its_cursor(client, people):
    ids, tokens = people
    first = post(client, ids[1]).json()
    login(client, tokens[2])
    for peer in ids[:2]:
        response = client.get(f"{URL}/{peer}", params={"sender_id": ids[0], "recipient_id": ids[1], "user_id": ids[0]})
        assert response.status_code == 200
        assert response.json()["messages"] == []
        for cursor in (first["id"], messaging.MAX_ID):
            response = client.get(f"{URL}/{peer}", params={"before_id": cursor})
            assert (response.status_code, response.json()) == (404, {"detail": "Not found"})
    assert client.get(URL + "/conversations", params={"user_id": ids[0]}).json()["conversations"] == []


@pytest.mark.parametrize("body", ["", " ", "\n\t", "\u2003\u00a0", "x" * 1001, "🎵" * 1001, "hi\x00there", None, 12, True, [], {}])
def test_invalid_content_is_safe_422(client, people, body):
    ids, _ = people
    response = post(client, ids[1], body)
    assert response.status_code == 422
    assert response.json() == {"detail": "Invalid messaging request"}


@pytest.mark.parametrize("raw", ['{', '{}', '[]', '{"body":"\\ud800"}'])
def test_malformed_or_unencodable_json(client, people, raw):
    ids, _ = people
    response = client.post(f"{URL}/{ids[1]}", content=raw, headers={"content-type": "application/json"})
    assert response.status_code == 422


@pytest.mark.parametrize("body", ["x" * 1000, "🎵" * 1000, "é" * 1000, "line 1\nline 2", "'; DROP TABLE messages; --"])
def test_valid_unicode_plain_text_boundaries(client, people, body):
    ids, _ = people
    response = post(client, ids[1], body)
    assert response.status_code == 201
    assert response.json()["body"] == body
    assert client.get(f"{URL}/{ids[1]}").json()["messages"] == [response.json()]


@pytest.mark.parametrize("value", ["bad", "0", "-1", str(2**63)])
@pytest.mark.parametrize("method", ["get", "post"])
def test_invalid_peer_id(client, people, value, method):
    assert client.request(method, f"{URL}/{value}", **({"json": {"body": "hi"}} if method == "post" else {})).status_code == 422


@pytest.mark.parametrize("state", ["missing", "soft_deleted", "hard_deleted", "self"])
def test_unavailable_recipients(session, client, people, state):
    ids, _ = people
    peer = ids[1]
    if state == "missing":
        peer = messaging.MAX_ID
    elif state == "self":
        peer = ids[0]
    elif state == "soft_deleted":
        session.get(User, peer).deleted_at = func.now()
    else:
        session.execute(delete(User).where(User.id == peer))
    session.commit()
    for response in (post(client, peer), client.get(f"{URL}/{peer}")):
        assert response.status_code == (422 if state == "self" else 404)


@pytest.mark.parametrize("status", ["pending", "declined", "removed"])
def test_friendship_required_only_for_sending(session, client, people, status):
    ids, _ = people
    saved = post(client, ids[1]).json()
    row = session.scalar(select(Friendship).where(Friendship.requester_id == ids[0], Friendship.addressee_id == ids[1]))
    if status == "removed":
        session.delete(row)
    else:
        row.status = status
    session.commit()
    assert post(client, ids[1]).status_code == 403
    history = client.get(f"{URL}/{ids[1]}").json()
    assert history["messages"] == [saved] and history["can_send"] is False
    listed = client.get(URL + "/conversations").json()["conversations"]
    assert listed[0]["last_message"] == saved and listed[0]["can_send"] is False


@pytest.mark.parametrize("reverse", [False, True])
def test_block_hides_history_and_prevents_sends_in_both_directions(session, client, people, reverse):
    ids, _ = people
    saved = post(client, ids[1]).json()
    # Also exercise an inconsistent accepted friendship plus block: block wins.
    pair = (ids[1], ids[0]) if reverse else (ids[0], ids[1])
    session.add(Block(blocker_id=pair[0], blocked_id=pair[1]))
    session.commit()
    for response in (post(client, ids[1]), client.get(f"{URL}/{ids[1]}")):
        assert response.status_code == (404 if reverse else 409)
    assert client.get(URL + "/conversations").json()["conversations"] == []
    assert session.get(Message, saved["id"]) is not None


def test_real_block_unblock_and_unfriend_endpoints(client, people):
    ids, _ = people
    saved = post(client, ids[1]).json()
    assert client.post(f"/api/v1/friends/block/{ids[1]}").status_code == 200
    assert post(client, ids[1]).status_code == 409
    assert client.post(f"/api/v1/friends/unblock/{ids[1]}").status_code == 200
    assert post(client, ids[1]).status_code == 403
    assert client.get(f"{URL}/{ids[1]}").json()["messages"] == [saved]
    assert client.delete(f"/api/v1/friends/{ids[2]}").status_code == 200
    assert post(client, ids[2]).status_code == 403


def test_history_cursor_is_stable_with_ties_and_new_messages(session, client, people):
    ids, _ = people
    saved = [post(client, ids[1], str(i)).json() for i in range(4)]
    old = datetime.datetime(2020, 1, 1, tzinfo=datetime.timezone.utc)
    # An older ID with a newer timestamp proves ordering uses both fields.
    for index, row in enumerate(saved):
        session.get(Message, row["id"]).created_at = old + datetime.timedelta(days=1 if index == 0 else 0)
    session.commit()
    first = client.get(f"{URL}/{ids[1]}", params={"limit": 2}).json()
    assert [row["id"] for row in first["messages"]] == [saved[0]["id"], saved[3]["id"]]
    post(client, ids[1], "arrives while paging")
    second = client.get(f"{URL}/{ids[1]}", params={"limit": 2, "before_id": first["next_before_id"]}).json()
    assert [row["id"] for row in second["messages"]] == [saved[2]["id"], saved[1]["id"]]
    assert second["next_before_id"] is None
    assert client.get(f"{URL}/{ids[1]}", params={"before_id": saved[1]["id"]}).json()["messages"] == []


def test_conversation_pagination_is_participant_order_and_excludes_others(session, client, people):
    ids, tokens = people
    first = post(client, ids[1]).json()
    second = post(client, ids[2]).json()
    login(client, tokens[2])
    post(client, ids[3], "unrelated")
    login(client, tokens[0])
    result = client.get(URL + "/conversations", params={"limit": 1}).json()
    assert result["conversations"][0]["last_message"] == first
    assert result["next_after_user_id"] == ids[1]
    post(client, ids[1], "new activity cannot move a conversation between pages")
    result = client.get(URL + "/conversations", params={"limit": 1, "after_user_id": ids[1]}).json()
    assert result["conversations"][0]["last_message"] == second
    assert result["next_after_user_id"] is None
    session.get(User, ids[1]).deleted_at = func.now()
    session.commit()
    assert [row["participant"]["id"] for row in client.get(URL + "/conversations").json()["conversations"]] == [ids[2]]
    assert client.get(URL + "/conversations", params={"after_user_id": ids[2]}).json()["conversations"] == []


@pytest.mark.parametrize("field,value", [("limit", 0), ("limit", -1), ("limit", 101), ("limit", "bad"), ("cursor", 0), ("cursor", -1), ("cursor", 2**63), ("cursor", "bad")])
@pytest.mark.parametrize("listing", [False, True])
def test_pagination_validation(client, people, field, value, listing):
    ids, _ = people
    path = "/conversations" if listing else f"/{ids[1]}"
    if field == "cursor":
        field = "after_user_id" if listing else "before_id"
    assert client.get(URL + path, params={field: value}).status_code == 422


def test_history_default_and_maximum_bounds(session, client, people):
    ids, _ = people
    session.add_all([Message(sender_id=ids[0], recipient_id=ids[1], body=str(i)) for i in range(101)])
    session.commit()
    assert len(client.get(f"{URL}/{ids[1]}").json()["messages"]) == 50
    assert len(client.get(f"{URL}/{ids[1]}", params={"limit": 100}).json()["messages"]) == 100


@pytest.mark.parametrize("stage", ["flush", "commit", "read"])
def test_database_failure_has_no_event_or_sensitive_logs(session, client, people, monkeypatch, caplog, stage):
    ids, tokens = people
    notify = Mock()
    app.dependency_overrides[get_messages_notifier] = lambda: notify
    secret = "private-message-and-session-" + tokens[0]
    def fail(*args, **kwargs):
        raise IntegrityError("INSERT " + secret, {"body": secret}, Exception("DETAIL " + secret))
    if stage == "read":
        monkeypatch.setattr(messaging, "history", fail)
        response = client.get(f"{URL}/{ids[1]}")
    else:
        monkeypatch.setattr(session, stage, fail)
        response = post(client, ids[1], secret)
    assert response.status_code == 503
    assert response.json() == {"detail": "Messaging temporarily unavailable"}
    assert "Messaging database operation failed" in caplog.text
    assert secret not in caplog.text and secret not in response.text
    notify.assert_not_called()
    monkeypatch.undo()
    assert session.scalar(select(Message).where(Message.sender_id == ids[0])) is None


def test_api_messages_follow_existing_gdpr_export_and_confirmed_erasure(session, client, people, mailer):
    ids, tokens = people
    sent = post(client, ids[1], "sent").json()
    login(client, tokens[1])
    received = post(client, ids[0], "received").json()
    login(client, tokens[2])
    unrelated = post(client, ids[3], "unrelated").json()
    login(client, tokens[0])
    challenge = request_token(client, mailer)
    assert confirm(client, challenge, "CANCEL").status_code == 422
    exported = client.post("/api/v1/privacy/export")
    assert exported.status_code == 200
    assert {row["id"] for row in exported.json()["messages"]} == {sent["id"], received["id"]}
    assert confirm(client, challenge).status_code == 204
    assert session.get(Message, sent["id"]) is None
    assert session.get(Message, received["id"]) is None
    assert session.get(Message, unrelated["id"]) is not None
    login(client, tokens[0])
    assert client.get(URL + "/conversations").status_code == 401
    login(client, tokens[2])
    assert client.get(f"{URL}/{ids[3]}").json()["messages"] == [unrelated]


def test_query_parameters_cannot_impersonate_a_sender(client, people):
    ids, _ = people
    result = client.post(f"{URL}/{ids[1]}", params={"sender_id": ids[2], "recipient_id": ids[3]}, json={"body": "Hello"})
    assert result.status_code == 201
    assert result.json()["sender_id"] == ids[0]
    assert result.json()["recipient_id"] == ids[1]


def test_conversation_default_and_maximum_bounds(session, client, people):
    ids, _ = people
    peers = [User(email=f"page{i}@messaging.test", password_hash="unused") for i in range(101)]
    session.add_all(peers)
    session.flush()
    session.add_all([Message(sender_id=ids[0], recipient_id=peer.id, body="history") for peer in peers])
    session.commit()
    assert len(client.get(URL + "/conversations").json()["conversations"]) == 50
    result = client.get(URL + "/conversations", params={"limit": 100}).json()
    assert len(result["conversations"]) == 100
    final = client.get(URL + "/conversations", params={"after_user_id": result["next_after_user_id"]}).json()
    assert len(final["conversations"]) == 1 and final["next_after_user_id"] is None
