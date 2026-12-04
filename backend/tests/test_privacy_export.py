"""The export route is scoped to the logged-in user and has a small public schema."""

import base64
import io
import json

import pytest
from PIL import Image
from sqlalchemy import select

from app.auth.constants import SESSION_COOKIE_NAME
from app.auth.sessions import start_session
from app.crud.api_key import create_api_key
from app.db.models import (
    ApiKey, Avatar, Block, Friendship, Message, Notification, OAuthAccount, Profile, Song, Top10Comment,
    Top10Entry, Top10Reaction, User,
)
from app.mail import MailDeliveryError, get_mailer
from app.main import app

URL = "/api/v1/privacy/export"
AVATAR_URL = "/api/v1/profiles/me/avatar"


def upload_avatar(client, color):
    buffer = io.BytesIO()
    Image.new("RGB", (80, 60), color).save(buffer, "PNG")
    response = client.put(AVATAR_URL, files={"file": ("avatar.png", buffer.getvalue(), "image/png")})
    assert response.status_code == 200
    return response.json()["avatar_url"]


def exported_avatar_bytes(exported):
    avatar = exported["avatar"]
    assert set(avatar) == {"media_type", "encoding", "data"}
    assert avatar["media_type"] == "image/webp"
    assert avatar["encoding"] == "base64"
    return base64.b64decode(avatar["data"], validate=True)


class RecordingMailer:
    def __init__(self, fail=False):
        self.fail = fail
        self.recipients = []
        self.messages = []

    def send(self, recipient, subject, body):
        self.messages.append((recipient, subject, body))

    def send_export_confirmation(self, recipient):
        self.recipients.append(recipient)
        if self.fail:
            raise MailDeliveryError("private SMTP failure details")


@pytest.fixture
def mailer(client):
    fake = RecordingMailer()
    app.dependency_overrides[get_mailer] = lambda: fake
    return fake


def make_user(session, email, name):
    user = User(email=email, password_hash=f"secret-hash-{name}")
    user.profile = Profile(display_name=name, bio=f"{name}'s biography")
    session.add(user)
    session.flush()
    return user


def log_in(session, client, user):
    client.cookies.set(SESSION_COOKIE_NAME, start_session(session, user))
    session.commit()


def test_anonymous_export_is_refused_without_sending_email(client, mailer):
    response = client.post(URL)
    assert response.status_code == 401
    assert mailer.recipients == []


def test_empty_export_is_readable_versioned_and_delivered_to_account_email(session, client, mailer):
    alice = make_user(session, "alice@privacy.test", "Alice")
    log_in(session, client, alice)

    response = client.post(URL)

    assert response.status_code == 200
    assert response.headers["content-type"] == "application/json"
    assert response.headers["cache-control"] == "no-store"
    assert response.headers["content-disposition"] == 'attachment; filename="myplaylist-data.json"'
    assert response.headers["x-content-type-options"] == "nosniff"
    assert response.headers["x-confirmation-email"] == "sent"
    assert response.content.endswith(b"\n")
    assert b"\n  \"account\"" in response.content
    exported = json.loads(response.content)
    assert exported["format_version"] == 7
    assert exported["exported_at"]
    assert exported["account"]["email"] == "alice@privacy.test"
    assert set(exported["account"]) == {
        "id", "email", "failed_login_count", "locked_until",
        "deleted_at", "created_at", "updated_at",
    }
    assert exported["profile"]["display_name"] == "Alice"
    assert exported["profile"]["avatar_url"] == "/api/v1/avatars/default"
    assert exported["avatar"] is None
    assert exported["deletion_request"] is None
    for section in ("top10", "friendships", "blocks", "authored_comments", "reactions", "received_notifications", "messages", "api_keys", "oauth_accounts"):
        assert exported[section] == []
    assert mailer.recipients == ["alice@privacy.test"]


