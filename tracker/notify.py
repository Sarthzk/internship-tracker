"""Telegram alerts: new internships to the owner, plus health alerts.

The Telegram Bot API takes the bot token in the URL path, so request URLs must never be logged.
Everything here logs only exception class names and HTTP status codes, and `tracker.main`
silences the httpx request logger.
"""

from __future__ import annotations

import asyncio
import logging
import os
from collections.abc import Iterable, Mapping, Sequence
from dataclasses import dataclass, field
from datetime import datetime
from typing import Protocol

import httpx

from tracker.derive import paid
from tracker.models import Listing
from tracker.readme import IST

log = logging.getLogger(__name__)

TELEGRAM_API = "https://api.telegram.org"
MAX_REFUSED_IN_A_ROW = 3  # this many refusals in a row mean the problem is not one message
COMBINE_AT = 5  # this many new listings at once -> a few combined messages instead of many
MAX_CHARS = 3500  # Telegram allows 4096 characters per message


class Sender(Protocol):
    async def send(self, text: str) -> bool | None:
        """True: sent. False: not sent, try again later (stop sending for now). None: Telegram
        refused this one message (HTTP 400); a different message may still go through."""
        ...


class Telegram:
    def __init__(self, client: httpx.AsyncClient, token: str, chat_id: str) -> None:
        self._client = client
        self._token = token
        self._chat_id = chat_id

    @classmethod
    def from_env(
        cls, client: httpx.AsyncClient, env: Mapping[str, str] | None = None
    ) -> Telegram | None:
        env = os.environ if env is None else env
        token, chat_id = env.get("TELEGRAM_BOT_TOKEN", ""), env.get("TELEGRAM_CHAT_ID", "")
        if not token or not chat_id:
            log.warning(
                "TELEGRAM_BOT_TOKEN / TELEGRAM_CHAT_ID not set: Telegram alerts are skipped"
            )
            return None
        return cls(client, token, chat_id)

    @classmethod
    def channel_from_env(
        cls, client: httpx.AsyncClient, env: Mapping[str, str] | None = None
    ) -> Telegram | None:
        """The public channel for new-listing alerts (TELEGRAM_CHANNEL_ID), if one is set up.

        CHANNEL_PAUSED=true (a repository variable, changeable from a phone) is the kill switch:
        alerts then go to the owner only."""
        env = os.environ if env is None else env
        token, channel = env.get("TELEGRAM_BOT_TOKEN", ""), env.get("TELEGRAM_CHANNEL_ID", "")
        if env.get("CHANNEL_PAUSED", "").strip().lower() in {"1", "true", "yes", "on"}:
            log.warning("CHANNEL_PAUSED is set: new-listing alerts go to the owner only")
            return None
        return cls(client, token, channel) if token and channel else None

    async def owner_messages(self) -> tuple[list[str], int | None]:
        """Texts the owner sent the bot since they were last confirmed, and the offset to confirm.

        No server runs this project, so the bot is asked for its messages once per run. A failure
        (or a webhook set elsewhere) returns nothing; the messages are still there next run."""
        try:
            response = await self._client.post(
                f"{TELEGRAM_API}/bot{self._token}/getUpdates",
                json={"timeout": 0, "allowed_updates": ["message"]},
            )
            updates = response.json()["result"] if response.status_code == 200 else []
        except httpx.HTTPError, ValueError, KeyError:
            log.warning("could not read Telegram messages")
            return [], None
        texts, last = [], None
        for update in updates:
            last = update["update_id"]
            message = update.get("message") or {}
            if str(message.get("chat", {}).get("id")) == self._chat_id:
                texts.append(str(message.get("text", "")))
        return texts, None if last is None else last + 1

    async def confirm(self, offset: int) -> None:
        """Tell Telegram the messages before `offset` are handled, so they are not read again."""
        try:
            await self._client.post(
                f"{TELEGRAM_API}/bot{self._token}/getUpdates",
                json={"offset": offset, "limit": 1, "timeout": 0},
            )
        except httpx.HTTPError:
            log.warning("could not confirm Telegram messages")

    async def send(self, text: str) -> bool | None:
        body = {
            "chat_id": self._chat_id,
            "text": text,
            "link_preview_options": {"is_disabled": True},
        }
        try:
            response = await self._client.post(
                f"{TELEGRAM_API}/bot{self._token}/sendMessage", json=body
            )
        except httpx.HTTPError as exc:
            log.warning("Telegram request failed: %s", type(exc).__name__)
            return False
        try:
            ok = response.status_code == 200 and response.json().get("ok") is True
        except ValueError:
            ok = False
        if ok:
            return True
        log.warning("Telegram rejected the message: HTTP %d", response.status_code)
        return None if response.status_code == 400 else False


