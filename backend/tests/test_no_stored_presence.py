"""Presence lives in the WebSocket layer only (docs/presence-contract.md); no API answer carries the old, never-written profiles.is_online or last_seen_at."""

from fastapi.testclient import TestClient

from app.main import app

API = "/api/v1"
ALICE = {"email": "alice@x.com", "password": "hunter22", "display_name": "Alice"}


def test_my_profile_and_my_data_export_have_no_stored_presence(client):
    browser = TestClient(app, base_url="https://testserver")
    browser.post(f"{API}/auth/register", json=ALICE)
    browser.post(f"{API}/auth/login", json={"email": ALICE["email"], "password": ALICE["password"]})

    profile = browser.get(f"{API}/profiles/me").json()
    export = browser.post(f"{API}/privacy/export").json()

    assert "is_online" not in profile
    assert "is_online" not in export["profile"]
    assert "last_seen_at" not in export["profile"]