def test_uploaded_avatar_exports_exact_stored_normalized_webp(session, client, mailer):
    alice = make_user(session, "alice@privacy.test", "Alice")
    log_in(session, client, alice)
    avatar_url = upload_avatar(client, (215, 40, 25))
    stored = session.scalar(select(Avatar.data).where(Avatar.user_id == alice.id))

    response = client.post(URL)

    assert response.status_code == 200
    assert response.json()["profile"]["avatar_url"] == avatar_url
    exported = exported_avatar_bytes(response.json())
    assert exported == stored
    with Image.open(io.BytesIO(exported)) as image:
        assert image.format == "WEBP"
        assert image.size == (256, 256)


def test_avatar_exports_are_isolated_and_track_replacement_and_removal(session, client, mailer):
    alice = make_user(session, "alice@privacy.test", "Alice")
    bob = make_user(session, "bob@privacy.test", "Bob")
    log_in(session, client, alice)
    upload_avatar(client, (215, 40, 25))
    alice_first = session.scalar(select(Avatar.data).where(Avatar.user_id == alice.id))
    upload_avatar(client, (25, 40, 215))
    alice_current = session.scalar(select(Avatar.data).where(Avatar.user_id == alice.id))
    assert alice_current != alice_first

    log_in(session, client, bob)
    upload_avatar(client, (20, 190, 40))
    bob_current = session.scalar(select(Avatar.data).where(Avatar.user_id == bob.id))
    assert bob_current not in (alice_first, alice_current)

    log_in(session, client, alice)
    alice_export = client.post(URL, params={"user_id": bob.id}, json={"user_id": bob.id}).json()
    assert exported_avatar_bytes(alice_export) == alice_current
    assert exported_avatar_bytes(alice_export) != bob_current
    assert exported_avatar_bytes(alice_export) != alice_first

    log_in(session, client, bob)
    assert exported_avatar_bytes(client.post(URL).json()) == bob_current

    log_in(session, client, alice)
    assert client.delete(AVATAR_URL).status_code == 200
    assert session.scalar(select(Avatar.data).where(Avatar.user_id == alice.id)) is None
    removed = client.post(URL).json()
    assert removed["avatar"] is None
    assert removed["profile"]["avatar_url"] == "/api/v1/avatars/default"

    log_in(session, client, bob)
    assert exported_avatar_bytes(client.post(URL).json()) == bob_current


def test_populated_export_is_scoped_and_excludes_secrets(session, client, mailer):
    alice = make_user(session, "alice@privacy.test", "Álice")
    bob = make_user(session, "bob@privacy.test", "Bob")
    carol = make_user(session, "carol@privacy.test", "Carol")
    alice_id, bob_id, carol_id = alice.id, bob.id, carol.id
    song = Song(provider="spotify", provider_id="track-one", title="Café", artist="Artist")
    session.add(song)
    session.flush()
    session.add_all([
        Top10Entry(user_id=alice_id, song_id=song.id, rank=1),
        Friendship(requester_id=alice_id, addressee_id=bob_id, status="accepted"),
        Block(blocker_id=alice_id, blocked_id=carol_id),
        Block(blocker_id=carol_id, blocked_id=alice_id),
        Top10Comment(top10_owner_id=bob_id, author_id=alice_id, body="My own comment"),
        Top10Comment(top10_owner_id=alice_id, author_id=bob_id, body="Other user's private comment"),
        Top10Reaction(top10_owner_id=bob_id, author_id=alice_id, reaction="like"),
        Top10Reaction(top10_owner_id=alice_id, author_id=bob_id, reaction="dislike"),
        Notification(recipient_id=alice_id, actor_id=bob_id, event_type="comment.created", message="Unexpected private text", event_key="private:source:1"),
        Notification(recipient_id=bob_id, actor_id=alice_id, event_type="comment.created", message="Bob private notification", event_key="private:source:2"),
    ])
    log_in(session, client, alice)

    response = client.post(URL, params={"user_id": bob_id}, json={"user_id": bob_id})
    assert response.status_code == 200
    body = response.text
    exported = response.json()
    assert exported["account"]["id"] == alice_id
    assert exported["profile"]["display_name"] == "Álice"
    assert exported["top10"][0]["song"]["title"] == "Café"
    assert len(exported["friendships"]) == 1
    assert exported["friendships"][0]["other_user_id"] == bob_id
    assert exported["friendships"][0]["direction"] == "sent"
    assert exported["friendships"][0]["status"] == "accepted"
    assert [row["blocked_user_id"] for row in exported["blocks"]] == [carol_id]
    assert [row["body"] for row in exported["authored_comments"]] == ["My own comment"]
    assert [row["reaction"] for row in exported["reactions"]] == ["like"]
    assert exported["received_notifications"][0]["message"] == "Someone commented on your Top 10."
    assert set(exported["received_notifications"][0]) == {"id", "event_type", "message", "created_at", "read_at"}
    assert len(exported["received_notifications"]) == 1
    for private in (
        "bob@privacy.test", "carol@privacy.test", "secret-hash-Álice",
        "Other user's private comment", "Bob private notification",
        "Unexpected private text", "private:source",
        "token_hash", "password_hash", "event_key", "actor_id",
    ):
        assert private not in body
    assert mailer.recipients == ["alice@privacy.test"]

    client.cookies.set(SESSION_COOKIE_NAME, start_session(session, bob))
    session.commit()
    bob_export = client.post(URL).json()
    assert bob_export["account"]["id"] == bob_id
    assert bob_export["account"]["email"] == "bob@privacy.test"
    assert "My own comment" not in json.dumps(bob_export)
    assert mailer.recipients == ["alice@privacy.test", "bob@privacy.test"]


