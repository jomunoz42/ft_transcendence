"""Seed the database with realistic sample data for evaluation.

Covers every feature: users, profiles, avatars, friendships, blocks, songs,
top-10 lists, comments, reactions, messages, notifications, and API keys.

Usage:
    docker compose exec backend python -m app.sample

The script wipes all existing data and re-seeds from scratch, so it is
safe to run multiple times.
"""

import io
import secrets

from PIL import Image

from app.auth.passwords import hash_password
from app.auth.sessions import _hash
from app.crud.avatar import avatar_url
from app.db import SessionLocal
from app.db.models import (
    ApiKey,
    Avatar,
    Block,
    DeletionRequest,
    Friendship,
    Message,
    Notification,
    OAuthAccount,
    Profile,
    Song,
    Top10Comment,
    Top10Entry,
    Top10Reaction,
    User,
    UserSession,
)
from app.external.spotify.Spotify import Spotify


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------

def _make_avatar(color: tuple[int, int, int]) -> bytes:
    """Generate a 256x256 solid-color WebP avatar."""
    img = Image.new("RGB", (256, 256), color)
    buf = io.BytesIO()
    img.save(buf, "WEBP", quality=85)
    return buf.getvalue()


def _attach_avatar(session, user, profile, webp: bytes):
    """Insert an avatar row and update the profile URL."""
    session.add(Avatar(user_id=user.id, data=webp))
    profile.avatar_url = avatar_url(user.id, webp)
    session.flush()


def _notification(recipient_id, actor_id, event_type, message, event_key, read=False):
    """Build a Notification with an optional read_at."""
    from sqlalchemy import func
    n = Notification(
        recipient_id=recipient_id,
        actor_id=actor_id,
        event_type=event_type,
        message=message,
        event_key=event_key,
    )
    if read:
        n.read_at = func.now()
    return n


# ---------------------------------------------------------------------------
# Data definitions
# ---------------------------------------------------------------------------

ACCOUNTS = [
    # (email, password, display_name, bio, is_top10_public, color)
    ("victor@example.com", "Music4ever!", "Victor", "Coffee enthusiast and weekend explorer.", True, (101, 66, 142)),
    ("luna@example.com", "Moonlight8", "Luna", "Collecting books, playlists, and good memories.", False, (30, 90, 160)),
    ("pedro@example.com", "Backend99", "Pedro", "Learning to code, one bug at a time.", True, (40, 120, 60)),
    ("andre@example.com", "Hik3Trail", "Andre", "Always looking for a new hiking trail.", False, (180, 100, 30)),
    ("joao@example.com", "Review#42", "Joao", "Design, music, and a little bit of chaos.", True, (170, 50, 50)),
    ("camille@example.com", "Cr0issant", "Camille", "Fresh croissants and old movies.", False, (140, 70, 140)),
    ("alex@example.com", "Discover1", "Alex", "Here to discover new favorites.", True, (30, 140, 130)),
    ("robin@example.com", "Quiet123!", "Robin", None, False, (90, 90, 100)),
    ("sophie@example.com", "Django#42", "Sophie", "Full-stack dev with a soft spot for vinyl.", True, (180, 60, 90)),
    ("max@example.com", "Beatmaker", "Max", "If it has bass, I'm in.", True, (50, 50, 150)),
    ("elena@example.com", "Flamenco8", "Elena", "Flamenco, jazz, and everything loud.", False, (160, 40, 60)),
    ("niko@example.com", "Synthwave", "Niko", "Retro synths and neon nights.", True, (70, 30, 140)),
]


