import hmac
import os
import time
from typing import Optional

from fastapi import FastAPI, Header, HTTPException
from fastapi.responses import JSONResponse
from pydantic import BaseModel
from telethon import TelegramClient, utils
from telethon.errors import FloodWaitError, SessionPasswordNeededError
from telethon.sessions import StringSession
from telethon.tl.functions.messages import GetDialogFiltersRequest
from telethon.tl.types import MessageMediaWebPage

TG_API_ID = int(os.environ.get("TG_API_ID", "0"))
TG_API_HASH = os.environ.get("TG_API_HASH", "")
BRIDGE_SECRET = (
    os.environ.get("MASTER_BRIDGE_SECRET")
    or os.environ.get("BRIDGE_SECRET")
    or ""
).strip()

app = FastAPI(title="TeleSync MTProto Bridge", version="2.1.0")

# Optional backward-compatibility fallback when a legacy client omits temp_session
PENDING_LOGINS: dict[str, dict] = {}


def verify_bridge_secret(
    x_bridge_secret: Optional[str],
    authorization: Optional[str] = None,
) -> None:
    if not BRIDGE_SECRET:
        raise HTTPException(
            status_code=500,
            detail="MASTER_BRIDGE_SECRET / BRIDGE_SECRET is not configured",
        )
    candidate = (x_bridge_secret or "").strip()
    if not candidate and authorization:
        auth_clean = authorization.strip()
        if auth_clean.lower().startswith("bearer "):
            candidate = auth_clean[7:].strip()
    if not candidate or not hmac.compare_digest(candidate, BRIDGE_SECRET):
        raise HTTPException(status_code=401, detail="Unauthorized bridge request")


def require_telegram_app_creds() -> None:
    if not TG_API_ID or not TG_API_HASH:
        raise HTTPException(
            status_code=500,
            detail="TG_API_ID and TG_API_HASH environment variables are required",
        )


class SendCodeRequest(BaseModel):
    phone_number: str


class VerifyCodeRequest(BaseModel):
    phone_number: str
    phone_code_hash: str
    otp_code: str
    temp_session: Optional[str] = None
    two_factor_password: Optional[str] = None
    password: Optional[str] = None


class DispatchRequest(BaseModel):
    session_string: str
    target_chat_id: str
    mode: str = "copy"
    source_ref: Optional[str] = None
    source_message_id: Optional[int] = None
    text: str = ""
    media_type: str = "none"
    media_url: str = ""


class SyncFoldersRequest(BaseModel):
    session_string: str


class AccountDialogsRequest(BaseModel):
    session_string: str
    limit: int = 50


class AccountMessagesRequest(BaseModel):
    session_string: str
    chat_id: str
    limit: int = 20


class AccountSendRequest(BaseModel):
    session_string: str
    chat_id: str
    text: str


@app.get("/health")
async def health():
    return {
        "ok": True,
        "status": "online",
        "stateless": True,
        "configured": bool(TG_API_ID and TG_API_HASH and BRIDGE_SECRET),
        "ts": int(time.time()),
    }


@app.post("/keep-alive")
async def keep_alive(x_bridge_secret: Optional[str] = Header(default=None)):
    verify_bridge_secret(x_bridge_secret)
    return {"ok": True, "status": "online", "stateless": True, "ts": int(time.time())}


@app.post("/auth/send-code")
async def auth_send_code(
    payload: SendCodeRequest,
    x_bridge_secret: Optional[str] = Header(default=None),
):
    verify_bridge_secret(x_bridge_secret)
    require_telegram_app_creds()

    client = TelegramClient(StringSession(), TG_API_ID, TG_API_HASH)
    await client.connect()
    try:
        sent = await client.send_code_request(payload.phone_number)
        temp_session = client.session.save()
        # Store briefly only as a fallback for legacy callers that do not pass temp_session
        PENDING_LOGINS[sent.phone_code_hash] = {
            "phone": payload.phone_number,
            "session": temp_session,
            "created_at": time.time(),
        }
        return {
            "ok": True,
            "phone_code_hash": sent.phone_code_hash,
            "temp_session": temp_session,
            "message": "Verification code sent to your Telegram app.",
        }
    except FloodWaitError as e:
        return JSONResponse(
            status_code=429,
            content={
                "ok": False,
                "error_code": "FLOOD_WAIT",
                "retry_after": e.seconds,
                "detail": f"Telegram rate limit active. Retry after {e.seconds}s.",
            },
        )
    finally:
        await client.disconnect()


