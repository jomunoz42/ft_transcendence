"""Spotify integration: response parsing and the legacy /songs/search query limit."""

import pytest
from unittest.mock import patch, MagicMock

from app.db.models import Song
from app.external.spotify.Spotify import SpotifyTrack, song_model_mapping, Spotify

API = "/api/v1"
ALICE = {"email": "alice@x.com", "password": "hunter22", "display_name": "Alice"}

SPOTIFY_TRACK = {
    "album": {"name": "All Eyez on Me", "images": [{"url": "https://i.scdn.co/image/abc123"}]},
    "artists": [{"name": "2Pac"}],
    "disc_number": 1,
    "duration_ms": 265000,
    "explicit": True,
    "external_ids": {"isrc": "USIV19600073"},
    "external_urls": {"spotify": "https://open.spotify.com/track/xyz"},
    "href": "https://api.spotify.com/v1/tracks/xyz",
    "id": "xyz789",
    "is_playable": True,
    "name": "California Love",
    "track_number": 1,
    "type": "track",
    "uri": "spotify:track:xyz789",
    "is_local": False,
}

SPOTIFY_SEARCH_RESPONSE = {
    "tracks": {
        "items": [SPOTIFY_TRACK],
    }
}


def browser():
    from fastapi.testclient import TestClient
    from app.main import app
    return TestClient(app, base_url="https://testserver")


@pytest.fixture
def alice():
    b = browser()
    b.post(f"{API}/auth/register", json=ALICE)
    b.post(f"{API}/auth/login", json={"email": ALICE["email"], "password": ALICE["password"]})
    return b


# -- Unit tests for Spotify response parsing --

def test_song_model_mapping_extracts_all_fields():
    track = SpotifyTrack.model_validate(SPOTIFY_TRACK)
    song = song_model_mapping(track)

    assert isinstance(song, Song)
    assert song.provider == "spotify"
    assert song.provider_id == "xyz789"
    assert song.title == "California Love"
    assert song.artist == "2Pac"
    assert song.album == "All Eyez on Me"
    assert song.cover_url == "https://i.scdn.co/image/abc123"
    assert song.duration_ms == 265000
    assert song.metadata_ == track.model_dump()


def test_spotify_search_parses_api_response():
    mock_session = MagicMock()
    mock_response = MagicMock()
    mock_response.json.return_value = SPOTIFY_SEARCH_RESPONSE
    mock_response.raise_for_status.return_value = None
    mock_session.get.return_value = mock_response

    with patch.object(Spotify, "get_session", return_value=mock_session):
        spotify = Spotify()
        songs = spotify.search(q="tupac")

    assert len(songs) == 1
    assert songs[0].title == "California Love"
    assert songs[0].artist == "2Pac"
    assert songs[0].provider_id == "xyz789"
    mock_session.get.assert_called_once()


def test_spotify_search_raises_on_error_response():
    mock_session = MagicMock()
    mock_response = MagicMock()
    mock_response.raise_for_status.side_effect = Exception("429 Too Many Requests")
    mock_session.get.return_value = mock_response

    with patch.object(Spotify, "get_session", return_value=mock_session):
        spotify = Spotify()
        with pytest.raises(Exception, match="429"):
            spotify.search(q="tupac")


# -- Integration tests for the legacy /songs/search query limit --

def test_legacy_search_rejects_query_over_200_characters(alice):
    response = alice.get(f"{API}/songs/search", params={"q": "a" * 201})
    assert response.status_code == 422


def test_legacy_search_accepts_query_at_200_characters(alice):
    with patch("app.routes.v1.songs.Spotify") as mock_cls:
        mock_cls.return_value.search.return_value = []
        response = alice.get(f"{API}/songs/search", params={"q": "a" * 200})
    assert response.status_code == 200