if __name__ == "__main__":
    # ------------------------------------------------------------------
    # Fetch Spotify songs BEFORE touching the database so a provider
    # failure leaves existing data intact.
    # ------------------------------------------------------------------
    spotify = Spotify()
    all_tracks: list[Song] = []
    seen_provider_ids: set[str] = set()

    queries = ["tupac", "radiohead", "daft punk", "amy winehouse", "kendrick lamar"]
    for query in queries:
        tracks = spotify.search(q=query)
        for track in tracks:
            if track.provider_id not in seen_provider_ids:
                seen_provider_ids.add(track.provider_id)
                all_tracks.append(track)
        print(f"  Spotify '{query}': {len(tracks)} tracks ({len(all_tracks)} unique total)")

    if len(all_tracks) < 46:
        raise SystemExit(f"Need at least 46 unique songs for top-10 entries, got {len(all_tracks)}")

    print(f"Fetched {len(all_tracks)} unique songs from Spotify")

    with SessionLocal() as session:

        # ------------------------------------------------------------------
        # Wipe existing data (child tables first to respect FK constraints)
        # ------------------------------------------------------------------
        for model in (
            DeletionRequest, Notification, ApiKey, UserSession, OAuthAccount,
            Message, Top10Reaction, Top10Comment, Top10Entry,
            Block, Friendship, Avatar, Song, Profile, User,
        ):
            session.query(model).delete()
        session.commit()
        print("Cleared all existing data")

        # ------------------------------------------------------------------
        # Users & profiles
        # ------------------------------------------------------------------
        users: list[User] = []
        profiles: list[Profile] = []

        for email, pwd, name, bio, public, _ in ACCOUNTS:
            u = User(email=email, password_hash=hash_password(pwd))
            session.add(u)
            session.flush()
            p = Profile(
                user_id=u.id,
                display_name=name,
                bio=bio,
                is_top10_public=public,
            )
            session.add(p)
            session.flush()
            users.append(u)
            profiles.append(p)

        session.commit()
        print(f"Created {len(users)} users")

        # Shorthand by name
        victor, luna, pedro, andre, joao = users[0], users[1], users[2], users[3], users[4]
        camille, alex, robin, sophie, max_, elena, niko = users[5], users[6], users[7], users[8], users[9], users[10], users[11]

        # ------------------------------------------------------------------
        # Avatars — solid-color badges
        # ------------------------------------------------------------------
        for user, profile, (_, _, _, _, _, color) in zip(users, profiles, ACCOUNTS):
            webp = _make_avatar(color)
            _attach_avatar(session, user, profile, webp)

        session.commit()
        print("Avatars generated")

        # ------------------------------------------------------------------
        # Friendships (accepted, pending, declined)
        # ------------------------------------------------------------------
        friendships = [
            # Victor's circle
            Friendship(requester_id=victor.id, addressee_id=luna.id, status="accepted"),
            Friendship(requester_id=pedro.id, addressee_id=victor.id, status="accepted"),
            Friendship(requester_id=victor.id, addressee_id=joao.id, status="accepted"),
            Friendship(requester_id=andre.id, addressee_id=victor.id, status="pending"),
            Friendship(requester_id=victor.id, addressee_id=camille.id, status="declined"),
            Friendship(requester_id=victor.id, addressee_id=sophie.id, status="accepted"),
            Friendship(requester_id=niko.id, addressee_id=victor.id, status="accepted"),
            # Other connections
            Friendship(requester_id=luna.id, addressee_id=robin.id, status="accepted"),
            Friendship(requester_id=luna.id, addressee_id=sophie.id, status="accepted"),
            Friendship(requester_id=pedro.id, addressee_id=andre.id, status="accepted"),
            Friendship(requester_id=pedro.id, addressee_id=joao.id, status="accepted"),
            Friendship(requester_id=camille.id, addressee_id=sophie.id, status="accepted"),
            Friendship(requester_id=alex.id, addressee_id=max_.id, status="accepted"),
            Friendship(requester_id=elena.id, addressee_id=niko.id, status="accepted"),
            Friendship(requester_id=max_.id, addressee_id=niko.id, status="accepted"),
            Friendship(requester_id=sophie.id, addressee_id=elena.id, status="pending"),
            Friendship(requester_id=robin.id, addressee_id=max_.id, status="declined"),
        ]
        session.add_all(friendships)
        session.commit()
        print(f"Created {len(friendships)} friendships")

        # ------------------------------------------------------------------
        # Blocks
        # ------------------------------------------------------------------
        blocks = [
            Block(blocker_id=victor.id, blocked_id=alex.id),
            Block(blocker_id=elena.id, blocked_id=robin.id),
        ]
        session.add_all(blocks)
        session.commit()
        print(f"Created {len(blocks)} blocks")

        # ------------------------------------------------------------------
        # Songs — insert pre-fetched Spotify tracks
        # ------------------------------------------------------------------
        all_songs: list[Song] = []
        for track in all_tracks:
            session.add(track)
            session.flush()
            all_songs.append(track)

        session.commit()
        print(f"Inserted {len(all_songs)} songs")

        # ------------------------------------------------------------------
        # Top-10 entries — several users with varied list sizes
        # ------------------------------------------------------------------
        # Songs are indexed 0-9 per query batch:
        #   0-9: tupac, 10-19: radiohead, 20-29: daft punk,
        #   30-39: amy winehouse, 40-49: kendrick lamar
        def top10(user, song_ranks: list[tuple[int, int]]):
            """Build top10 entries: list of (song_index, rank)."""
            entries = []
            for song_idx, rank in song_ranks:
                entries.append(Top10Entry(
                    user_id=user.id,
                    song_id=all_songs[song_idx].id,
                    rank=rank,
                ))
            return entries

        top10_entries = [
            # Victor: full 10, eclectic mix
            *top10(victor, [
                (0, 1), (10, 2), (20, 3), (30, 4), (40, 5),
                (1, 6), (11, 7), (21, 8), (31, 9), (41, 10),
            ]),
            # Luna: 5 songs (private list, friends-only)
            *top10(luna, [
                (30, 1), (31, 2), (32, 3), (10, 4), (11, 5),
            ]),
            # Pedro: full 10, hip-hop heavy
            *top10(pedro, [
                (0, 1), (1, 2), (2, 3), (3, 4), (40, 5),
                (41, 6), (42, 7), (43, 8), (44, 9), (20, 10),
            ]),
            # Joao: 7 songs
            *top10(joao, [
                (20, 1), (21, 2), (22, 3), (23, 4), (10, 5), (12, 6), (30, 7),
            ]),
            # Sophie: full 10 (public)
            *top10(sophie, [
                (30, 1), (33, 2), (34, 3), (10, 4), (13, 5),
                (20, 6), (24, 7), (40, 8), (0, 9), (45, 10),
            ]),
            # Max: 3 songs (public, just getting started)
            *top10(max_, [
                (20, 1), (21, 2), (25, 3),
            ]),
            # Niko: full 10, synth/electronic
            *top10(niko, [
                (20, 1), (21, 2), (22, 3), (23, 4), (24, 5),
                (25, 6), (26, 7), (27, 8), (28, 9), (29, 10),
            ]),
            # Elena: 4 songs (private)
            *top10(elena, [
                (30, 1), (35, 2), (36, 3), (0, 4),
            ]),
        ]
        session.add_all(top10_entries)
        session.commit()
        print(f"Created {len(top10_entries)} top-10 entries across 8 users")

        # ------------------------------------------------------------------
        # Comments on top-10 lists (between friends only for realism)
        # ------------------------------------------------------------------
        comments = [
            # On Victor's list (public — friends: luna, pedro, joao, sophie, niko)
            Top10Comment(top10_owner_id=victor.id, author_id=luna.id, body="Your number one is a classic!"),
            Top10Comment(top10_owner_id=victor.id, author_id=pedro.id, body="Solid mix, we share the same Tupac taste."),
            Top10Comment(top10_owner_id=victor.id, author_id=joao.id, body="Daft Punk at 3? Respect."),
            Top10Comment(top10_owner_id=victor.id, author_id=sophie.id, body="Amy at number 4, love it."),
            # On Pedro's list (public — friends: victor, andre, joao)
            Top10Comment(top10_owner_id=pedro.id, author_id=victor.id, body="Too much hip-hop, where's the variety?"),
            Top10Comment(top10_owner_id=pedro.id, author_id=joao.id, body="Kendrick section is fire."),
            # On Luna's list (private — friends: victor, robin, sophie)
            Top10Comment(top10_owner_id=luna.id, author_id=victor.id, body="Amy first, as she should be."),
            Top10Comment(top10_owner_id=luna.id, author_id=sophie.id, body="Great picks, very chill vibes."),
            # On Joao's list (public — friends: victor, pedro)
            Top10Comment(top10_owner_id=joao.id, author_id=victor.id, body="Electronic top, nice."),
            Top10Comment(top10_owner_id=joao.id, author_id=pedro.id, body="You need more hip-hop in there!"),
            # On Sophie's list (public — friends: victor, luna, camille, elena pending)
            Top10Comment(top10_owner_id=sophie.id, author_id=victor.id, body="10 out of 10 list, literally."),
            Top10Comment(top10_owner_id=sophie.id, author_id=luna.id, body="We both have Amy at the top!"),
            # On Niko's list (public — friends: victor, elena, max)
            Top10Comment(top10_owner_id=niko.id, author_id=victor.id, body="All Daft Punk? Bold move."),
            Top10Comment(top10_owner_id=niko.id, author_id=max_.id, body="This is basically my playlist too."),
        ]
        session.add_all(comments)
        session.commit()
        print(f"Created {len(comments)} comments")

        # ------------------------------------------------------------------
        # Reactions (like/dislike — author != owner, one per pair)
        # ------------------------------------------------------------------
        reactions = [
            # On Victor's list
            Top10Reaction(top10_owner_id=victor.id, author_id=luna.id, reaction="like"),
            Top10Reaction(top10_owner_id=victor.id, author_id=pedro.id, reaction="like"),
            Top10Reaction(top10_owner_id=victor.id, author_id=joao.id, reaction="like"),
            Top10Reaction(top10_owner_id=victor.id, author_id=sophie.id, reaction="like"),
            Top10Reaction(top10_owner_id=victor.id, author_id=niko.id, reaction="dislike"),
            # On Pedro's list
            Top10Reaction(top10_owner_id=pedro.id, author_id=victor.id, reaction="like"),
            Top10Reaction(top10_owner_id=pedro.id, author_id=joao.id, reaction="like"),
            Top10Reaction(top10_owner_id=pedro.id, author_id=andre.id, reaction="dislike"),
            # On Luna's list
            Top10Reaction(top10_owner_id=luna.id, author_id=victor.id, reaction="like"),
            Top10Reaction(top10_owner_id=luna.id, author_id=sophie.id, reaction="like"),
            # On Joao's list
            Top10Reaction(top10_owner_id=joao.id, author_id=victor.id, reaction="like"),
            Top10Reaction(top10_owner_id=joao.id, author_id=pedro.id, reaction="dislike"),
            # On Sophie's list
            Top10Reaction(top10_owner_id=sophie.id, author_id=victor.id, reaction="like"),
            Top10Reaction(top10_owner_id=sophie.id, author_id=luna.id, reaction="like"),
            # On Niko's list
            Top10Reaction(top10_owner_id=niko.id, author_id=victor.id, reaction="dislike"),
            Top10Reaction(top10_owner_id=niko.id, author_id=max_.id, reaction="like"),
            Top10Reaction(top10_owner_id=niko.id, author_id=elena.id, reaction="like"),
            # On Max's list
            Top10Reaction(top10_owner_id=max_.id, author_id=alex.id, reaction="like"),
            Top10Reaction(top10_owner_id=max_.id, author_id=niko.id, reaction="like"),
        ]
        session.add_all(reactions)
        session.commit()
        print(f"Created {len(reactions)} reactions")

        # ------------------------------------------------------------------
        # Messages (between accepted friends, sender != recipient)
        # ------------------------------------------------------------------
        messages = [
            # Victor <-> Luna
            Message(sender_id=victor.id, recipient_id=luna.id, body="Hey Luna, loved your top 10!"),
            Message(sender_id=luna.id, recipient_id=victor.id, body="Thanks! Yours is pretty great too."),
            Message(sender_id=victor.id, recipient_id=luna.id, body="Have you heard Amy's live at Glastonbury?"),
            # Victor <-> Pedro
            Message(sender_id=pedro.id, recipient_id=victor.id, body="Yo, check out the new Kendrick album."),
            Message(sender_id=victor.id, recipient_id=pedro.id, body="Already on it, it's insane."),
            # Victor <-> Joao
            Message(sender_id=joao.id, recipient_id=victor.id, body="We should make a collaborative playlist."),
            Message(sender_id=victor.id, recipient_id=joao.id, body="I'm in, let's do it this weekend."),
            # Luna <-> Sophie
            Message(sender_id=luna.id, recipient_id=sophie.id, body="Sophie, your list is so good!"),
            Message(sender_id=sophie.id, recipient_id=luna.id, body="Right back at you, Amy queen!"),
            # Pedro <-> Joao
            Message(sender_id=pedro.id, recipient_id=joao.id, body="Your list needs more Tupac."),
            Message(sender_id=joao.id, recipient_id=pedro.id, body="And yours needs more Daft Punk!"),
            # Niko <-> Max
            Message(sender_id=niko.id, recipient_id=max_.id, body="Have you heard the new synth wave compilation?"),
            Message(sender_id=max_.id, recipient_id=niko.id, body="Not yet, send me a link."),
            # Elena <-> Niko
            Message(sender_id=elena.id, recipient_id=niko.id, body="Your Daft Punk top 10 is iconic."),
            Message(sender_id=niko.id, recipient_id=elena.id, body="Thanks Elena, flamenco next?"),
        ]
        session.add_all(messages)
        session.commit()
        print(f"Created {len(messages)} messages")

        # ------------------------------------------------------------------
        # Notifications (mix of read and unread)
        # ------------------------------------------------------------------
        _nid = [0]

        def _nkey():
            _nid[0] += 1
            return f"sample:seed:{_nid[0]}"

        notifications = [
            # Victor gets notified about comments on his list
            _notification(victor.id, luna.id, "comment.created", "Someone commented on your Top 10.", _nkey(), read=True),
            _notification(victor.id, pedro.id, "comment.created", "Someone commented on your Top 10.", _nkey(), read=True),
            _notification(victor.id, joao.id, "comment.created", "Someone commented on your Top 10.", _nkey()),
            _notification(victor.id, sophie.id, "comment.created", "Someone commented on your Top 10.", _nkey()),
            # Victor gets reaction notifications
            _notification(victor.id, luna.id, "reaction.created", "Someone reacted to your Top 10.", _nkey(), read=True),
            _notification(victor.id, niko.id, "reaction.created", "Someone reacted to your Top 10.", _nkey()),
            # Victor's pending friend request from Andre
            _notification(victor.id, andre.id, "friend_request.created", "You received a friend request.", _nkey()),
            # Victor gets message notifications
            _notification(victor.id, luna.id, "message.created", "You received a new message.", _nkey()),
            _notification(victor.id, pedro.id, "message.created", "You received a new message.", _nkey()),
            _notification(victor.id, joao.id, "message.created", "You received a new message.", _nkey()),
            # Pedro gets notifications
            _notification(pedro.id, victor.id, "comment.created", "Someone commented on your Top 10.", _nkey(), read=True),
            _notification(pedro.id, joao.id, "comment.created", "Someone commented on your Top 10.", _nkey()),
            # Luna gets notifications
            _notification(luna.id, victor.id, "comment.created", "Someone commented on your Top 10.", _nkey()),
            _notification(luna.id, sophie.id, "comment.created", "Someone commented on your Top 10.", _nkey()),
            _notification(luna.id, victor.id, "reaction.created", "Someone reacted to your Top 10.", _nkey(), read=True),
            # Sophie gets notifications
            _notification(sophie.id, victor.id, "comment.created", "Someone commented on your Top 10.", _nkey()),
            _notification(sophie.id, luna.id, "reaction.created", "Someone reacted to your Top 10.", _nkey()),
            # Niko gets notifications
            _notification(niko.id, victor.id, "comment.created", "Someone commented on your Top 10.", _nkey()),
            _notification(niko.id, max_.id, "comment.created", "Someone commented on your Top 10.", _nkey()),
            _notification(niko.id, elena.id, "reaction.created", "Someone reacted to your Top 10.", _nkey()),
        ]
        session.add_all(notifications)
        session.commit()
        print(f"Created {len(notifications)} notifications")

        # ------------------------------------------------------------------
        # API keys — one active for Victor, printed to stdout for evaluation
        # ------------------------------------------------------------------
        raw_key = secrets.token_urlsafe(32)
        api_key = ApiKey(
            user_id=victor.id,
            key_hash=_hash(raw_key),
            label="evaluation",
        )
        session.add(api_key)
        session.commit()
        print(f"Created API key for Victor")

        # ------------------------------------------------------------------
        # Summary
        # ------------------------------------------------------------------
        print()
        print("=" * 60)
        print("SAMPLE DATA LOADED SUCCESSFULLY")
        print("=" * 60)
        print()
        print("Login credentials:")
        print("-" * 40)
        for email, pwd, name, *_ in ACCOUNTS:
            print(f"  {name:<10} {email:<30} {pwd}")
        print()
        print(f"Public API key (Victor): {raw_key}")
        print(f"  Usage: curl -k -H 'Authorization: Bearer {raw_key}' https://myplaylist.localhost:8443/api/public/v1/profiles")
        print()
