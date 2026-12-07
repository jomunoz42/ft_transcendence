"""Top 10 route tests — CRUD, rank shift, visibility, and ownership."""

import pytest
from app.db.models import Profile, Song

REGISTER = "/api/v1/auth/register"
LOGIN = "/api/v1/auth/login"
SEARCH = "/api/v1/search/songs"

ALICE = {"email": "alice@test.com", "password": "hunter22", "display_name": "Alice"}
BOB = {"email": "bob@test.com", "password": "hunter22", "display_name": "Bob"}

SONG_A = {"provider_id": "sp-aaa", "title": "Song A", "artist": "Artist A"}
SONG_B = {"provider_id": "sp-bbb", "title": "Song B", "artist": "Artist B"}


def _register_and_login(client, user):
    res = client.post(REGISTER, json=user)
    user_id = res.json()["id"]
    client.post(LOGIN, json={"email": user["email"], "password": user["password"]})
    return user_id


def _top10_url(user_id):
    return f"/api/v1/profiles/{user_id}/top10"


# ── CRUD ──────────────────────────────────────────────────────────────

def test_add_a_song_to_top10(client):
    uid = _register_and_login(client, ALICE)
    res = client.post(_top10_url(uid), json={"song": SONG_A, "rank": 1})
    assert res.status_code == 200, f"got {res.status_code}: {res.json()}"
    body = res.json()
    assert "rank" in body, f"missing 'rank' in response: {body}"
    assert body["rank"] == 1


def test_list_top10_returns_entries_in_rank_order(client):
    uid = _register_and_login(client, ALICE)
    client.post(_top10_url(uid), json={"song": SONG_B, "rank": 3})
    client.post(_top10_url(uid), json={"song": SONG_A, "rank": 1})

    res = client.get(_top10_url(uid))
    assert res.status_code == 200
    ranks = [e["rank"] for e in res.json()]
    assert ranks == [1, 3]


def test_get_single_top10_entry(client):
    uid = _register_and_login(client, ALICE)
    entry_id = client.post(_top10_url(uid), json={"song": SONG_A, "rank": 1}).json()["id"]

    res = client.get(f"{_top10_url(uid)}/{entry_id}")
    assert res.status_code == 200
    assert res.json()["id"] == entry_id


def test_delete_top10_entry(client):
    uid = _register_and_login(client, ALICE)
    entry_id = client.post(_top10_url(uid), json={"song": SONG_A, "rank": 1}).json()["id"]

    res = client.delete(f"{_top10_url(uid)}/{entry_id}")
    assert res.status_code == 200

    res = client.get(f"{_top10_url(uid)}/{entry_id}")
    assert res.status_code == 404


# ── Rank shift (regression for UniqueViolation) ──────────────────────

def test_moving_to_occupied_rank_shifts_instead_of_swapping(client):
    uid = _register_and_login(client, ALICE)
    e1 = client.post(_top10_url(uid), json={"song": SONG_A, "rank": 1}).json()
    e2 = client.post(_top10_url(uid), json={"song": SONG_B, "rank": 2}).json()

    # Move rank 1 to rank 2 — entry at rank 2 shifts to rank 1
    res = client.post(f"{_top10_url(uid)}/{e1['id']}", json={"rank": 2})
    assert res.status_code == 200

    entries = client.get(_top10_url(uid)).json()
    by_song = {e["song_id"]: e["rank"] for e in entries}
    assert by_song[e1["song_id"]] == 2
    assert by_song[e2["song_id"]] == 1


def test_moving_to_an_empty_rank_does_not_shift(client):
    uid = _register_and_login(client, ALICE)
    e1 = client.post(_top10_url(uid), json={"song": SONG_A, "rank": 1}).json()

    res = client.post(f"{_top10_url(uid)}/{e1['id']}", json={"rank": 5})
    assert res.status_code == 200
    assert res.json()["rank"] == 5


def test_moving_to_same_rank_is_a_noop(client):
    uid = _register_and_login(client, ALICE)
    e1 = client.post(_top10_url(uid), json={"song": SONG_A, "rank": 3}).json()

    res = client.post(f"{_top10_url(uid)}/{e1['id']}", json={"rank": 3})
    assert res.status_code == 200
    assert res.json()["rank"] == 3


# ── Conflict checks ──────────────────────────────────────────────────

