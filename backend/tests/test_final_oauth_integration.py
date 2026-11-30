"""Combined OAuth and avatar export regression checks."""

import base64
import io
import re

import pytest
from PIL import Image
from sqlalchemy import select

from app.auth.constants import SESSION_COOKIE_NAME
from app.auth.sessions import start_session, user_for_token
from app.db.models import Avatar, OAuthAccount, Profile, User, UserSession
from app.mail import get_mailer
from app.main import app


class RecordingMailer:
    def __init__(self):
        self.messages = []

    def send(self, recipient, subject, body):
        self.messages.append((recipient, subject, body))

    def send_export_confirmation(self, recipient):
        self.send(recipient, "Export confirmation", "Synthetic confirmation")


@pytest.fixture
def mailer(client, monkeypatch):
    fake = RecordingMailer()
    app.dependency_overrides[get_mailer] = lambda: fake
    monkeypatch.setenv("PRIVACY_TOKEN_SECRET", "synthetic-final-acceptance-secret-long-enough")
    return fake


def make_oauth_only_user(session, provider_id):
    user = User(email=f"oauth-{provider_id}@example.test", password_hash=None)
    user.profile = Profile(display_name=f"OAuth {provider_id}")
    session.add(user)
    session.flush()
    session.add(OAuthAccount(provider="42", provider_id=provider_id, user_id=user.id))
    session.flush()
    return user


def test_version_four_export_contains_avatar_and_oauth_identity(session, client, mailer):
    user = make_oauth_only_user(session, "synthetic-export-identity")
    token = start_session(session, user)
    client.cookies.set(SESSION_COOKIE_NAME, token)
    session.commit()

    image = io.BytesIO()
    Image.new("RGB", (64, 64), (15, 90, 150)).save(image, "PNG")
    assert client.put(
        "/api/v1/profiles/me/avatar",
        files={"file": ("synthetic.png", image.getvalue(), "image/png")},
    ).status_code == 200
    stored = session.scalar(select(Avatar.data).where(Avatar.user_id == user.id))

    response = client.post("/api/v1/privacy/export")
    assert response.status_code == 200
    exported = response.json()
    assert exported["format_version"] == 4
    assert exported["avatar"]["media_type"] == "image/webp"
    assert exported["avatar"]["encoding"] == "base64"
    assert base64.b64decode(exported["avatar"]["data"], validate=True) == stored
    assert [(row["provider"], row["provider_id"]) for row in exported["oauth_accounts"]] == [
        ("42", "synthetic-export-identity")
    ]
    assert "password_hash" not in response.text


def test_oauth_only_deletion_revokes_all_sessions_and_removes_identity(session, client, mailer):
    user = make_oauth_only_user(session, "synthetic-delete-identity")
    user_id = user.id
    first = start_session(session, user)
    second = start_session(session, user)
    client.cookies.set(SESSION_COOKIE_NAME, first)
    session.commit()

    image = io.BytesIO()
    Image.new("RGB", (64, 64), (15, 90, 150)).save(image, "PNG")
    assert client.put(
        "/api/v1/profiles/me/avatar",
        files={"file": ("synthetic.png", image.getvalue(), "image/png")},
    ).status_code == 200
    assert session.scalar(select(Avatar.data).where(Avatar.user_id == user_id)) is not None

    requested = client.post("/api/v1/privacy/deletion-request")
    assert requested.status_code == 202
    match = re.search(r"confirm deletion:\n\n([A-Za-z0-9_.-]+)\n\n", mailer.messages[-1][2])
    assert match is not None
    confirmed = client.post(
        "/api/v1/privacy/deletion-confirm",
        json={"token": match.group(1), "confirmation": "DELETE"},
    )
    assert confirmed.status_code == 204

    session.expire_all()
    assert session.get(User, user_id) is None
    assert session.get(OAuthAccount, ("42", "synthetic-delete-identity")) is None
    assert session.scalar(select(Avatar.data).where(Avatar.user_id == user_id)) is None
    assert session.scalars(select(UserSession).where(UserSession.user_id == user_id)).all() == []
    assert user_for_token(session, first) is None
    assert user_for_token(session, second) is None
    for token in (first, second):
        client.cookies.set(SESSION_COOKIE_NAME, token)
        assert client.get("/api/v1/auth/me").status_code == 401
