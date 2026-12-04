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


def test_rate_limit_expires_after_window(alice_key):
    """After the window passes, the bucket is evicted and requests succeed again."""
    _, key, _ = alice_key
    headers = {"Authorization": f"Bearer {key}"}
    fake_time = [1000.0]
    with patch("app.auth.rate_limit.MAX_REQUESTS", 2), \
         patch("app.auth.rate_limit.time") as mock_time:
        mock_time.monotonic = lambda: fake_time[0]
        for _ in range(2):
            browser().get(f"{PUBLIC}/profiles", headers=headers)
        assert browser().get(f"{PUBLIC}/profiles", headers=headers).status_code == 429
        # Advance clock past the window
        fake_time[0] = 1000.0 + 61
        assert browser().get(f"{PUBLIC}/profiles", headers=headers).status_code == 200


def test_invalid_key_does_not_allocate_bucket():
    """An invalid key returns 401 without creating a rate-limit bucket."""
    from app.auth.rate_limit import _buckets, _lock
    with _lock:
        before = len(_buckets)
    browser().get(f"{PUBLIC}/profiles", headers={"Authorization": "Bearer invalid-key"})
    with _lock:
        assert len(_buckets) == before


def test_concurrent_rate_limit_threshold():
    """Multiple threads hitting the rate limiter — exactly MAX_REQUESTS succeed, rest get 429."""
    import concurrent.futures
    from types import SimpleNamespace
    from fastapi import HTTPException
    from app.auth.rate_limit import _buckets, _lock, rate_limit

    fake_user = SimpleNamespace(id=999_999)
    limit = 5
    total = 20

    # Clean slate for this fake user
    with _lock:
        _buckets.pop(fake_user.id, None)

    def attempt():
        try:
            with patch("app.auth.rate_limit.MAX_REQUESTS", limit):
                rate_limit(user=fake_user)
            return 200
        except HTTPException:
            return 429

    with concurrent.futures.ThreadPoolExecutor(max_workers=total) as pool:
        codes = list(pool.map(lambda _: attempt(), range(total)))

    assert codes.count(200) == limit
    assert codes.count(429) == total - limit

    # Clean up
    with _lock:
        _buckets.pop(fake_user.id, None)


# --- GET /profiles ---

def test_list_profiles(alice_key):
    _, key, _ = alice_key
    res = browser().get(f"{PUBLIC}/profiles", headers={"Authorization": f"Bearer {key}"})
    assert res.status_code == 200
    body = res.json()
    assert "items" in body
    assert "total" in body
    assert "page" in body
    assert len(body["items"]) >= 1
    assert "display_name" in body["items"][0]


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


def test_deleted_user_profile_returns_404(alice_key, session):
    alice_client, alice_api_key, _ = alice_key
    b = browser()
    b.post(f"{API}/auth/register", json=BOB)
    b.post(f"{API}/auth/login", json={"email": BOB["email"], "password": BOB["password"]})
    bob_id = b.get(f"{API}/auth/me").json()["id"]
    # Soft-delete Bob directly in DB
    import datetime
    from app.db.models import User
    bob = session.get(User, bob_id)
    bob.deleted_at = datetime.datetime.now(datetime.timezone.utc)
    session.commit()
    # Alice tries to view deleted Bob
    headers = {"Authorization": f"Bearer {alice_api_key}"}
    assert browser().get(f"{PUBLIC}/profiles/{bob_id}", headers=headers).status_code == 404
    assert browser().get(f"{PUBLIC}/profiles/{bob_id}/top10", headers=headers).status_code == 404


# --- GET /search/songs ---

def test_search_songs(alice_key):
    _, key, _ = alice_key
    res = browser().get(f"{PUBLIC}/search/songs", headers={"Authorization": f"Bearer {key}"})
    assert res.status_code == 200
    body = res.json()
    assert "items" in body
    assert "total" in body


# --- Top 10 CRUD ---

def _create_song(session):
    """Insert a song directly in the DB and return its id."""
    from app.db.models import Song
    song = Song(provider="spotify", provider_id="crud-test-track", title="Test Song", artist="Test Artist")
    session.add(song)
    session.flush()
    return song.id


def test_top10_full_crud(alice_key, session):
    _, key, user_id = alice_key
    headers = {"Authorization": f"Bearer {key}"}
    song_id = _create_song(session)
    session.commit()
    b = browser()

    # POST — add entry using song_id
    res = b.post(f"{PUBLIC}/profiles/me/top10", json={"song_id": song_id, "rank": 1}, headers=headers)
    assert res.status_code == 200
    entry_id = res.json()["id"]

    # GET — read back via /me/top10
    res = b.get(f"{PUBLIC}/profiles/me/top10", headers=headers)
    assert res.status_code == 200
    assert len(res.json()) == 1

    # PUT — change rank
    res = b.put(f"{PUBLIC}/profiles/me/top10/{entry_id}", json={"rank": 5}, headers=headers)
    assert res.status_code == 200

    # DELETE — remove
    res = b.delete(f"{PUBLIC}/profiles/me/top10/{entry_id}", headers=headers)
    assert res.status_code == 200

    # Confirm empty
    res = b.get(f"{PUBLIC}/profiles/me/top10", headers=headers)
    assert res.status_code == 200
    assert len(res.json()) == 0


