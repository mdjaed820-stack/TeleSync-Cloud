"""
TeleSync Cloud - Telethon Userbot Plugin (Admin & Offline Sync)
Install via: .install https://<your-domain>/telesync.py
Commands:
  .tsconnect <url> <api_key>        - Connect and sync offline autopilot settings
  .tssync                           - Pull latest offline settings from /api/userbot/settings
  .tsstatus                         - Show current connection & offline autopilot status
  .tsstats                          - Show live TeleSync Cloud admin overview stats
  .tsusers                          - List recent users with plan, status, and expiry date
  .tsplan <email> [days] [plan]     - Grant or extend a user's plan (default 30 days, Growth Pro)
  .tsreqs                           - List pending 30-day TrxID subscription requests
  .tsapprove <request_id>           - Approve a pending request (+30 days)
  .tsreject <request_id>            - Reject a pending request
"""

import asyncio
import json
import time
import aiohttp
from telethon import events

CFG_URL = "telesync_url"
CFG_API_KEY = "telesync_api_key"
CFG_OFFLINE_CHANNEL = "offline_channel_id"
CFG_OFFLINE_POSTS = "offline_post_ids"
CFG_OFFLINE_MINUTES = "offline_minutes"
CFG_AUTOPILOT = "autopilot"
CFG_LAST_SYNC = "telesync_last_sync"
CFG_CONNECTED_AT = "telesync_connected_at"