@app.post("/auth/verify-code")
async def auth_verify_code(
    payload: VerifyCodeRequest,
    x_bridge_secret: Optional[str] = Header(default=None),
):
    verify_bridge_secret(x_bridge_secret)
    require_telegram_app_creds()

    # Stateless path: prefer temp_session from request body (works on Vercel/serverless)
    session_source = (payload.temp_session or "").strip()
    pending = None
    if not session_source:
        pending = PENDING_LOGINS.get(payload.phone_code_hash)
        if pending:
            session_source = str(pending.get("session") or "")

    if not session_source:
        raise HTTPException(
            status_code=400,
            detail="Verification session expired. Please request a new code.",
        )

    two_fa_password = payload.two_factor_password or payload.password
    client = TelegramClient(StringSession(session_source), TG_API_ID, TG_API_HASH)
    await client.connect()
    try:
        try:
            await client.sign_in(
                phone=payload.phone_number,
                code=payload.otp_code,
                phone_code_hash=payload.phone_code_hash,
            )
        except SessionPasswordNeededError:
            updated_temp_session = client.session.save()
            if pending is not None:
                pending["session"] = updated_temp_session
            if not two_fa_password:
                return JSONResponse(
                    status_code=428,
                    content={
                        "ok": False,
                        "requires_2fa": True,
                        "temp_session": updated_temp_session,
                        "detail": "Two-Step Verification password required.",
                    },
                )
            await client.sign_in(password=two_fa_password)

        me = await client.get_me()
        session_string = client.session.save()
        PENDING_LOGINS.pop(payload.phone_code_hash, None)

        return {
            "ok": True,
            "session_string": session_string,
            "username": getattr(me, "username", "") or "",
            "phone": getattr(me, "phone", payload.phone_number) or payload.phone_number,
        }
    except FloodWaitError as e:
        return JSONResponse(
            status_code=429,
            content={
                "ok": False,
                "error_code": "FLOOD_WAIT",
                "retry_after": e.seconds,
                "detail": f"Telegram rate limit active. Retry after {e.seconds}s.",
            },
        )
    finally:
        await client.disconnect()


@app.post("/dispatch")
async def dispatch_post(
    payload: DispatchRequest,
    x_bridge_secret: Optional[str] = Header(default=None),
    authorization: Optional[str] = Header(default=None),
):
    verify_bridge_secret(x_bridge_secret, authorization)
    require_telegram_app_creds()

    session_str = (payload.session_string or "").strip()
    if not session_str:
        return JSONResponse(
            status_code=400,
            content={"ok": False, "error_code": "MISSING_SESSION", "error": "Missing Telegram session string."},
        )

    client = TelegramClient(StringSession(session_str), TG_API_ID, TG_API_HASH)
    await client.connect()
    try:
        target = _parse_chat_target(payload.target_chat_id)
        has_media_url = payload.media_type in ("image", "video") and bool((payload.media_url or "").strip())
        has_text = bool((payload.text or "").strip())

        if payload.mode == "forward" and payload.source_ref and payload.source_message_id:
            source = _parse_chat_target(payload.source_ref)
            msg = await client.forward_messages(target, payload.source_message_id, source)
        elif payload.mode == "copy" and payload.source_ref and payload.source_message_id and not has_text and not has_media_url:
            source = _parse_chat_target(payload.source_ref)
            source_msg = await client.get_messages(source, ids=payload.source_message_id)
            if source_msg is None:
                return JSONResponse(
                    status_code=400,
                    content={
                        "ok": False,
                        "error_code": "MESSAGE_NOT_FOUND",
                        "error": (
                            f"Source post #{payload.source_message_id} was not found in {payload.source_ref}. "
                            "Make sure your personal account is a member of the channel and the post ID is valid."
                        ),
                    },
                )
            msg_text = getattr(source_msg, "message", None) or ""
            msg_entities = getattr(source_msg, "entities", None) or None
            msg_media = getattr(source_msg, "media", None)
            has_attachable_media = msg_media is not None and not isinstance(msg_media, MessageMediaWebPage)

            if has_attachable_media:
                msg = await client.send_file(
                    target,
                    msg_media,
                    caption=msg_text,
                    formatting_entities=msg_entities,
                )
            elif msg_text:
                msg = await client.send_message(
                    target,
                    msg_text,
                    formatting_entities=msg_entities,
                )
            else:
                return JSONResponse(
                    status_code=400,
                    content={
                        "ok": False,
                        "error_code": "EMPTY_SOURCE_MESSAGE",
                        "error": "Source message has no copyable text or media content.",
                    },
                )
        elif has_media_url:
            msg = await client.send_file(target, payload.media_url, caption=payload.text)
        elif has_text:
            msg = await client.send_message(target, payload.text)
        else:
            return JSONResponse(
                status_code=400,
                content={
                    "ok": False,
                    "error_code": "MISSING_MESSAGE_CONTENT",
                    "error": "No source message ID or message text provided for dispatch.",
                },
            )

        if isinstance(msg, list):
            msg = msg[0] if msg else None
        msg_id = str(msg.id) if (msg is not None and hasattr(msg, "id") and msg.id) else ""

        if not msg_id:
            return JSONResponse(
                status_code=502,
                content={
                    "ok": False,
                    "error_code": "MISSING_MESSAGE_ID",
                    "error": "Telegram did not return a message ID for this dispatch.",
                },
            )

        return {
            "ok": True,
            "message_id": msg_id,
            "telegram_message_id": msg_id,
            "chat_id": str(payload.target_chat_id),
        }
    except FloodWaitError as e:
        return JSONResponse(
            status_code=429,
            content={
                "ok": False,
                "error_code": "FLOOD_WAIT",
                "retry_after": e.seconds,
                "error": f"FLOOD_WAIT_{e.seconds}",
            },
        )
    except Exception as exc:
        return JSONResponse(
            status_code=502,
            content={"ok": False, "error_code": "TELEGRAM_ERROR", "error": str(exc)},
        )
    finally:
        await client.disconnect()