def test_inline_song_creation_is_rejected(alice_key):
    """Public API requires song_id, inline song creation is not allowed."""
    _, key, _ = alice_key
    headers = {"Authorization": f"Bearer {key}"}
    song = {"provider_id": "fake-track", "title": "Fake", "artist": "Nobody"}
    res = browser().post(f"{PUBLIC}/profiles/me/top10", json={"song": song, "rank": 1}, headers=headers)
    assert res.status_code == 422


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


# --- Block checks ---

@pytest.mark.parametrize("direction", ["blocker_sees_blocked", "blocked_sees_blocker"])
def test_blocked_user_sees_default_avatar_in_profile_list(alice_key, direction):
    """In the directory, both block directions see the default avatar."""
    import io
    from PIL import Image
    alice_client, alice_api_key, alice_id = alice_key

    # Upload a custom avatar for Alice
    buf = io.BytesIO()
    Image.new("RGB", (64, 64), (200, 50, 50)).save(buf, "PNG")
    upload_res = alice_client.put(f"{API}/profiles/me/avatar", files={"file": ("a.png", buf.getvalue(), "image/png")})
    assert upload_res.status_code == 200
    assert upload_res.json()["avatar_url"] != "/api/v1/avatars/default"

    # Register Bob and get his API key
    b = browser()
    b.post(f"{API}/auth/register", json=BOB)
    b.post(f"{API}/auth/login", json={"email": BOB["email"], "password": BOB["password"]})
    bob_id = b.get(f"{API}/auth/me").json()["id"]
    bob_key = b.post(f"{API}/api-keys", json={"label": "bob key"}).json()["key"]

    # Block in the requested direction
    if direction == "blocker_sees_blocked":
        # Bob blocks Alice — Bob should see Alice's avatar as default
        b.post(f"/api/v1/friends/block/{alice_id}")
        viewer_key, target_id = bob_key, alice_id
    else:
        # Alice blocks Bob — Bob should see Alice's avatar as default
        alice_client.post(f"/api/v1/friends/block/{bob_id}")
        viewer_key, target_id = bob_key, alice_id

    res = browser().get(f"{PUBLIC}/profiles", headers={"Authorization": f"Bearer {viewer_key}"})
    assert res.status_code == 200
    target_item = next(p for p in res.json()["items"] if p["user_id"] == target_id)
    assert target_item["avatar_url"] == "/api/v1/avatars/default"


def test_blocked_user_cannot_see_profile(alice_key):
    """A blocked user gets 404 on GET /profiles/{user_id} (don't leak existence)."""
    alice_client, alice_api_key, alice_id = alice_key
    # Register Bob and get his API key
    b = browser()
    b.post(f"{API}/auth/register", json=BOB)
    b.post(f"{API}/auth/login", json={"email": BOB["email"], "password": BOB["password"]})
    bob_id = b.get(f"{API}/auth/me").json()["id"]
    bob_key = b.post(f"{API}/api-keys", json={"label": "bob key"}).json()["key"]

    # Alice blocks Bob
    alice_client.post(f"/api/v1/friends/block/{bob_id}")

    # Bob tries to view Alice's profile
    res = browser().get(f"{PUBLIC}/profiles/{alice_id}", headers={"Authorization": f"Bearer {bob_key}"})
    assert res.status_code == 404


def test_blocked_user_cannot_see_top10(alice_key):
    """A blocked user gets 404 on GET /profiles/{user_id}/top10."""
    alice_client, alice_api_key, alice_id = alice_key
    # Make Alice's top10 public so the only barrier is the block
    alice_client.post(f"{API}/profiles/me", json={"is_top10_public": True})

    # Register Bob and get his API key
    b = browser()
    b.post(f"{API}/auth/register", json=BOB)
    b.post(f"{API}/auth/login", json={"email": BOB["email"], "password": BOB["password"]})
    bob_id = b.get(f"{API}/auth/me").json()["id"]
    bob_key = b.post(f"{API}/api-keys", json={"label": "bob key"}).json()["key"]

    # Alice blocks Bob
    alice_client.post(f"/api/v1/friends/block/{bob_id}")

    # Bob tries to view Alice's top10
    res = browser().get(f"{PUBLIC}/profiles/{alice_id}/top10", headers={"Authorization": f"Bearer {bob_key}"})
    assert res.status_code == 404


# --- Friend visibility ---