@dataclass
class Alert:
    text: str
    ids: list[str] = field(default_factory=list)  # listing ids this message covers


def _where(listing: Listing) -> str:
    return "; ".join(listing.locations) or "location not stated"


def details(listing: Listing) -> str:
    """`Batch 2027 · 6 months · INR 50,000` from the enrichment, or "" when nothing is stated."""
    info = listing.enrichment
    if info is None:
        return ""
    parts = []
    if info.eligible_batches:
        parts.append("Batch " + ", ".join(str(y) for y in info.eligible_batches))
    if info.duration_months:
        parts.append(f"{info.duration_months} months")
    if stipend := paid(listing):
        parts.append(stipend)
    return " · ".join(parts)


def format_listing(listing: Listing) -> str:
    extra = details(listing)
    lines = [f"🆕 {listing.company}: {listing.title[:150]}", f"📍 {_where(listing)}"]
    if extra:
        lines.append(f"🎓 {extra}")
    lines.append(f"🔗 {listing.url}")
    return "\n".join(lines)


def plan_alerts(listings: Iterable[Listing]) -> list[Alert]:
    """One message per listing, or a few combined messages once there are COMBINE_AT or more."""
    pending = sorted(listings, key=lambda li: (li.company, li.title, li.id))
    if len(pending) < COMBINE_AT:
        return [Alert(format_listing(li), [li.id]) for li in pending]

    chunks: list[list[Listing]] = [[]]
    size = 0
    for li in pending:
        entry = f"• {li.company}: {li.title[:150]} ({_where(li)})\n  {li.url}"
        if chunks[-1] and size + len(entry) > MAX_CHARS:
            chunks.append([])
            size = 0
        chunks[-1].append(li)
        size += len(entry) + 1
    alerts = []
    for n, chunk in enumerate(chunks, start=1):
        header = f"🆕 {len(pending)} new internships" + (
            f" ({n}/{len(chunks)})" if len(chunks) > 1 else ""
        )
        lines = [f"• {li.company}: {li.title[:150]} ({_where(li)})\n  {li.url}" for li in chunk]
        alerts.append(Alert(header + "\n\n" + "\n".join(lines), [li.id for li in chunk]))
    return alerts


def format_tracking_started(open_counts: Mapping[str, int]) -> str:
    """One summary for companies fetched successfully for the first time (no per-job flood)."""
    total = sum(open_counts.values())
    parts = ", ".join(f"{name} ({n})" for name, n in sorted(open_counts.items()))
    return (
        f"📋 Now tracking {len(open_counts)} companies. "
        f"{total} India tech internships already open: {parts}. "
        "You'll only be alerted about new ones from now on."
    )


async def deliver(sender: Sender, alerts: list[Alert], pause: float = 2.0) -> set[str]:
    """Send alerts in order; returns the listing ids delivered.

    Stops at the first failure so a down or rate-limited service isn't hammered; the remaining
    listings stay un-notified and are retried on the next run. A message Telegram refuses on its
    own (HTTP 400) is skipped, so one bad alert cannot block every alert behind it; it stays
    un-notified too, and is tried again next run. After MAX_REFUSED_IN_A_ROW refusals in a row
    it stops, as a wrong chat id would refuse every message.
    """
    delivered: set[str] = set()
    refused = 0
    for n, alert in enumerate(alerts):
        if n and pause:
            await asyncio.sleep(pause)
        result = await sender.send(alert.text)
        if result is None:
            refused += 1
            log.warning("skipped an alert Telegram refused (%d listing(s))", len(alert.ids))
            if refused >= MAX_REFUSED_IN_A_ROW:  # a wrong chat id refuses everything: stop early
                break
            continue
        if not result:
            break
        refused = 0
        delivered.update(alert.ids)
    return delivered