def _extract_filter_title(raw_title) -> str:
    if raw_title is None:
        return ""
    if hasattr(raw_title, "text"):
        return str(raw_title.text or "").strip()
    return str(raw_title).strip()


def _safe_peer_id(peer) -> Optional[str]:
    try:
        return str(utils.get_peer_id(peer))
    except Exception:
        return None


@app.post("/groups/sync")
@app.post("/folders/sync")
async def sync_groups_and_folders(
    payload: SyncFoldersRequest,
    x_bridge_secret: Optional[str] = Header(default=None),
):
    verify_bridge_secret(x_bridge_secret)
    require_telegram_app_creds()

    session_str = (payload.session_string or "").strip()
    if not session_str:
        raise HTTPException(status_code=400, detail="Missing Telegram session string.")

    client = TelegramClient(StringSession(session_str), TG_API_ID, TG_API_HASH)
    await client.connect()
    try:
        dialogs = await client.get_dialogs(limit=250)
        groups_list: list[dict] = []
        groups_by_id: dict[str, dict] = {}

        for dialog in dialogs:
            if not (dialog.is_group or dialog.is_channel):
                continue
            entity = dialog.entity
            gid = str(dialog.id)
            username_raw = getattr(entity, "username", None)
            member_count = int(getattr(entity, "participants_count", 0) or 0)
            entry = {
                "id": gid,
                "title": str(dialog.title or dialog.name or gid).strip(),
                "username": f"@{username_raw}" if username_raw else "",
                "member_count": max(0, member_count),
                "is_channel": bool(dialog.is_channel and not dialog.is_group),
            }
            groups_list.append(entry)
            groups_by_id[gid] = entry

        folders_list: list[dict] = []
        try:
            raw_result = await client(GetDialogFiltersRequest())
            raw_filters = getattr(raw_result, "filters", raw_result)
            if isinstance(raw_filters, list):
                for flt in raw_filters:
                    flt_id = getattr(flt, "id", None)
                    title = _extract_filter_title(getattr(flt, "title", None))
                    if flt_id is None or not title:
                        continue

                    excluded_ids: set[str] = set()
                    for peer in getattr(flt, "exclude_peers", None) or []:
                        pid = _safe_peer_id(peer)
                        if pid:
                            excluded_ids.add(pid)

                    matched_ids: list[str] = []
                    seen_ids: set[str] = set()

                    for peer in list(getattr(flt, "pinned_peers", None) or []) + list(
                        getattr(flt, "include_peers", None) or []
                    ):
                        pid = _safe_peer_id(peer)
                        if pid and pid in groups_by_id and pid not in seen_ids and pid not in excluded_ids:
                            seen_ids.add(pid)
                            matched_ids.append(pid)

                    include_groups = bool(getattr(flt, "groups", False))
                    include_broadcasts = bool(getattr(flt, "broadcasts", False))
                    if include_groups or include_broadcasts:
                        for gid, grp in groups_by_id.items():
                            if gid in seen_ids or gid in excluded_ids:
                                continue
                            if (include_groups and not grp["is_channel"]) or (
                                include_broadcasts and grp["is_channel"]
                            ):
                                seen_ids.add(gid)
                                matched_ids.append(gid)

                    folders_list.append(
                        {
                            "id": str(flt_id),
                            "title": title,
                            "group_ids": matched_ids,
                            "groups": [groups_by_id[gid] for gid in matched_ids if gid in groups_by_id],
                        }
                    )
        except Exception:
            # Return live groups even if dialog filters cannot be retrieved on this Telegram client version
            pass

        return {
            "ok": True,
            "groups": groups_list,
            "folders": folders_list,
        }
    except FloodWaitError as e:
        return JSONResponse(
            status_code=429,
            content={
                "ok": False,
                "error_code": "FLOOD_WAIT",
                "retry_after": e.seconds,
                "detail": f"Telegram rate limit active. Retry after {e.seconds}s.",
            },
        )
    except Exception as exc:
        raise HTTPException(
            status_code=500,
            detail=f"Unable to sync live Telegram groups and folders: {str(exc)}",
        )
    finally:
        await client.disconnect()