def setup(client, get_cfg, set_cfg):
    def cfg_get(key, default=None):
        try:
            val = get_cfg(key, default)
        except TypeError:
            val = get_cfg(key)
        if val is None or val == "":
            return default
        return val

    def cfg_set(key, value):
        try:
            set_cfg(key, value)
        except Exception:
            set_cfg(key, json.dumps(value) if not isinstance(value, str) else value)

    def normalize_url(raw_url):
        url = (raw_url or "").strip().strip('"').strip("'").rstrip("/")
        if not url:
            return ""
        if not url.startswith("http://") and not url.startswith("https://"):
            url = "https://" + url
        low = url.lower()
        for suffix in ("/api/userbot/settings", "/api/userbot"):
            if low.endswith(suffix):
                url = url[: len(url) - len(suffix)].rstrip("/")
                break
        return url

    def mask_key(api_key):
        clean = (api_key or "").strip()
        if len(clean) <= 8:
            return "*" * len(clean)
        return clean[:4] + "..." + clean[-4:]

    def get_connection():
        base_url = normalize_url(cfg_get(CFG_URL, ""))
        api_key = str(cfg_get(CFG_API_KEY, "") or "").strip()
        return base_url, api_key

    def format_date_short(iso_str):
        if not iso_str:
            return "none"
        text = str(iso_str).strip()
        if len(text) >= 10 and text[4:5] == "-" and text[7:8] == "-":
            return text[:10]
        return text

    def parse_bool(val, default=False):
        if isinstance(val, bool):
            return val
        if isinstance(val, (int, float)):
            return val != 0
        if isinstance(val, str):
            low = val.strip().lower()
            if low in ("1", "true", "yes", "on", "enabled"):
                return True
            if low in ("0", "false", "no", "off", "disabled"):
                return False
        return default

    def parse_int(val, default=30):
        try:
            parsed = int(float(val))
            return parsed if parsed >= 0 else default
        except (TypeError, ValueError):
            return default

    def parse_post_ids(val):
        if val is None or val == "":
            return []
        if isinstance(val, list):
            out = []
            for item in val:
                s = str(item).strip()
                if s:
                    out.append(int(s) if s.lstrip("-").isdigit() else s)
            return out
        if isinstance(val, str):
            raw = val.strip()
            if raw.startswith("["):
                try:
                    loaded = json.loads(raw)
                    if isinstance(loaded, list):
                        return parse_post_ids(loaded)
                except Exception:
                    pass
            parts = [p.strip() for p in raw.split(",") if p.strip()]
            return [int(p) if p.lstrip("-").isdigit() else p for p in parts]
        return [val]

    def extract_offline_settings(payload):
        if not isinstance(payload, dict):
            return {}
        data = payload.get("settings") if isinstance(payload.get("settings"), dict) else payload
        channel_raw = data.get("offline_channel_id", "")
        channel_id = "" if channel_raw is None else str(channel_raw).strip()
        post_ids = parse_post_ids(data.get("offline_post_ids", []))
        offline_minutes = parse_int(data.get("offline_minutes", 30), 30)
        autopilot = parse_bool(data.get("autopilot", False), False)
        return {
            "offline_channel_id": channel_id,
            "offline_post_ids": post_ids,
            "offline_minutes": offline_minutes,
            "autopilot": autopilot,
        }

    def save_offline_settings(settings_dict):
        cfg_set(CFG_OFFLINE_CHANNEL, settings_dict.get("offline_channel_id", ""))
        cfg_set(CFG_OFFLINE_POSTS, json.dumps(settings_dict.get("offline_post_ids", [])))
        cfg_set(CFG_OFFLINE_MINUTES, str(settings_dict.get("offline_minutes", 30)))
        cfg_set(CFG_AUTOPILOT, "1" if settings_dict.get("autopilot", False) else "0")
        cfg_set(CFG_LAST_SYNC, time.strftime("%Y-%m-%d %H:%M:%S UTC", time.gmtime()))

    async def api_request(base_url, api_key, method, path, payload=None):
        endpoint = base_url.rstrip("/") + path
        headers = {
            "Authorization": "Bearer " + api_key,
            "X-API-Key": api_key,
            "Accept": "application/json",
            "User-Agent": "TeleSync-Userbot/2.0",
        }
        if payload is not None:
            headers["Content-Type"] = "application/json"

        timeout = aiohttp.ClientTimeout(total=15)
        async with aiohttp.ClientSession(timeout=timeout) as session:
            req_kwargs = {"headers": headers}
            if payload is not None:
                req_kwargs["json"] = payload
            async with session.request(method, endpoint, **req_kwargs) as resp:
                raw_text = await resp.text()
                try:
                    data = json.loads(raw_text) if raw_text else {}
                except Exception:
                    data = {}
                if resp.status == 401 or resp.status == 403:
                    err = data.get("error") or ("Authentication failed (HTTP " + str(resp.status) + ")")
                    raise RuntimeError(err)
                if resp.status >= 400:
                    err = data.get("error") or ("Server returned HTTP " + str(resp.status))
                    raise RuntimeError(err)
                if not isinstance(data, dict):
                    raise RuntimeError("Invalid JSON response from " + path)
                return data

    async def fetch_userbot_settings(base_url, api_key):
        data = await api_request(base_url, api_key, "GET", "/api/userbot/settings")
        return extract_offline_settings(data)

    def format_settings_lines(settings_dict):
        post_ids = settings_dict.get("offline_post_ids", [])
        posts_label = ", ".join(str(p) for p in post_ids) if post_ids else "none"
        channel_label = settings_dict.get("offline_channel_id") or "not set"
        autopilot_label = "ON" if settings_dict.get("autopilot") else "OFF"
        minutes_label = str(settings_dict.get("offline_minutes", 30)) + " min"
        return (
            "autopilot: " + autopilot_label + "\n"
            "offline_minutes: " + minutes_label + "\n"
            "offline_channel_id: " + str(channel_label) + "\n"
            "offline_post_ids: " + posts_label
        )

    async def ensure_connected_or_reply(event):
        base_url, api_key = get_connection()
        if not base_url or not api_key:
            await event.edit(
                "TeleSync is not connected.\n"
                "Run: .tsconnect <url> <api_key>"
            )
            return None, None
        return base_url, api_key

    @client.on(events.NewMessage(outgoing=True, pattern=r"^\.tsconnect(?:\s+(.*))?$"))
    async def on_tsconnect(event):
        raw_args = (event.pattern_match.group(1) or "").strip()
        parts = raw_args.split()
        if len(parts) < 2:
            await event.edit(
                "Usage: .tsconnect <url> <api_key>\n"
                "Example: .tsconnect https://your-site.example/api/userbot YOUR_API_KEY"
            )
            return

        base_url = normalize_url(parts[0])
        api_key = parts[1].strip().strip('"').strip("'")
        if not base_url or not api_key:
            await event.edit("Invalid arguments. Usage: .tsconnect <url> <api_key>")
            return

        await event.edit("Connecting to TeleSync Cloud (" + base_url + ")...")
        try:
            synced = await fetch_userbot_settings(base_url, api_key)
            cfg_set(CFG_URL, base_url)
            cfg_set(CFG_API_KEY, api_key)
            cfg_set(CFG_CONNECTED_AT, time.strftime("%Y-%m-%d %H:%M:%S UTC", time.gmtime()))
            save_offline_settings(synced)
            await event.edit(
                "TeleSync Connected & Synced\n"
                "URL: " + base_url + "\n"
                "Key: " + mask_key(api_key) + "\n\n"
                + format_settings_lines(synced)
            )
        except (aiohttp.ClientError, asyncio.TimeoutError) as net_err:
            await event.edit("Network error connecting to " + base_url + ": " + str(net_err))
        except Exception as exc:
            await event.edit("Connection failed: " + str(exc))

    @client.on(events.NewMessage(outgoing=True, pattern=r"^\.tssync(?:\s.*)?$"))
    async def on_tssync(event):
        base_url, api_key = await ensure_connected_or_reply(event)
        if not base_url:
            return

        await event.edit("Syncing offline settings from TeleSync Cloud...")
        try:
            synced = await fetch_userbot_settings(base_url, api_key)
            save_offline_settings(synced)
            await event.edit(
                "TeleSync Settings Synced\n"
                "URL: " + base_url + "\n\n"
                + format_settings_lines(synced) + "\n"
                "last_sync: " + str(cfg_get(CFG_LAST_SYNC, "just now"))
            )
        except (aiohttp.ClientError, asyncio.TimeoutError) as net_err:
            await event.edit("Sync network error: " + str(net_err))
        except Exception as exc:
            await event.edit("Sync failed: " + str(exc))

    @client.on(events.NewMessage(outgoing=True, pattern=r"^\.tsstatus(?:\s.*)?$"))
    async def on_tsstatus(event):
        base_url, api_key = get_connection()

        cached = {
            "offline_channel_id": str(cfg_get(CFG_OFFLINE_CHANNEL, "") or "").strip(),
            "offline_post_ids": parse_post_ids(cfg_get(CFG_OFFLINE_POSTS, [])),
            "offline_minutes": parse_int(cfg_get(CFG_OFFLINE_MINUTES, 30), 30),
            "autopilot": parse_bool(cfg_get(CFG_AUTOPILOT, False), False),
        }

        if not base_url or not api_key:
            await event.edit(
                "TeleSync Status: Disconnected\n"
                "Run .tsconnect <url> <api_key> to connect.\n\n"
                + format_settings_lines(cached)
            )
            return

        live_note = "Connected (live)"
        current = cached
        try:
            current = await fetch_userbot_settings(base_url, api_key)
            save_offline_settings(current)
        except Exception as exc:
            live_note = "Connected (cached - " + str(exc) + ")"

        last_sync = str(cfg_get(CFG_LAST_SYNC, "never"))
        await event.edit(
            "TeleSync Status: " + live_note + "\n"
            "URL: " + base_url + "\n"
            "Key: " + mask_key(api_key) + "\n"
            "last_sync: " + last_sync + "\n\n"
            + format_settings_lines(current)
        )

    @client.on(events.NewMessage(outgoing=True, pattern=r"^\.tsstats(?:\s.*)?$"))
    async def on_tsstats(event):
        base_url, api_key = await ensure_connected_or_reply(event)
        if not base_url:
            return

        await event.edit("Fetching TeleSync Cloud admin stats...")
        try:
            data = await api_request(base_url, api_key, "GET", "/api/userbot/stats")
            lines = [
                "TeleSync Cloud - Admin Overview",
                "-------------------------------",
                "Total Users: " + str(data.get("total_users", 0)),
                "Active 30-Day Plans: " + str(data.get("active_plans", 0)),
                "Pending Requests: " + str(data.get("pending_requests", 0)),
                "Active Auto-Post Jobs: " + str(data.get("active_jobs", 0)),
            ]
            if "total_jobs" in data:
                lines.append("Total Jobs: " + str(data.get("total_jobs", 0)))
            if "total_accounts" in data:
                lines.append("Linked Accounts: " + str(data.get("total_accounts", 0)))
            await event.edit("\n".join(lines))
        except (aiohttp.ClientError, asyncio.TimeoutError) as net_err:
            await event.edit("Stats network error: " + str(net_err))
        except Exception as exc:
            await event.edit("Stats failed: " + str(exc))

    @client.on(events.NewMessage(outgoing=True, pattern=r"^\.tsusers(?:\s+(.*))?$"))
    async def on_tsusers(event):
        base_url, api_key = await ensure_connected_or_reply(event)
        if not base_url:
            return

        raw_limit = (event.pattern_match.group(1) or "").strip()
        limit = parse_int(raw_limit, 15) if raw_limit else 15
        if limit < 1:
            limit = 15
        if limit > 50:
            limit = 50

        await event.edit("Loading TeleSync Cloud users...")
        try:
            data = await api_request(
                base_url, api_key, "GET", "/api/userbot/users?limit=" + str(limit)
            )
            users = data.get("users") or []
            if not users:
                await event.edit("TeleSync Users: none found.")
                return

            lines = ["TeleSync Users (" + str(len(users)) + "):"]
            for idx, u in enumerate(users, 1):
                email = str(u.get("email") or "unknown")
                plan_name = str(u.get("plan_name") or "Free")
                plan_status = str(u.get("plan_status") or "expired").upper()
                exp = format_date_short(u.get("plan_expires_at"))
                days_left = u.get("days_remaining", 0)
                if plan_status == "ACTIVE":
                    status_str = "ACTIVE (" + str(days_left) + "d, exp " + exp + ")"
                else:
                    status_str = plan_status + " (exp " + exp + ")"
                lines.append(str(idx) + ". " + email + " | " + plan_name + " | " + status_str)

            text = "\n".join(lines)
            if len(text) > 3900:
                text = text[:3880] + "\n...truncated"
            await event.edit(text)
        except (aiohttp.ClientError, asyncio.TimeoutError) as net_err:
            await event.edit("Users network error: " + str(net_err))
        except Exception as exc:
            await event.edit("Users failed: " + str(exc))

    @client.on(events.NewMessage(outgoing=True, pattern=r"^\.tsplan(?:\s+(.*))?$"))
    async def on_tsplan(event):
        base_url, api_key = await ensure_connected_or_reply(event)
        if not base_url:
            return

        raw_args = (event.pattern_match.group(1) or "").strip()
        parts = raw_args.split()
        if len(parts) < 1 or "@" not in parts[0]:
            await event.edit(
                "Usage: .tsplan <email> [days] [plan_name]\n"
                "Example: .tsplan user@gmail.com 30 Growth Pro"
            )
            return

        email = parts[0].strip()
        days = 30
        plan_name = "Growth Pro"

        if len(parts) >= 2:
            if parts[1].isdigit():
                days = max(1, int(parts[1]))
                if len(parts) >= 3:
                    plan_name = " ".join(parts[2:]).strip() or "Growth Pro"
            else:
                plan_name = " ".join(parts[1:]).strip() or "Growth Pro"

        await event.edit(
            "Updating plan for " + email + " (" + plan_name + ", +" + str(days) + "d)..."
        )
        try:
            res = await api_request(
                base_url,
                api_key,
                "POST",
                "/api/userbot/plan",
                {
                    "email": email,
                    "plan_name": plan_name,
                    "days": days,
                },
            )
            exp = format_date_short(res.get("plan_expires_at"))
            days_left = res.get("days_remaining", days)
            await event.edit(
                "Plan Updated\n"
                "User: " + str(res.get("email") or email) + "\n"
                "Plan: " + str(res.get("plan_name") or plan_name) + "\n"
                "Status: " + str(res.get("plan_status") or "active").upper() + "\n"
                "Added: +" + str(days) + " days\n"
                "Expires: " + exp + " (" + str(days_left) + " days left)"
            )
        except (aiohttp.ClientError, asyncio.TimeoutError) as net_err:
            await event.edit("Plan update network error: " + str(net_err))
        except Exception as exc:
            await event.edit("Plan update failed: " + str(exc))

    @client.on(events.NewMessage(outgoing=True, pattern=r"^\.tsreqs(?:\s.*)?$"))
    async def on_tsreqs(event):
        base_url, api_key = await ensure_connected_or_reply(event)
        if not base_url:
            return

        await event.edit("Loading pending 30-day requests...")
        try:
            data = await api_request(base_url, api_key, "GET", "/api/userbot/requests")
            reqs = data.get("requests") or []
            if not reqs:
                await event.edit("Pending Requests: none right now.")
                return

            lines = ["Pending 30-Day Requests (" + str(len(reqs)) + "):"]
            for idx, r in enumerate(reqs, 1):
                req_id = str(r.get("id") or "")
                email = str(r.get("email") or "unknown")
                trx = str(r.get("trx_id") or "-")
                amount = str(r.get("amount") or 0)
                plan_name = str(r.get("plan_name") or "30-Day Plan")
                lines.append(
                    str(idx)
                    + ". ID: " + req_id + "\n"
                    + "   User: " + email + " | " + plan_name + " | BDT " + amount + "\n"
                    + "   TrxID: " + trx
                )
            lines.append("\nApprove: .tsapprove <request_id>")
            lines.append("Reject: .tsreject <request_id>")

            text = "\n".join(lines)
            if len(text) > 3900:
                text = text[:3880] + "\n...truncated"
            await event.edit(text)
        except (aiohttp.ClientError, asyncio.TimeoutError) as net_err:
            await event.edit("Requests network error: " + str(net_err))
        except Exception as exc:
            await event.edit("Requests failed: " + str(exc))

    @client.on(events.NewMessage(outgoing=True, pattern=r"^\.tsapprove(?:\s+(.*))?$"))
    async def on_tsapprove(event):
        base_url, api_key = await ensure_connected_or_reply(event)
        if not base_url:
            return

        req_id = (event.pattern_match.group(1) or "").strip()
        if not req_id:
            await event.edit("Usage: .tsapprove <request_id>")
            return

        await event.edit("Approving request " + req_id + "...")
        try:
            res = await api_request(
                base_url,
                api_key,
                "POST",
                "/api/userbot/requests/approve",
                {"id": req_id},
            )
            exp = format_date_short(res.get("plan_expires_at"))
            if res.get("already_approved"):
                await event.edit(
                    "Already Approved\n"
                    "ID: " + str(res.get("id") or req_id) + "\n"
                    "User: " + str(res.get("email") or "-") + "\n"
                    "Expires: " + exp
                )
                return
            await event.edit(
                "Request Approved (+30 Days)\n"
                "ID: " + str(res.get("id") or req_id) + "\n"
                "User: " + str(res.get("email") or "-") + "\n"
                "Plan: " + str(res.get("plan_name") or "30-Day Pro Plan") + "\n"
                "Expires: " + exp + " (" + str(res.get("days_remaining", 30)) + " days left)"
            )
        except (aiohttp.ClientError, asyncio.TimeoutError) as net_err:
            await event.edit("Approve network error: " + str(net_err))
        except Exception as exc:
            await event.edit("Approve failed: " + str(exc))

    @client.on(events.NewMessage(outgoing=True, pattern=r"^\.tsreject(?:\s+(.*))?$"))
    async def on_tsreject(event):
        base_url, api_key = await ensure_connected_or_reply(event)
        if not base_url:
            return

        req_id = (event.pattern_match.group(1) or "").strip()
        if not req_id:
            await event.edit("Usage: .tsreject <request_id>")
            return

        await event.edit("Rejecting request " + req_id + "...")
        try:
            res = await api_request(
                base_url,
                api_key,
                "POST",
                "/api/userbot/requests/reject",
                {"id": req_id},
            )
            await event.edit(
                "Request Rejected\n"
                "ID: " + str(res.get("id") or req_id) + "\n"
                "User: " + str(res.get("email") or "-") + "\n"
                "Status: REJECTED"
            )
        except (aiohttp.ClientError, asyncio.TimeoutError) as net_err:
            await event.edit("Reject network error: " + str(net_err))
        except Exception as exc:
            await event.edit("Reject failed: " + str(exc))
