"""Bad and malicious input on every route that takes a body, query or path value, through the real app (#50).

The rule tested: a bad value gets a 4xx, never a 500, and hostile text (SQL, HTML)
is stored and returned as plain data. Registration's own field rules are covered in
test_register_user.py and test_auth_routes.py; this file covers the other routes.
"""

import pytest
from fastapi.testclient import TestClient

from app.main import app

API = "/api/v1"
ALICE = {"email": "alice@x.com", "password": "hunter22", "display_name": "Alice"}
BOB = {"email": "bob@x.com", "password": "hunter33", "display_name": "Bob"}
TOO_BIG_ID = 2**63  # one past PostgreSQL BIGINT
SQL = "Robert'); DROP TABLE users;--"
HTML = "<script>alert(1)</script>"


def browser() -> TestClient:
    """A browser that sees a server error as a 500 response instead of a raised exception."""
    return TestClient(app, base_url="https://testserver", raise_server_exceptions=False)


def log_in(user: dict) -> tuple[TestClient, int]:
    """A browser with `user` registered and logged in, and their id."""
    b = browser()
    user_id = b.post(f"{API}/auth/register", json=user).json()["id"]
    b.post(f"{API}/auth/login", json={"email": user["email"], "password": user["password"]})
    return b, user_id


@pytest.fixture
def friends(client):
    """Alice and Bob logged in in their own browsers and friends; (alice, bob, bob_id)."""
    alice, alice_id = log_in(ALICE)
    bob, bob_id = log_in(BOB)
    alice.post(f"{API}/friends/request/{bob_id}")
    bob.post(f"{API}/friends/accept/{alice_id}")
    return alice, bob, bob_id


BAD_LOGINS = [
    {},
    {"email": "alice@x.com"},
    {"email": None, "password": None},
    {"email": "alice@x.com", "password": 12345678},
    {"email": "alice\x00@x.com", "password": "hunter22"},
    {"email": "alice@x.com", "password": "x" * 100_000},
]


@pytest.mark.parametrize("body", BAD_LOGINS, ids=range(len(BAD_LOGINS)))
def test_a_bad_login_body_is_refused_without_a_server_error(client, body):
    response = browser().post(f"{API}/auth/login", json=body)

    assert 400 <= response.status_code < 500


BAD_SETTINGS = [
    {"email": "not-an-email"},
    {"email": ""},
    {"email": "bob@x.com"},  # already Bob's
    {"password": "short"},
    {"password": "x" * 129},
    {"email": "alice\x00@x.com"},
]


@pytest.mark.parametrize("body", BAD_SETTINGS, ids=range(len(BAD_SETTINGS)))
def test_settings_refuse_what_registration_refuses(friends, body):
    alice, _, _ = friends

    response = alice.post(f"{API}/settings", json=body)

    assert 400 <= response.status_code < 500


def test_settings_store_the_email_the_way_login_looks_it_up(friends):
    alice, _, _ = friends

    changed = alice.post(f"{API}/settings", json={"email": "  Alice.New@X.com ", "current_password": ALICE["password"]})
    login = browser().post(f"{API}/auth/login", json={"email": "alice.new@x.com", "password": ALICE["password"]})

    assert changed.json()["email"] == "alice.new@x.com"
    assert login.status_code == 200


def test_settings_with_a_taken_email_is_a_conflict_and_changes_nothing(friends):
    alice, _, _ = friends

    response = alice.post(f"{API}/settings", json={"email": BOB["email"], "password": "brand-new-pass", "current_password": ALICE["password"]})
    old_login = browser().post(f"{API}/auth/login", json={"email": ALICE["email"], "password": ALICE["password"]})

    assert response.status_code == 409
    assert old_login.status_code == 200


BAD_PROFILES = [
    {"display_name": ""},
    {"display_name": "   "},
    {"display_name": "Al\x00ice"},
    {"bio": "b\x00io"},
    {"is_top10_public": "maybe"},
]


@pytest.mark.parametrize("body", BAD_PROFILES, ids=range(len(BAD_PROFILES)))
def test_a_bad_profile_update_is_refused_without_a_server_error(friends, body):
    alice, _, _ = friends

    response = alice.post(f"{API}/profiles/me", json=body)

    assert 400 <= response.status_code < 500


def profile_fields(b: TestClient) -> dict:
    """The fields of my profile that a profile update can change."""
    profile = b.get(f"{API}/profiles/me").json()
    return {field: profile[field] for field in ("display_name", "bio", "is_top10_public")}


@pytest.fixture
def alice_with_bio(friends):
    """Alice with every updatable profile field set to something other than its default."""
    alice, _, _ = friends
    alice.post(f"{API}/profiles/me", json={"bio": "old bio", "is_top10_public": True})
    return alice


@pytest.mark.parametrize("field", ["display_name", "is_top10_public"])
def test_a_null_for_a_required_profile_field_is_refused_and_changes_nothing(alice_with_bio, field):
    response = alice_with_bio.post(f"{API}/profiles/me", json={field: None, "bio": "new bio"})

    assert response.status_code == 422
    assert profile_fields(alice_with_bio) == {"display_name": "Alice", "bio": "old bio", "is_top10_public": True}