def _parse_chat_target(chat_id: str):
    cleaned = (chat_id or "").strip()
    if cleaned.startswith("-100-100") and cleaned[8:].isdigit():
        cleaned = f"-100{cleaned[8:]}"
    if cleaned.lstrip("-").isdigit():
        return int(cleaned)
    return cleaned


def _format_sender_name(sender, is_outgoing: bool) -> str:
    if sender is None:
        return "You" if is_outgoing else "Telegram"
    first = str(getattr(sender, "first_name", "") or "").strip()
    last = str(getattr(sender, "last_name", "") or "").strip()
    full = f"{first} {last}".strip()
    if full:
        return full
    title = str(getattr(sender, "title", "") or "").strip()
    if title:
        return title
    username = str(getattr(sender, "username", "") or "").strip()
    if username:
        return f"@{username}"
    return "You" if is_outgoing else "Unknown"


@app.post("/account/dialogs")
async def account_dialogs(
    payload: AccountDialogsRequest,
    x_bridge_secret: Optional[str] = Header(default=None),
    authorization: Optional[str] = Header(default=None),
):
    verify_bridge_secret(x_bridge_secret, authorization)
    require_telegram_app_creds()

    session_str = (payload.session_string or "").strip()
    if not session_str:
        raise HTTPException(status_code=400, detail="Missing Telegram session string.")

    limit = max(1, min(100, int(payload.limit or 50)))
    client = TelegramClient(StringSession(session_str), TG_API_ID, TG_API_HASH)
    await client.connect()
    try:
        dialogs = await client.get_dialogs(limit=limit)
        items: list[dict] = []
        for dialog in dialogs:
            entity = dialog.entity
            username_raw = getattr(entity, "username", None)
            if dialog.is_channel and not dialog.is_group:
                dialog_type = "channel"
            elif dialog.is_group:
                dialog_type = "group"
            else:
                dialog_type = "user"

            last_msg_obj = getattr(dialog, "message", None)
            last_text = ""
            if last_msg_obj is not None:
                raw_text = str(getattr(last_msg_obj, "message", "") or "").strip()
                if raw_text:
                    last_text = raw_text[:180]
                elif getattr(last_msg_obj, "media", None) is not None:
                    last_text = "[Media attachment]"

            dialog_date = getattr(dialog, "date", None)
            items.append(
                {
                    "id": str(dialog.id),
                    "title": str(dialog.title or dialog.name or dialog.id).strip(),
                    "type": dialog_type,
                    "username": f"@{username_raw}" if username_raw else "",
                    "unread_count": max(0, int(getattr(dialog, "unread_count", 0) or 0)),
                    "last_message": last_text,
                    "last_message_date": dialog_date.isoformat() if dialog_date else "",
                }
            )

        return {"ok": True, "dialogs": items}
    except FloodWaitError as e:
        return JSONResponse(
            status_code=429,
            content={
                "ok": False,
                "error_code": "FLOOD_WAIT",
                "retry_after": e.seconds,
                "detail": f"Telegram rate limit active. Retry after {e.seconds}s.",
            },
        )
    except Exception as exc:
        return JSONResponse(
            status_code=502,
            content={
                "ok": False,
                "error": str(exc),
                "detail": f"Unable to load live Telegram dialogs: {str(exc)}",
            },
        )
    finally:
        await client.disconnect()


