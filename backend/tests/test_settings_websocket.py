"""A password change ends the user's other sessions; their open WebSockets get no more pushes (#99)."""

import pytest

from app.auth.sessions import end_other_sessions, start_session
from app.db.models import User
from app.main import app, manager
from test_websocket_postgres import client, postgres_sessions  # noqa: F401 (fixture)

pytestmark = pytest.mark.anyio


async def test_a_socket_whose_session_a_password_change_ended_gets_no_more_pushes(postgres_sessions):
    factory, tokens, ids = postgres_sessions
    kept = tokens[0]
    with factory.begin() as session:
        ended = start_session(session, session.get(User, ids[0]))
    this_tab, other_tab = client(kept), client(ended)
    async with app.router.lifespan_context(app):
        try:
            for socket in (this_tab, other_tab):
                await socket.connect()
                assert (await socket.receive_json())["type"] == "presence_snapshot"

            with factory.begin() as session:
                end_other_sessions(session, ids[0], keep_token=kept)
            await manager.send_to_user(ids[0], {"type": "notification", "data": {"id": 1}})

            assert await this_tab.receive_json() == {"type": "notification", "data": {"id": 1}}
            await other_tab.wait_until_closed()
            assert len(manager.active_connections[ids[0]]) == 1
        finally:
            await this_tab.disconnect()
            await other_tab.disconnect()
