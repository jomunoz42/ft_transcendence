"""#16 audit: columns no code fills or reads are gone from the models, the database and the data export."""

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import inspect

from app.db import engine
from app.db.models import Song, User
from app.main import app

API = "/api/v1"
ALICE = {"email": "alice@x.com", "password": "hunter22", "display_name": "Alice"}

DROPPED = [
    (User, "users", "is_verified"),
    (Song, "songs", "metadata"),
    (Song, "songs", "updated_at"),
]


@pytest.mark.parametrize("model, table, column", DROPPED, ids=[f"{t}.{c}" for _, t, c in DROPPED])
def test_the_column_is_gone_from_the_model_and_the_database(model, table, column):
    assert column not in model.__table__.columns
    assert column not in {c["name"] for c in inspect(engine).get_columns(table)}


def test_my_data_export_no_longer_has_is_verified(client):
    browser = TestClient(app, base_url="https://testserver")
    browser.post(f"{API}/auth/register", json=ALICE)
    browser.post(f"{API}/auth/login", json={"email": ALICE["email"], "password": ALICE["password"]})

    export = browser.post(f"{API}/privacy/export").json()

    assert "is_verified" not in export["account"]