def test_message_export_includes_both_directions_once_and_excludes_other_conversations(session, client, mailer):
    alice = make_user(session, "alice@privacy.test", "Alice")
    bob = make_user(session, "bob@privacy.test", "Bob")
    carol = make_user(session, "carol@privacy.test", "Carol")
    dave = make_user(session, "dave@privacy.test", "Dave")
    alice_id, bob_id, carol_id, dave_id = alice.id, bob.id, carol.id, dave.id
    rows = [
        Message(sender_id=alice_id, recipient_id=bob_id, body="Hello Bob 🎵"),
        Message(sender_id=bob_id, recipient_id=alice_id, body="Hello Alice"),
        Message(sender_id=alice_id, recipient_id=carol_id, body="Hello Carol"),
        Message(sender_id=carol_id, recipient_id=alice_id, body="Hi Alice"),
        Message(sender_id=bob_id, recipient_id=carol_id, body="Bob and Carol secret"),
        Message(sender_id=dave_id, recipient_id=bob_id, body="Dave and Bob secret"),
    ]
    session.add_all(rows)
    session.flush()
    expected = {row.id for row in rows[:4]}
    unrelated = {row.id for row in rows[4:]}
    log_in(session, client, alice)

    response = client.post(URL, params={"user_id": bob_id}, json={"user_id": bob_id})

    assert response.status_code == 200
    exported = response.json()
    messages = exported["messages"]
    assert len(messages) == 4
    assert {row["id"] for row in messages} == expected
    assert not ({row["id"] for row in messages} & unrelated)
    assert {row["body"] for row in messages} == {
        "Hello Bob 🎵", "Hello Alice", "Hello Carol", "Hi Alice",
    }
    assert all(set(row) == {"id", "sender_id", "recipient_id", "body", "created_at"} for row in messages)
    assert all(row["created_at"] and row["created_at"].endswith("+00:00") for row in messages)
    assert all(alice_id in (row["sender_id"], row["recipient_id"]) for row in messages)
    assert "Bob and Carol secret" not in response.text
    assert "Dave and Bob secret" not in response.text
    assert "password_hash" not in response.text
    assert mailer.recipients == ["alice@privacy.test"]

    log_in(session, client, bob)
    bob_messages = client.post(URL).json()["messages"]
    assert {row["id"] for row in bob_messages} == {rows[0].id, rows[1].id, rows[4].id, rows[5].id}
    assert all(bob_id in (row["sender_id"], row["recipient_id"]) for row in bob_messages)