def test_duplicate_song_is_rejected(client):
    uid = _register_and_login(client, ALICE)
    client.post(_top10_url(uid), json={"song": SONG_A, "rank": 1})

    res = client.post(_top10_url(uid), json={"song": SONG_A, "rank": 2})
    assert res.status_code == 409


def test_duplicate_rank_shifts_existing_entries(client):
    uid = _register_and_login(client, ALICE)
    a = client.post(_top10_url(uid), json={"song": SONG_A, "rank": 1}).json()
    b = client.post(_top10_url(uid), json={"song": SONG_B, "rank": 1}).json()
    assert b["rank"] == 1

    entries = client.get(_top10_url(uid)).json()
    by_song = {e["song_id"]: e["rank"] for e in entries}
    assert by_song[b["song_id"]] == 1
    assert by_song[a["song_id"]] == 2


def test_eleventh_entry_pushes_last_out(client, session):
    uid = _register_and_login(client, ALICE)
    for i in range(1, 11):
        res = client.post(_top10_url(uid), json={
            "song": {"provider_id": f"sp-fill-{i}", "title": f"Fill {i}", "artist": "Filler"},
            "rank": i,
        })
        assert res.status_code == 200, f"rank {i} failed: {res.json()}"

    res = client.post(_top10_url(uid), json={
        "song": {"provider_id": "sp-overflow", "title": "Overflow", "artist": "Filler"},
        "rank": 1,
    })
    assert res.status_code == 200

    entries = client.get(_top10_url(uid)).json()
    assert len(entries) == 10
    assert entries[0]["rank"] == 1  # new song is first


# ── Ownership ─────────────────────────────────────────────────────────

def test_cannot_add_to_another_users_top10(client):
    alice_id = _register_and_login(client, ALICE)
    bob_id = _register_and_login(client, BOB)

    res = client.post(_top10_url(alice_id), json={"song": SONG_A, "rank": 1})
    assert res.status_code == 403


def test_cannot_delete_another_users_entry(client):
    alice_id = _register_and_login(client, ALICE)
    # Add as Alice
    entry_id = client.post(_top10_url(alice_id), json={"song": SONG_A, "rank": 1}).json()["id"]
    # Login as Bob
    _register_and_login(client, BOB)

    res = client.delete(f"{_top10_url(alice_id)}/{entry_id}")
    assert res.status_code == 403


# ── Visibility ────────────────────────────────────────────────────────

def test_non_friend_cannot_see_private_top10(client, session):
    alice_id = _register_and_login(client, ALICE)
    client.post(_top10_url(alice_id), json={"song": SONG_A, "rank": 1})
    # Make sure Alice's top10 is private
    session.query(Profile).filter(Profile.user_id == alice_id).update({"is_top10_public": False})
    session.commit()

    # Bob is not friends with Alice
    _register_and_login(client, BOB)
    res = client.get(_top10_url(alice_id))
    assert res.status_code == 403


def test_public_top10_is_visible_to_non_friend(client, session):
    alice_id = _register_and_login(client, ALICE)
    client.post(_top10_url(alice_id), json={"song": SONG_A, "rank": 1})
    # Make Alice's top10 public
    session.query(Profile).filter(Profile.user_id == alice_id).update({"is_top10_public": True})
    session.commit()

    # Bob is not friends with Alice
    _register_and_login(client, BOB)
    res = client.get(_top10_url(alice_id))
    assert res.status_code == 200
    assert len(res.json()) == 1


def test_friend_can_see_private_top10(client, session):
    alice_id = _register_and_login(client, ALICE)
    client.post(_top10_url(alice_id), json={"song": SONG_A, "rank": 1})
    session.query(Profile).filter(Profile.user_id == alice_id).update({"is_top10_public": False})
    session.commit()

    bob_id = _register_and_login(client, BOB)
    # Make friends
    client.post("/api/v1/friends/request/" + str(alice_id))
    client.post("/api/v1/auth/login", json={"email": ALICE["email"], "password": ALICE["password"]})
    client.post("/api/v1/friends/accept/" + str(bob_id))
    client.post("/api/v1/auth/login", json={"email": BOB["email"], "password": BOB["password"]})

    res = client.get(_top10_url(alice_id))
    assert res.status_code == 200
    assert len(res.json()) == 1


