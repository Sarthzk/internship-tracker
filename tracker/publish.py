"""Send the current listings and health to the website (`python -m tracker publish`).

The website keeps a fast read copy of data/site.json and data/health.json in its own database.
The request is signed (HMAC-SHA256 over `<timestamp>.<body>` with INGEST_SECRET) so only this
workflow can write. Missing settings skip the step with a warning (rule 7); neither the secret
nor the URL is ever logged.
"""

from __future__ import annotations

import asyncio
import hashlib
import hmac
import json
import logging
import os
import time
from collections.abc import Mapping
from pathlib import Path
from typing import Any

import httpx

from tracker.http import USER_AGENT
from tracker.storage import load_health

log = logging.getLogger(__name__)

ATTEMPTS = 3
TIMEOUT = 30.0
MAX_BACKOFF = 20.0


def sign(secret: str, timestamp: int, body: bytes) -> str:
    return hmac.new(secret.encode(), f"{timestamp}.".encode() + body, hashlib.sha256).hexdigest()


def build_payload(data_dir: Path) -> bytes:
    """The request body: the slim listings plus per-company health. Stable key order."""
    site_path = data_dir / "site.json"
    listings = json.loads(site_path.read_text(encoding="utf-8")) if site_path.exists() else []
    health = [
        record.model_dump(mode="json")
        for _, record in sorted(load_health(data_dir / "health.json").items())
    ]
    payload: dict[str, Any] = {"listings": listings, "health": health}
    history_path = data_dir / "history.json"
    if history_path.exists():
        payload["history"] = json.loads(history_path.read_text(encoding="utf-8"))
    return json.dumps(payload, sort_keys=True, separators=(",", ":"), ensure_ascii=False).encode()


async def publish(
    url: str,
    secret: str,
    body: bytes,
    *,
    client: httpx.AsyncClient,
    now: float | None = None,
    backoff: float = 2.0,
) -> bool:
    """POST the signed body; retry network errors, 429 and 5xx. True once accepted."""
    for attempt in range(1, ATTEMPTS + 1):
        timestamp = int(now if now is not None else time.time())
        headers = {
            "Content-Type": "application/json",
            "X-Timestamp": str(timestamp),
            "X-Signature": sign(secret, timestamp, body),
        }
        try:
            response = await client.post(url, content=body, headers=headers)
        except httpx.HTTPError as exc:
            log.warning("publish attempt %d failed: %s", attempt, type(exc).__name__)
        else:
            if response.is_success:
                return True
            log.warning("publish attempt %d: site answered HTTP %d", attempt, response.status_code)
            if response.status_code != 429 and response.status_code < 500:
                return False  # a 4xx (bad signature, bad payload) will not fix itself
        if attempt < ATTEMPTS:
            await asyncio.sleep(min(backoff * 2 ** (attempt - 1), MAX_BACKOFF))
    return False


async def run_cli(data_dir: Path, env: Mapping[str, str] | None = None) -> int:
    env = os.environ if env is None else env
    url, secret = env.get("SITE_INGEST_URL", ""), env.get("INGEST_SECRET", "")
    if not url or not secret:
        log.warning("SITE_INGEST_URL / INGEST_SECRET not set: publishing to the site is skipped")
        print("publish skipped: SITE_INGEST_URL / INGEST_SECRET not set.")
        return 0
    if not url.startswith("https://"):
        print("publish refused: SITE_INGEST_URL must be https.")
        return 1
    body = build_payload(data_dir)
    async with httpx.AsyncClient(timeout=TIMEOUT, headers={"User-Agent": USER_AGENT}) as client:
        ok = await publish(url, secret, body, client=client)
    print("published." if ok else "publish failed.")
    return 0 if ok else 1
