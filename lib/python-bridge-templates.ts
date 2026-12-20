export function generatePythonMainPy(): string {
  return `import hmac
import os
import time
from typing import Optional

from fastapi import FastAPI, Header, HTTPException
from pydantic import BaseModel
from telethon import TelegramClient
from telethon.errors import FloodWaitError, SessionPasswordNeededError
from telethon.sessions import StringSession

TG_API_ID = int(os.environ.get("TG_API_ID", "0"))
TG_API_HASH = os.environ.get("TG_API_HASH", "")
BRIDGE_SECRET = os.environ.get("BRIDGE_SECRET", "")

app = FastAPI(title="TeleSync MTProto Bridge", version="1.0.0")

# Ephemeral login state keyed by phone_code_hash (cleaned up after verification)
PENDING_LOGINS: dict[str, dict] = {}


def verify_bridge_secret(x_bridge_secret: Optional[str]) -> None:
    if not BRIDGE_SECRET:
        raise HTTPException(status_code=500, detail="BRIDGE_SECRET is not configured")
    if not x_bridge_secret or not hmac.compare_digest(x_bridge_secret, BRIDGE_SECRET):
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
    two_factor_password: Optional[str] = None


class DispatchRequest(BaseModel):
    session_string: str
    target_chat_id: str
    mode: str = "copy"
    source_ref: Optional[str] = None
    source_message_id: Optional[int] = None
    text: str = ""
    media_type: str = "none"
    media_url: str = ""


@app.get("/health")
async def health():
    return {
        "ok": True,
        "status": "online",
        "configured": bool(TG_API_ID and TG_API_HASH and BRIDGE_SECRET),
        "ts": int(time.time()),
    }


@app.post("/keep-alive")
async def keep_alive(x_bridge_secret: Optional[str] = Header(default=None)):
    verify_bridge_secret(x_bridge_secret)
    return {"ok": True, "status": "online", "ts": int(time.time())}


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
        PENDING_LOGINS[sent.phone_code_hash] = {
            "phone": payload.phone_number,
            "session": temp_session,
            "created_at": time.time(),
        }
        return {
            "ok": True,
            "phone_code_hash": sent.phone_code_hash,
            "message": "Verification code sent to your Telegram app.",
        }
    except FloodWaitError as e:
        raise HTTPException(
            status_code=429,
            detail=f"Telegram rate limit active. Retry after {e.seconds}s.",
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

    pending = PENDING_LOGINS.get(payload.phone_code_hash)
    if not pending:
        raise HTTPException(
            status_code=400,
            detail="Verification session expired. Please request a new code.",
        )

    client = TelegramClient(StringSession(pending["session"]), TG_API_ID, TG_API_HASH)
    await client.connect()
    try:
        try:
            await client.sign_in(
                phone=payload.phone_number,
                code=payload.otp_code,
                phone_code_hash=payload.phone_code_hash,
            )
        except SessionPasswordNeededError:
            if not payload.two_factor_password:
                pending["session"] = client.session.save()
                raise HTTPException(
                    status_code=428,
                    detail="Two-Step Verification password required.",
                )
            await client.sign_in(password=payload.two_factor_password)

        me = await client.get_me()
        session_string = client.session.save()
        PENDING_LOGINS.pop(payload.phone_code_hash, None)

        return {
            "ok": True,
            "session_string": session_string,
            "username": getattr(me, "username", "") or "",
            "phone": getattr(me, "phone", payload.phone_number) or payload.phone_number,
        }
    finally:
        await client.disconnect()


@app.post("/dispatch")
async def dispatch_post(
    payload: DispatchRequest,
    x_bridge_secret: Optional[str] = Header(default=None),
):
    verify_bridge_secret(x_bridge_secret)
    require_telegram_app_creds()

    client = TelegramClient(StringSession(payload.session_string), TG_API_ID, TG_API_HASH)
    await client.connect()
    try:
        target = int(payload.target_chat_id) if payload.target_chat_id.lstrip("-").isdigit() else payload.target_chat_id
        if payload.mode == "forward" and payload.source_ref and payload.source_message_id:
            source = int(payload.source_ref) if payload.source_ref.lstrip("-").isdigit() else payload.source_ref
            msg = await client.forward_messages(target, payload.source_message_id, source)
            msg_id = str(msg.id) if hasattr(msg, "id") else ""
        else:
            if payload.media_type in ("image", "video") and payload.media_url:
                msg = await client.send_file(target, payload.media_url, caption=payload.text)
            else:
                msg = await client.send_message(target, payload.text)
            msg_id = str(msg.id) if hasattr(msg, "id") else ""

        return {"ok": True, "message_id": msg_id}
    except FloodWaitError as e:
        return {"ok": False, "flood_wait_seconds": e.seconds, "error": f"FLOOD_WAIT_{e.seconds}"}
    except Exception as exc:
        return {"ok": False, "error": str(exc)}
    finally:
        await client.disconnect()
`;
}

export function generateRequirementsTxt(): string {
  return `fastapi==0.115.6
uvicorn[standard]==0.32.1
telethon==1.37.0
pydantic==2.10.3
`;
}

export function generateRenderYaml(appBaseUrl?: string): string {
  const commentLine = appBaseUrl
    ? `# Configured service URL: ${appBaseUrl.trim().replace(/\/+$/, '')}`
    : '# Deploy this service to Render and paste the live URL into Admin -> Settings -> Server Connection';

  return `${commentLine}
services:
  - type: web
    name: telesync-mtproto-bridge
    runtime: python
    plan: free
    buildCommand: pip install -r requirements.txt
    startCommand: uvicorn main:app --host 0.0.0.0 --port $PORT
    healthCheckPath: /health
    envVars:
      - key: TG_API_ID
        sync: false
      - key: TG_API_HASH
        sync: false
      - key: BRIDGE_SECRET
        sync: false
`;
}