def test_blocked_user_cannot_see_top10(client, session):
    alice_id = _register_and_login(client, ALICE)
    client.post(_top10_url(alice_id), json={"song": SONG_A, "rank": 1})
    session.query(Profile).filter(Profile.user_id == alice_id).update({"is_top10_public": True})
    session.commit()

    bob_id = _register_and_login(client, BOB)
    # Alice blocks Bob
    client.post("/api/v1/auth/login", json={"email": ALICE["email"], "password": ALICE["password"]})
    client.post(f"/api/v1/friends/block/{bob_id}")
    client.post("/api/v1/auth/login", json={"email": BOB["email"], "password": BOB["password"]})

    res = client.get(_top10_url(alice_id))
    assert res.status_code == 404


def test_nonexistent_user_top10_returns_404(client):
    _register_and_login(client, ALICE)
    res = client.get(_top10_url(999999))
    assert res.status_code == 404


def test_owner_always_sees_own_top10(client, session):
    alice_id = _register_and_login(client, ALICE)
    client.post(_top10_url(alice_id), json={"song": SONG_A, "rank": 1})
    # Even if private
    session.query(Profile).filter(Profile.user_id == alice_id).update({"is_top10_public": False})
    session.commit()

    res = client.get(_top10_url(alice_id))
    assert res.status_code == 200
    assert len(res.json()) == 1


# ── song_id path and response contract (#102) ───────────────────────


@pytest.mark.parametrize("provider,provider_id", [
    ("spotify", "sp-catalog"),
    ("manual", "manual-catalog"),
])
def test_add_existing_catalog_song_by_song_id_preserves_identity(client, session, provider, provider_id):
    uid = _register_and_login(client, ALICE)
    song = Song(provider=provider, provider_id=provider_id, title="Catalog", artist="Art")
    session.add(song)
    session.flush()
    song_id = song.id

    res = client.post(_top10_url(uid), json={"song_id": song_id, "rank": 1})
    assert res.status_code == 200
    body = res.json()
    assert body["song_id"] == song_id
    assert body["song"]["id"] == song_id
    assert body["song"]["provider_id"] == provider_id
    assert body["song"]["provider"] == provider


def test_get_top10_returns_authoritative_ids(client, session):
    uid = _register_and_login(client, ALICE)
    song = Song(provider="spotify", provider_id="sp-auth", title="Auth", artist="Art")
    session.add(song)
    session.flush()
    song_id = song.id
    client.post(_top10_url(uid), json={"song_id": song_id, "rank": 3})

    res = client.get(_top10_url(uid))
    assert res.status_code == 200
    entry = res.json()[0]
    assert "id" in entry
    assert entry["song_id"] == song_id
    assert entry["rank"] == 3


def test_remove_entry_persists_after_refresh(client, session):
    uid = _register_and_login(client, ALICE)
    song = Song(provider="spotify", provider_id="sp-rm", title="Remove", artist="Art")
    session.add(song)
    session.flush()
    entry_id = client.post(_top10_url(uid), json={"song_id": song.id, "rank": 1}).json()["id"]

    res = client.delete(f"{_top10_url(uid)}/{entry_id}")
    assert res.status_code == 200

    res = client.get(_top10_url(uid))
    assert res.status_code == 200
    assert len(res.json()) == 0


def test_search_song_does_not_appear_on_multiple_pages(client, session):
    _register_and_login(client, ALICE)
    for i in range(5):
        session.add(Song(provider="spotify", provider_id=f"sp-page-{i}", title=f"Page {i}", artist="Art"))
    session.flush()

    page1 = client.get(SEARCH, params={"page": 1, "page_size": 3, "sort": "title", "order": "asc"})
    page2 = client.get(SEARCH, params={"page": 2, "page_size": 3, "sort": "title", "order": "asc"})
    ids1 = {s["id"] for s in page1.json()["items"]}
    ids2 = {s["id"] for s in page2.json()["items"]}
    assert ids1.isdisjoint(ids2), "same song appeared on multiple pages"


def test_search_totals_match_paginated_results(client, session):
    _register_and_login(client, ALICE)
    for i in range(5):
        session.add(Song(provider="spotify", provider_id=f"sp-tot-{i}", title=f"Total {i}", artist="Art"))
    session.flush()

    res = client.get(SEARCH, params={"q": "Total", "page_size": 2})
    body = res.json()
    assert body["total"] == 5
    assert body["total_pages"] == 3
    assert len(body["items"]) == 2