def test_friend_can_see_private_top10(alice_key):
    """A friend can see a private top10 via can_interact."""
    alice_client, alice_api_key, alice_id = alice_key
    # Alice's top10 is private by default

    # Register Bob, befriend Alice
    b = browser()
    b.post(f"{API}/auth/register", json=BOB)
    b.post(f"{API}/auth/login", json={"email": BOB["email"], "password": BOB["password"]})
    bob_id = b.get(f"{API}/auth/me").json()["id"]
    bob_key = b.post(f"{API}/api-keys", json={"label": "bob key"}).json()["key"]

    # Bob requests, Alice accepts
    b.post(f"/api/v1/friends/request/{alice_id}")
    alice_client.post(f"/api/v1/friends/accept/{bob_id}")

    # Bob can see Alice's private top10
    res = browser().get(f"{PUBLIC}/profiles/{alice_id}/top10", headers={"Authorization": f"Bearer {bob_key}"})
    assert res.status_code == 200


# --- Label validation ---

def test_blank_label_returns_422(alice):
    res = alice.post(f"{API}/api-keys", json={"label": ""})
    assert res.status_code == 422


def test_nul_label_returns_422(alice):
    res = alice.post(f"{API}/api-keys", json={"label": "bad\x00label"})
    assert res.status_code == 422


# --- Rate limit isolation ---

def test_rate_limits_are_per_user(alice_key):
    """Two different users have independent rate limit buckets."""
    _, alice_api_key, _ = alice_key
    # Register Bob and get his API key
    b = browser()
    b.post(f"{API}/auth/register", json=BOB)
    b.post(f"{API}/auth/login", json={"email": BOB["email"], "password": BOB["password"]})
    bob_key = b.post(f"{API}/api-keys", json={"label": "bob key"}).json()["key"]

    with patch("app.auth.rate_limit.MAX_REQUESTS", 2):
        # Exhaust Alice's limit
        for _ in range(2):
            browser().get(f"{PUBLIC}/profiles", headers={"Authorization": f"Bearer {alice_api_key}"})
        res = browser().get(f"{PUBLIC}/profiles", headers={"Authorization": f"Bearer {alice_api_key}"})
        assert res.status_code == 429

        # Bob's limit is independent
        res = browser().get(f"{PUBLIC}/profiles", headers={"Authorization": f"Bearer {bob_key}"})
        assert res.status_code == 200


# --- last_used_at persistence ---

def test_last_used_at_is_updated(alice_key):
    """Using an API key updates last_used_at."""
    alice_client, key, _ = alice_key
    # Use the key
    browser().get(f"{PUBLIC}/profiles", headers={"Authorization": f"Bearer {key}"})
    # Check via session-auth list
    keys = alice_client.get(f"{API}/api-keys").json()
    assert keys[0]["last_used_at"] is not None


# --- Profile response shape ---

def test_profile_response_has_all_fields(alice_key):
    """The profile JSON contains all expected public fields."""
    _, key, user_id = alice_key
    res = browser().get(f"{PUBLIC}/profiles/{user_id}", headers={"Authorization": f"Bearer {key}"})
    assert res.status_code == 200
    body = res.json()
    for field in ("id", "user_id", "display_name", "avatar_url", "bio", "is_top10_public"):
        assert field in body


# --- GET /profiles/me ---

def test_get_my_profile(alice_key):
    _, key, user_id = alice_key
    res = browser().get(f"{PUBLIC}/profiles/me", headers={"Authorization": f"Bearer {key}"})
    assert res.status_code == 200
    body = res.json()
    assert body["user_id"] == user_id
    assert body["display_name"] == "Alice"
    for field in ("id", "user_id", "display_name", "avatar_url", "bio", "is_top10_public"):
        assert field in body


# --- GET /profiles/me/top10 ---

def test_get_my_top10(alice_key, session):
    _, key, _ = alice_key
    headers = {"Authorization": f"Bearer {key}"}
    b = browser()
    # Empty at first
    res = b.get(f"{PUBLIC}/profiles/me/top10", headers=headers)
    assert res.status_code == 200
    assert res.json() == []
    # Add an entry using song_id and read back
    song_id = _create_song(session)
    session.commit()
    b.post(f"{PUBLIC}/profiles/me/top10", json={"song_id": song_id, "rank": 1}, headers=headers)
    res = b.get(f"{PUBLIC}/profiles/me/top10", headers=headers)
    assert res.status_code == 200
    assert len(res.json()) == 1
    assert res.json()[0]["song"]["title"] == "Test Song"


# --- Cache-Control on key creation ---

def test_create_key_has_cache_control_no_store(alice):
    res = alice.post(f"{API}/api-keys", json={"label": "cache test"})
    assert res.status_code == 200
    assert res.headers["cache-control"] == "no-store"


# --- Default docs disabled ---

def test_default_docs_are_disabled():
    b = browser()
    assert b.get("/docs").status_code == 404
    assert b.get("/redoc").status_code == 404


# --- Public docs show only public routes ---

def test_public_docs_show_only_public_routes():
    b = browser()
    res = b.get(f"{PUBLIC}/openapi.json")
    assert res.status_code == 200
    schema = res.json()
    paths = list(schema["paths"].keys())
    # All paths should be public API paths
    for path in paths:
        assert path.startswith("/api/public/v1/"), f"Internal route leaked: {path}"
    # Internal routes must not appear
    assert "/api/v1/auth/login" not in paths
    assert "/api/v1/auth/register" not in paths
    assert "/api/v1/privacy/export" not in paths
