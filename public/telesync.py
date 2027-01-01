"""
TeleSync Cloud - Telethon Userbot Plugin
Install via: .install https://<your-domain>/telesync.py
Commands:
  .tsconnect <url> <api_key>  - Connect and sync offline autopilot settings
  .tssync                     - Pull latest offline settings from /api/userbot/settings
  .tsstatus                   - Show current connection & offline autopilot status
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

    async def fetch_userbot_settings(base_url, api_key):
        endpoint = base_url.rstrip("/") + "/api/userbot/settings"
        headers = {
            "Authorization": "Bearer " + api_key,
            "X-API-Key": api_key,
            "Accept": "application/json",
            "User-Agent": "TeleSync-Userbot/1.0",
        }
        timeout = aiohttp.ClientTimeout(total=15)
        async with aiohttp.ClientSession(timeout=timeout) as session:
            async with session.get(endpoint, headers=headers) as resp:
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
                    raise RuntimeError("Invalid JSON response from /api/userbot/settings")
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

    @client.on(events.NewMessage(outgoing=True, pattern=r"^\.tsconnect(?:\s+(.*))?$"))
    async def on_tsconnect(event):
        raw_args = (event.pattern_match.group(1) or "").strip()
        parts = raw_args.split()
        if len(parts) < 2:
            await event.edit(
                "Usage: .tsconnect <url> <api_key>\n"
                "Example: .tsconnect https://your-site.example YOUR_API_KEY"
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
        base_url = normalize_url(cfg_get(CFG_URL, ""))
        api_key = str(cfg_get(CFG_API_KEY, "") or "").strip()
        if not base_url or not api_key:
            await event.edit(
                "TeleSync is not connected.\n"
                "Run: .tsconnect <url> <api_key>"
            )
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
        base_url = normalize_url(cfg_get(CFG_URL, ""))
        api_key = str(cfg_get(CFG_API_KEY, "") or "").strip()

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
