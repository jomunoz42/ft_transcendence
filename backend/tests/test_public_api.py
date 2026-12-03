"""Public API: key management, authentication, rate limiting, and all endpoints."""

import pytest
from unittest.mock import patch
from fastapi.testclient import TestClient

from app.main import app

API = "/api/v1"
PUBLIC = "/api/public/v1"
ALICE = {"email": "alice@x.com", "password": "hunter22", "display_name": "Alice"}
BOB = {"email": "bob@x.com", "password": "hunter33", "display_name": "Bob"}


def browser() -> TestClient:
    return TestClient(app, base_url="https://testserver")


@pytest.fixture
def alice(client):
    client.post(f"{API}/auth/register", json=ALICE)
    client.post(f"{API}/auth/login", json={"email": ALICE["email"], "password": ALICE["password"]})
    return client


@pytest.fixture
def alice_key(alice):
    """Alice with an API key. Returns (client, raw_key, alice_user_id)."""
    res = alice.post(f"{API}/api-keys", json={"label": "test key"})
    assert res.status_code == 200
    key = res.json()["key"]
    me = alice.get(f"{API}/auth/me").json()
    return alice, key, me["id"]


@pytest.fixture
def bob(client):
    b = browser()
    b.post(f"{API}/auth/register", json=BOB)
    b.post(f"{API}/auth/login", json={"email": BOB["email"], "password": BOB["password"]})
    return b


# --- Key Management (session-auth) ---

def test_create_api_key(alice):
    res = alice.post(f"{API}/api-keys", json={"label": "my key"})
    assert res.status_code == 200
    body = res.json()
    assert "key" in body
    assert body["label"] == "my key"
    assert body["id"] is not None


def test_list_api_keys(alice):
    alice.post(f"{API}/api-keys", json={"label": "key1"})
    alice.post(f"{API}/api-keys", json={"label": "key2"})
    res = alice.get(f"{API}/api-keys")
    assert res.status_code == 200
    keys = res.json()
    assert len(keys) == 2
    assert "key" not in keys[0]  # raw key not exposed in list


def test_revoke_api_key(alice):
    key_id = alice.post(f"{API}/api-keys", json={"label": "revoke me"}).json()["id"]
    res = alice.delete(f"{API}/api-keys/{key_id}")
    assert res.status_code == 200
    keys = alice.get(f"{API}/api-keys").json()
    assert any(k["revoked_at"] is not None for k in keys)


def test_revoked_key_cannot_authenticate(alice):
    res = alice.post(f"{API}/api-keys", json={"label": "temp"})
    key = res.json()["key"]
    key_id = res.json()["id"]
    alice.delete(f"{API}/api-keys/{key_id}")
    res = browser().get(f"{PUBLIC}/profiles", headers={"Authorization": f"Bearer {key}"})
    assert res.status_code == 401


# --- Authentication ---

def test_no_auth_returns_401():
    res = browser().get(f"{PUBLIC}/profiles")
    assert res.status_code == 401


def test_bad_key_returns_401():
    res = browser().get(f"{PUBLIC}/profiles", headers={"Authorization": "Bearer bad-key"})
    assert res.status_code == 401


def test_valid_key_returns_200(alice_key):
    _, key, _ = alice_key
    res = browser().get(f"{PUBLIC}/profiles", headers={"Authorization": f"Bearer {key}"})
    assert res.status_code == 200


# --- Rate Limiting ---

def test_rate_limit_returns_429(alice_key):
    _, key, _ = alice_key
    headers = {"Authorization": f"Bearer {key}"}
    with patch("app.auth.rate_limit.MAX_REQUESTS", 3):
        for _ in range(3):
            res = browser().get(f"{PUBLIC}/profiles", headers=headers)
            assert res.status_code == 200
        res = browser().get(f"{PUBLIC}/profiles", headers=headers)
        assert res.status_code == 429
        assert "Retry-After" in res.headers


# --- GET /profiles ---

def test_list_profiles(alice_key):
    _, key, _ = alice_key
    res = browser().get(f"{PUBLIC}/profiles", headers={"Authorization": f"Bearer {key}"})
    assert res.status_code == 200
    profiles = res.json()
    assert isinstance(profiles, list)
    assert len(profiles) >= 1
    assert "display_name" in profiles[0]


# --- GET /profiles/{user_id} ---

def test_get_profile(alice_key):
    _, key, user_id = alice_key
    res = browser().get(f"{PUBLIC}/profiles/{user_id}", headers={"Authorization": f"Bearer {key}"})
    assert res.status_code == 200
    assert res.json()["display_name"] == "Alice"


def test_get_nonexistent_profile(alice_key):
    _, key, _ = alice_key
    res = browser().get(f"{PUBLIC}/profiles/999999", headers={"Authorization": f"Bearer {key}"})
    assert res.status_code == 404


# --- GET /search/songs ---

def test_search_songs(alice_key):
    _, key, _ = alice_key
    res = browser().get(f"{PUBLIC}/search/songs", headers={"Authorization": f"Bearer {key}"})
    assert res.status_code == 200
    body = res.json()
    assert "items" in body
    assert "total" in body


# --- Top 10 CRUD ---

def test_top10_full_crud(alice_key):
    _, key, user_id = alice_key
    headers = {"Authorization": f"Bearer {key}"}
    b = browser()

    # POST — add entry
    song = {"provider_id": "pub-api-test-1", "title": "Test Song", "artist": "Test Artist"}
    res = b.post(f"{PUBLIC}/profiles/{user_id}/top10", json={"song": song, "rank": 1}, headers=headers)
    assert res.status_code == 200
    entry_id = res.json()["id"]

    # GET — read back
    res = b.get(f"{PUBLIC}/profiles/{user_id}/top10", headers=headers)
    assert res.status_code == 200
    assert len(res.json()) == 1

    # PUT — change rank
    res = b.put(f"{PUBLIC}/profiles/{user_id}/top10/{entry_id}", json={"rank": 5}, headers=headers)
    assert res.status_code == 200

    # DELETE — remove
    res = b.delete(f"{PUBLIC}/profiles/{user_id}/top10/{entry_id}", headers=headers)
    assert res.status_code == 200

    # Confirm empty
    res = b.get(f"{PUBLIC}/profiles/{user_id}/top10", headers=headers)
    assert res.status_code == 200
    assert len(res.json()) == 0


def test_cannot_modify_another_users_top10(alice_key):
    _, key, _ = alice_key
    headers = {"Authorization": f"Bearer {key}"}
    song = {"provider_id": "pub-api-hack", "title": "Hack", "artist": "Hacker"}
    res = browser().post(f"{PUBLIC}/profiles/999999/top10", json={"song": song, "rank": 1}, headers=headers)
    assert res.status_code == 403


def test_private_top10_not_visible_to_others(alice_key):
    """A non-owner cannot see a private top10 via the public API."""
    alice_client, key, alice_id = alice_key
    # Alice's top10 is private by default (is_top10_public=False)
    headers = {"Authorization": f"Bearer {key}"}
    # Create a second user with their own key
    b = browser()
    b.post(f"{API}/auth/register", json=BOB)
    b.post(f"{API}/auth/login", json={"email": BOB["email"], "password": BOB["password"]})
    bob_key = b.post(f"{API}/api-keys", json={"label": "bob key"}).json()["key"]

    res = browser().get(f"{PUBLIC}/profiles/{alice_id}/top10", headers={"Authorization": f"Bearer {bob_key}"})
    assert res.status_code == 403