def test_export_lists_only_this_users_linked_oauth_accounts(session, client, mailer):
    alice = make_user(session, "alice@privacy.test", "Alice")
    bob = make_user(session, "bob@privacy.test", "Bob")
    session.add_all([
        OAuthAccount(provider="42", provider_id="1001", user_id=alice.id),
        OAuthAccount(provider="42", provider_id="2002", user_id=bob.id),
    ])
    log_in(session, client, alice)

    exported = client.post(URL).json()

    assert [
        {"provider": row["provider"], "provider_id": row["provider_id"]}
        for row in exported["oauth_accounts"]
    ] == [{"provider": "42", "provider_id": "1001"}]
    assert set(exported["oauth_accounts"][0]) == {"provider", "provider_id", "created_at"}
    assert exported["oauth_accounts"][0]["created_at"]


def test_export_includes_api_key_metadata_without_secrets(session, client, mailer):
    alice = make_user(session, "alice@privacy.test", "Alice")
    bob = make_user(session, "bob@privacy.test", "Bob")
    alice_key, alice_raw = create_api_key(session, alice.id, "Alice's key")
    bob_key, bob_raw = create_api_key(session, bob.id, "Bob's key")
    log_in(session, client, alice)

    exported = client.post(URL).json()

    assert len(exported["api_keys"]) == 1
    key_data = exported["api_keys"][0]
    assert key_data["id"] == alice_key.id
    assert key_data["label"] == "Alice's key"
    assert set(key_data) == {"id", "label", "created_at", "last_used_at", "revoked_at"}
    assert key_data["created_at"]
    body = client.post(URL).text
    assert alice_raw not in body
    assert bob_raw not in body
    assert "key_hash" not in body
    assert "Bob's key" not in body


def test_deleted_user_api_keys_are_cascaded_and_fail_auth(session, client, mailer, monkeypatch):
    import re
    from fastapi.testclient import TestClient
    monkeypatch.setenv("PRIVACY_TOKEN_SECRET", "test-deletion-secret-long-enough-for-codec")
    alice = make_user(session, "alice@privacy.test", "Alice")
    api_key, raw_key = create_api_key(session, alice.id, "doomed key")
    key_id = api_key.id
    log_in(session, client, alice)

    # Verify key works before deletion
    b = TestClient(app, base_url="https://testserver")
    res = b.get("/api/public/v1/profiles", headers={"Authorization": f"Bearer {raw_key}"})
    assert res.status_code == 200

    # Real GDPR deletion flow
    requested = client.post("/api/v1/privacy/deletion-request")
    assert requested.status_code == 202
    match = re.search(r"confirm deletion:\n\n([A-Za-z0-9_.-]+)\n\n", mailer.messages[-1][2])
    assert match is not None
    confirmed = client.post(
        "/api/v1/privacy/deletion-confirm",
        json={"token": match.group(1), "confirmation": "DELETE"},
    )
    assert confirmed.status_code == 204

    # Key row should be gone (CASCADE)
    session.expire_all()
    assert session.get(ApiKey, key_id) is None

    # Old key returns 401 via HTTP
    res = b.get("/api/public/v1/profiles", headers={"Authorization": f"Bearer {raw_key}"})
    assert res.status_code == 401


def test_email_failure_still_returns_export_without_logging_sensitive_details(session, client, mailer, caplog):
    alice = make_user(session, "alice@privacy.test", "Alice")
    log_in(session, client, alice)
    mailer.fail = True

    response = client.post(URL)

    assert response.status_code == 200
    assert response.json()["account"]["email"] == "alice@privacy.test"
    assert response.headers["cache-control"] == "no-store"
    assert response.headers["x-confirmation-email"] == "failed"
    assert "content-disposition" in response.headers
    assert "private SMTP failure details" not in caplog.text
    assert "alice@privacy.test" not in caplog.text
    assert "Data export confirmation email delivery failed" in caplog.text
    assert mailer.recipients == ["alice@privacy.test"]