@pytest.mark.parametrize("bio", [None, "new bio"])
def test_a_bio_only_update_sets_or_clears_the_bio_and_keeps_the_rest(alice_with_bio, bio):
    response = alice_with_bio.post(f"{API}/profiles/me", json={"bio": bio})

    assert response.status_code == 200
    assert profile_fields(alice_with_bio) == {"display_name": "Alice", "bio": bio, "is_top10_public": True}


BAD_COMMENTS = [{}, {"body": ""}, {"body": "   "}, {"body": None}, {"body": "hi\x00"}]


@pytest.mark.parametrize("body", BAD_COMMENTS, ids=range(len(BAD_COMMENTS)))
def test_a_bad_comment_is_refused_without_a_server_error(friends, body):
    alice, _, bob_id = friends

    response = alice.post(f"{API}/profiles/{bob_id}/comments", json=body)

    assert 400 <= response.status_code < 500


@pytest.mark.parametrize("body", [{}, {"reaction": "love"}, {"reaction": None}], ids=range(3))
def test_a_bad_reaction_is_refused_without_a_server_error(friends, body):
    alice, _, bob_id = friends

    response = alice.post(f"{API}/profiles/{bob_id}/reactions", json=body)

    assert 400 <= response.status_code < 500


BAD_PATHS = [
    ("POST", "/friends/request/{id}"),
    ("POST", "/friends/accept/{id}"),
    ("POST", "/friends/block/{id}"),
    ("DELETE", "/friends/{id}"),
    ("GET", "/profiles/{id}"),
    ("GET", "/profiles/{id}/comments"),
    ("POST", "/profiles/{id}/reactions"),
    ("GET", "/songs/{id}"),
]


@pytest.mark.parametrize("bad_id", ["abc", "-1", str(TOO_BIG_ID)])
@pytest.mark.parametrize(("method", "path"), BAD_PATHS, ids=[f"{m} {p}" for m, p in BAD_PATHS])
def test_a_bad_id_in_the_path_is_refused_without_a_server_error(friends, method, path, bad_id):
    alice, _, _ = friends

    response = alice.request(method, API + path.format(id=bad_id), json={"reaction": "like"})

    assert 400 <= response.status_code < 500


@pytest.mark.parametrize("text", [SQL, HTML])
def test_hostile_text_is_stored_and_returned_as_plain_data(friends, text):
    alice, bob, bob_id = friends

    alice.post(f"{API}/profiles/{bob_id}/comments", json={"body": text})
    registered = browser().post(f"{API}/auth/register", json={"email": "carol@x.com", "password": "hunter44", "display_name": text})

    assert [c["body"] for c in alice.get(f"{API}/profiles/{bob_id}/comments").json()] == [text]
    assert registered.status_code == 201
    assert registered.json()["display_name"] == text
    assert bob.get(f"{API}/auth/me").status_code == 200  # users table still there


def long_email(length: int) -> str:
    """A valid email address exactly `length` characters long."""
    domain = "@x.com"
    return "a" * (length - len(domain)) + domain


# The same maximums the frontend sets with maxLength; the backend must refuse one more character.
LENGTH_LIMITS = [
    ("register display_name", "register", "display_name", 100),
    ("register email", "register", "email", 320),
    ("settings email", "settings", "email", 320),
    ("profile display_name", "profile", "display_name", 100),
    ("profile bio", "profile", "bio", 5000),
    ("comment body", "comment", "body", 2000),
]


def send(friends, form: str, field: str, value: str):
    """Submit `value` in `field` of `form`, the way the page does, and return the response."""
    alice, _, bob_id = friends
    if form == "register":
        body = {"email": "carol@x.com", "password": "hunter44", "display_name": "Carol", field: value}
        return browser().post(f"{API}/auth/register", json=body)
    if form == "settings":
        return alice.post(f"{API}/settings", json={field: value, "current_password": ALICE["password"]})
    if form == "profile":
        return alice.post(f"{API}/profiles/me", json={field: value})
    return alice.post(f"{API}/profiles/{bob_id}/comments", json={field: value})


def value_of_length(field: str, length: int) -> str:
    """A valid value for `field` that is `length` characters long."""
    return long_email(length) if field == "email" else "a" * length


@pytest.mark.parametrize(("form", "field", "limit"), [c[1:] for c in LENGTH_LIMITS], ids=[c[0] for c in LENGTH_LIMITS])
def test_the_backend_accepts_the_frontend_maximum_length(friends, form, field, limit):
    response = send(friends, form, field, value_of_length(field, limit))

    assert 200 <= response.status_code < 300


@pytest.mark.parametrize(("form", "field", "limit"), [c[1:] for c in LENGTH_LIMITS], ids=[c[0] for c in LENGTH_LIMITS])
def test_the_backend_refuses_one_character_over_the_frontend_maximum(friends, form, field, limit):
    response = send(friends, form, field, value_of_length(field, limit + 1))

    assert response.status_code == 422
