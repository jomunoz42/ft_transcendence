"""Private messaging HTTP boundary: session identity, safe errors and commit."""

import datetime
import logging

from fastapi import APIRouter, Depends, HTTPException, Path, Query
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from fastapi.routing import APIRoute
from pydantic import BaseModel, ConfigDict, Field, field_validator
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from app import messaging
from app.auth.current_user import current_user
from app.crud.notification import NotificationEvents, create_notification
from app.db import get_session
from app.db.models import User
from app.realtime.notifications import (
    MessagesNotifier,
    NotificationsNotifier,
    get_messages_notifier,
    get_notifications_notifier,
)

logger = logging.getLogger(__name__)


class PrivateMessageRoute(APIRoute):
    def get_route_handler(self):
        handler = super().get_route_handler()

        async def private_handler(request):
            try:
                response = await handler(request)
            except RequestValidationError:
                # FastAPI's default validation payload echoes invalid input.
                response = JSONResponse({"detail": "Invalid messaging request"}, status_code=422)
            except HTTPException as error:
                response = JSONResponse({"detail": error.detail}, status_code=error.status_code, headers=error.headers)
            except SQLAlchemyError:
                # Neither SQL parameters nor PostgreSQL DETAIL may reach logs.
                # get_session closes/rolls back the failed transaction.
                logger.error("Messaging database operation failed")
                response = JSONResponse({"detail": "Messaging temporarily unavailable"}, status_code=503)
            response.headers["Cache-Control"] = "no-store"
            return response

        return private_handler


router = APIRouter(route_class=PrivateMessageRoute)


class SendMessageBody(BaseModel):
    model_config = ConfigDict(extra="forbid")
    body: str = Field(min_length=1, max_length=1000, strict=True)

    @field_validator("body", mode="before")
    @classmethod
    def valid_body(cls, value):
        try:
            return messaging.validate_body(value)
        except HTTPException:
            raise ValueError("Invalid message body") from None


class MessageResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    sender_id: int
    recipient_id: int
    body: str
    created_at: datetime.datetime


class ParticipantResponse(BaseModel):
    id: int
    display_name: str
    avatar_url: str


class HistoryResponse(BaseModel):
    participant: ParticipantResponse
    can_send: bool
    messages: list[MessageResponse]
    next_before_id: int | None


class ConversationResponse(BaseModel):
    participant: ParticipantResponse
    can_send: bool
    last_message: MessageResponse


class ConversationsResponse(BaseModel):
    conversations: list[ConversationResponse]
    next_after_user_id: int | None


@router.get("/conversations", response_model=ConversationsResponse)
def list_conversations(
    limit: int = Query(messaging.DEFAULT_LIMIT, ge=1, le=messaging.MAX_LIMIT),
    after_user_id: int | None = Query(None, ge=1, le=messaging.MAX_ID),
    me: User = Depends(current_user), session: Session = Depends(get_session),
):
    return messaging.conversations(session, me.id, limit=limit, after_user_id=after_user_id)


@router.get("/{user_id}", response_model=HistoryResponse)
def get_history(
    user_id: int = Path(ge=1, le=messaging.MAX_ID),
    limit: int = Query(messaging.DEFAULT_LIMIT, ge=1, le=messaging.MAX_LIMIT),
    before_id: int | None = Query(None, ge=1, le=messaging.MAX_ID),
    me: User = Depends(current_user), session: Session = Depends(get_session),
):
    return messaging.history(session, me.id, user_id, limit=limit, before_id=before_id)


@router.post("/{user_id}", response_model=MessageResponse, status_code=201)
def create_message(
    body: SendMessageBody,
    user_id: int = Path(ge=1, le=messaging.MAX_ID),
    me: User = Depends(current_user), session: Session = Depends(get_session),
    notify_messages: MessagesNotifier = Depends(get_messages_notifier),
    notify_notifications: NotificationsNotifier = Depends(get_notifications_notifier),
):
    message = messaging.send_message(session, me.id, user_id, body.body)
    # Materialize before commit: no lazy database reads after a successful write.
    result = MessageResponse.model_validate(message)
    display_name = "User"
    if me.profile is not None:
        display_name = me.profile.display_name
    events: NotificationEvents = []
    create_notification(
        session,
        result.recipient_id,
        actor_id=result.sender_id,
        event_type="message.created",
        event_key=f"messages:{result.id}:created",
        message=f"New message from {display_name}.",
        events=events,
    )
    session.commit()
    notify_messages(result.sender_id, result.recipient_id)
    notify_notifications(events)
    return result
