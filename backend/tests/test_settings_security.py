"""POST /settings changes the login itself, so it asks for the current password and ends other sessions on a password change."""

import pytest
from fastapi.testclient import TestClient

from app.auth.constants import SESSION_COOKIE_NAME
from app.auth.sessions import start_session
from app.db.models import OAuthAccount, Profile, User
from app.main import app

API = "/api/v1"
ALICE = {"email": "alice@x.com", "password": "hunter22", "display_name": "Alice"}


def browser() -> TestClient:
    """A separate browser with its own cookie jar."""
    return TestClient(app, base_url="https://testserver")


def logged_in(email: str = ALICE["email"], password: str = ALICE["password"]) -> TestClient:
    """A new browser logged in as Alice."""
    b = browser()
    assert b.post(f"{API}/auth/login", json={"email": email, "password": password}).status_code == 200
    return b


@pytest.fixture
def alice(client):
    """Alice registered and logged in in one browser."""
    browser().post(f"{API}/auth/register", json=ALICE)
    return logged_in()


@pytest.mark.parametrize("change", [{"email": "new@x.com"}, {"password": "brand-new-pass"}])
def test_a_change_without_the_current_password_is_refused(alice, change):
    response = alice.post(f"{API}/settings", json=change)

    assert response.status_code == 422
    assert alice.get(f"{API}/settings").json()["email"] == ALICE["email"]


@pytest.mark.parametrize("change", [{"email": "new@x.com"}, {"password": "brand-new-pass"}])
def test_a_change_with_a_wrong_current_password_is_refused_and_changes_nothing(alice, change):
    response = alice.post(f"{API}/settings", json={**change, "current_password": "not-my-password"})

    assert response.status_code == 403
    assert alice.get(f"{API}/settings").json()["email"] == ALICE["email"]
    logged_in()  # the old password still works


def test_the_right_current_password_changes_the_email(alice):
    response = alice.post(f"{API}/settings", json={"email": "new@x.com", "current_password": ALICE["password"]})

    assert response.status_code == 200
    assert response.json()["email"] == "new@x.com"
    logged_in(email="new@x.com")


def test_a_password_change_ends_every_other_session_and_keeps_this_one(alice):
    other = logged_in()

    response = alice.post(f"{API}/settings", json={"password": "brand-new-pass", "current_password": ALICE["password"]})

    assert response.status_code == 200
    assert alice.get(f"{API}/auth/me").status_code == 200
    assert other.get(f"{API}/auth/me").status_code == 401
    logged_in(password="brand-new-pass")


def test_an_email_change_keeps_other_sessions(alice):
    other = logged_in()

    alice.post(f"{API}/settings", json={"email": "new@x.com", "current_password": ALICE["password"]})

    assert other.get(f"{API}/auth/me").status_code == 200


def test_an_empty_update_needs_no_password(alice):
    assert alice.post(f"{API}/settings", json={}).status_code == 200


@pytest.fixture
def oauth_only(session, client):
    """A user who signed up with 42 (no password hash), logged in on `client`; returns the user."""
    user = User(email="oauth@x.com", password_hash=None)
    user.profile = Profile(display_name="OAuth")
    session.add(user)
    session.flush()
    session.add(OAuthAccount(provider="42", provider_id="settings-test", user_id=user.id))
    client.cookies.set(SESSION_COOKIE_NAME, start_session(session, user))
    session.commit()
    return user


@pytest.mark.parametrize("change", [
    {"email": "new@x.com"},
    {"password": "brand-new-pass"},
    {"email": "new@x.com", "current_password": "anything"},
    {"password": "brand-new-pass", "current_password": "anything"},
])
def test_an_account_without_a_password_cannot_change_its_login_and_changes_nothing(session, client, oauth_only, change):
    response = client.post(f"{API}/settings", json=change)

    assert response.status_code == 403
    assert response.json()["detail"] == "This account has no password; it signs in with 42"
    session.refresh(oauth_only)
    assert oauth_only.email == "oauth@x.com"
    assert oauth_only.password_hash is None