@app.post("/account/messages")
async def account_messages(
    payload: AccountMessagesRequest,
    x_bridge_secret: Optional[str] = Header(default=None),
    authorization: Optional[str] = Header(default=None),
):
    verify_bridge_secret(x_bridge_secret, authorization)
    require_telegram_app_creds()

    session_str = (payload.session_string or "").strip()
    chat_id_raw = (payload.chat_id or "").strip()
    if not session_str:
        raise HTTPException(status_code=400, detail="Missing Telegram session string.")
    if not chat_id_raw:
        raise HTTPException(status_code=400, detail="Missing chat_id.")

    limit = max(1, min(50, int(payload.limit or 20)))
    target = _parse_chat_target(chat_id_raw)
    client = TelegramClient(StringSession(session_str), TG_API_ID, TG_API_HASH)
    await client.connect()
    try:
        raw_messages = await client.get_messages(target, limit=limit)
        items: list[dict] = []
        for msg in reversed(list(raw_messages)):
            if msg is None:
                continue
            is_outgoing = bool(getattr(msg, "out", False))
            sender_obj = None
            try:
                sender_obj = await msg.get_sender()
            except Exception:
                sender_obj = getattr(msg, "sender", None)
            text = str(getattr(msg, "message", "") or "").strip()
            if not text and getattr(msg, "media", None) is not None:
                text = "[Media attachment]"
            msg_date = getattr(msg, "date", None)
            items.append(
                {
                    "id": str(msg.id),
                    "sender": _format_sender_name(sender_obj, is_outgoing),
                    "is_outgoing": is_outgoing,
                    "text": text,
                    "date": msg_date.isoformat() if msg_date else "",
                }
            )

        return {"ok": True, "chat_id": chat_id_raw, "messages": items}
    except FloodWaitError as e:
        return JSONResponse(
            status_code=429,
            content={
                "ok": False,
                "error_code": "FLOOD_WAIT",
                "retry_after": e.seconds,
                "detail": f"Telegram rate limit active. Retry after {e.seconds}s.",
            },
        )
    except Exception as exc:
        return JSONResponse(
            status_code=502,
            content={
                "ok": False,
                "error": str(exc),
                "detail": f"Unable to load live messages: {str(exc)}",
            },
        )
    finally:
        await client.disconnect()


@app.post("/account/send")
async def account_send(
    payload: AccountSendRequest,
    x_bridge_secret: Optional[str] = Header(default=None),
    authorization: Optional[str] = Header(default=None),
):
    verify_bridge_secret(x_bridge_secret, authorization)
    require_telegram_app_creds()

    session_str = (payload.session_string or "").strip()
    chat_id_raw = (payload.chat_id or "").strip()
    message_text = (payload.text or "").strip()
    if not session_str:
        raise HTTPException(status_code=400, detail="Missing Telegram session string.")
    if not chat_id_raw:
        raise HTTPException(status_code=400, detail="Missing chat_id.")
    if not message_text:
        raise HTTPException(status_code=400, detail="Message text cannot be empty.")

    target = _parse_chat_target(chat_id_raw)
    client = TelegramClient(StringSession(session_str), TG_API_ID, TG_API_HASH)
    await client.connect()
    try:
        sent_msg = await client.send_message(target, message_text)
        msg_id = str(sent_msg.id) if (sent_msg is not None and hasattr(sent_msg, "id") and sent_msg.id) else ""
        if not msg_id:
            return JSONResponse(
                status_code=502,
                content={
                    "ok": False,
                    "error_code": "MISSING_MESSAGE_ID",
                    "error": "Telegram did not return a confirmed telegram_message_id.",
                    "detail": "Telegram did not return a confirmed telegram_message_id.",
                },
            )
        sent_date = getattr(sent_msg, "date", None)
        return {
            "ok": True,
            "chat_id": chat_id_raw,
            "telegram_message_id": msg_id,
            "message_id": msg_id,
            "date": sent_date.isoformat() if sent_date else "",
        }
    except FloodWaitError as e:
        return JSONResponse(
            status_code=429,
            content={
                "ok": False,
                "error_code": "FLOOD_WAIT",
                "retry_after": e.seconds,
                "detail": f"Telegram rate limit active. Retry after {e.seconds}s.",
            },
        )
    except Exception as exc:
        return JSONResponse(
            status_code=502,
            content={
                "ok": False,
                "error": str(exc),
                "detail": f"Failed to send live Telegram message: {str(exc)}",
            },
        )
    finally:
        await client.disconnect()