def is_health_request(text: str) -> bool:
    return text.strip().lower().lstrip("/") in {"health check", "healthcheck", "health", "status"}


def format_health_check(counts: Mapping[str, int], failing: Mapping[str, str]) -> str:
    """The reply to "health check": how many companies are working, blocked and failing."""
    lines = [
        "📊 Health check",
        f"✅ {counts['ok']} working",
        f"🛡️ {counts['blocked']} blocked by site protection",
        f"⚠️ {counts['failing']} failing",
    ]
    lines.extend(f"  • {name}: {error[:80]}" for name, error in sorted(failing.items()))
    if counts["waiting"]:
        lines.append(f"⏳ {counts['waiting']} waiting for their first run")
    lines.append(f"⏸ {counts['not_tracked']} not tracked")
    return "\n".join(lines)


def format_crash(error: BaseException) -> str:
    return f"🚨 internship-tracker run crashed: {type(error).__name__}: {str(error)[:300]}"


MAX_ALERT_MESSAGES = 10  # per run; anything beyond stays un-notified and goes out next run
DIGEST_HOUR_IST = 9


def digest_due(now: datetime, previous_start: datetime | None) -> bool:
    """True for the first run of the day inside 09:00-09:14 IST.

    No stored state: the window is one run interval (15 minutes) wide, so it holds one run, or two
    when the runs are close together; the digest is skipped when the previous run already started
    inside this window or later."""
    local = now.astimezone(IST)
    if local.hour != DIGEST_HOUR_IST or local.minute >= 15:
        return False
    window_start = local.replace(minute=0, second=0, microsecond=0)
    return previous_start is None or previous_start.astimezone(IST) < window_start


def format_churn(churn: Mapping[str, tuple[int, int]]) -> str:
    """One admin message for companies whose listings were replaced wholesale (name -> (new, gone))."""
    lines = [
        f"• {name}: {new} new while {gone} known ones vanished"
        for name, (new, gone) in sorted(churn.items())
    ]
    return (
        "⚠️ Possible site change, so these were NOT sent as new internships "
        "(they are in the README):\n" + "\n".join(lines)
    )


def format_held(listings: Sequence[Listing]) -> str:
    """Owner-only: listings not posted because their link is on a host we do not expect."""
    lines = [
        (
            f"⏸ {len(listings)} new listing(s) held for review: the link is not on a site we "
            "expect for that company. If the site is genuine, add its host to that company's "
            "link_hosts in companies.yaml and it will be posted on the next run."
        )
    ]
    for li in sorted(listings, key=lambda li: (li.company, li.title))[:20]:
        lines.append(f"• {li.company}: {li.title[:100]}\n  {li.url[:300]}")
    return "\n".join(lines)[:MAX_CHARS]


def format_recovered() -> str:
    return "✅ internship-tracker is running normally again."


def format_daily_digest(
    enabled: int,
    failing: Mapping[str, str],
    open_count: int,
    new_last_day: int,
    data_line: str = "",
) -> str:
    """The 9 AM status message: reassurance that the tracker is alive, and what is wrong."""
    lines = [
        "☀️ Daily report",
        f"{enabled - len(failing)} of {enabled} companies OK",
    ]
    for name, error in sorted(failing.items()):
        lines.append(f"  ⚠️ {name}: {error[:80]}")
    lines.append(f"{open_count} open India internships, {new_last_day} new in the last 24 hours")
    if data_line:
        lines.append(data_line)
    return "\n".join(lines)
