"""Fetcher for Eightfold career sites (the "PCSX" search API).

`GET https://{host}/api/pcsx/search?domain={domain}&query=intern&location=India&start=N` returns
`data.positions[]` (a handful per page) and `data.count`, the total. The server already narrows
to India + "intern", so a board only needs a page or two.
"""

from __future__ import annotations

import asyncio
import logging
from collections import defaultdict
from urllib.parse import urlsplit

from curl_cffi.requests import AsyncSession, Response, errors

from tracker.fetchers.base import (
    BLOCKED_MESSAGE,
    BlockedError,
    FetchError,
    mentions_remote,
    parse_epoch_ms_date,
    register,
)
from tracker.http import (
    MAX_ATTEMPTS,
    MAX_BACKOFF_SECONDS,
    MAX_RESPONSE_BYTES,
    RATE_LIMIT_FACTOR,
    USER_AGENT,
    throttle_key,
)
from tracker.models import AtsType, Company, RawPosting

log = logging.getLogger(__name__)

MAX_PAGES = 20
TIMEOUT_SECONDS = 20.0
REQUEST_DELAY_SECONDS = 1.0
BACKOFF_SECONDS = 1.0

_host_locks: defaultdict[str, asyncio.Lock] = defaultdict(asyncio.Lock)
_last_request: dict[str, float] = {}


def normalize(company: Company, host: str, positions: list[object]) -> list[RawPosting]:
    postings = []
    for job in positions:
        if not isinstance(job, dict) or job.get("id") is None or not job.get("name"):
            raise FetchError("eightfold: position without id or name")
        locations = [loc for loc in job.get("locations") or [] if isinstance(loc, str) and loc]
        path = job.get("positionUrl") or f"/careers/job/{job['id']}"
        posted = job.get("postedTs")
        postings.append(
            RawPosting(
                company_slug=company.slug,
                source="eightfold",
                external_id=str(job["id"]),
                title=str(job["name"]).strip(),
                locations=locations,
                is_remote=job.get("workLocationOption") == "remote" or mentions_remote(*locations),
                url=f"https://{host}{path}",
                date_posted=parse_epoch_ms_date(posted * 1000)
                if isinstance(posted, int | float) and not isinstance(posted, bool)
                else None,
                department=job["department"] if isinstance(job.get("department"), str) else None,
            )
        )
    return postings


async def _wait_for_turn(host: str) -> None:
    loop = asyncio.get_running_loop()
    wait = _last_request.get(host, float("-inf")) + REQUEST_DELAY_SECONDS - loop.time()
    if wait > 0:
        await asyncio.sleep(wait)


async def _request_json(session: AsyncSession, url: str, **kwargs) -> object:
    host = urlsplit(url).hostname or "unknown host"
    host_key = throttle_key(host)
    async with _host_locks[host_key]:
        for attempt in range(MAX_ATTEMPTS):
            last_attempt = attempt == MAX_ATTEMPTS - 1
            await _wait_for_turn(host_key)
            try:
                response: Response = await session.get(url, **kwargs)
            except errors.CurlError as exc:
                _last_request[host_key] = asyncio.get_running_loop().time()
                if last_attempt:
                    raise
                log.info("GET %s: %s, retrying", host_key, type(exc).__name__)
                await asyncio.sleep(BACKOFF_SECONDS * 2**attempt)
                continue

            _last_request[host_key] = asyncio.get_running_loop().time()
            if response.headers.get("cf-mitigated", "").strip().lower() == "challenge":
                raise BlockedError(BLOCKED_MESSAGE)
            if last_attempt or (response.status_code != 429 and response.status_code < 500):
                if len(response.content) > MAX_RESPONSE_BYTES:
                    raise FetchError(f"eightfold: response larger than {MAX_RESPONSE_BYTES} bytes")
                if response.status_code != 200:
                    raise FetchError(f"HTTP {response.status_code} from {host}")
                try:
                    return response.json()
                except ValueError as exc:
                    raise FetchError(f"invalid JSON from {host}") from exc

            retry_after = response.headers.get("Retry-After", "").strip()
            wait = float(retry_after) if retry_after.isdigit() else None
            if wait is None:
                factor = RATE_LIMIT_FACTOR if response.status_code == 429 else 1
                wait = BACKOFF_SECONDS * factor * 2**attempt
            log.info("GET %s: HTTP %d, retrying", host_key, response.status_code)
            await asyncio.sleep(min(wait, MAX_BACKOFF_SECONDS))
    raise AssertionError("unreachable")


async def _page(session: AsyncSession, host: str, domain: str, start: int) -> dict:
    params = {
        "domain": domain,
        "query": "intern",
        "location": "India",
        "start": start,
        "sort_by": "timestamp",
    }
    payload = await _request_json(session, f"https://{host}/api/pcsx/search", params=params)
    data = payload.get("data") if isinstance(payload, dict) else None
    if not isinstance(data, dict) or not isinstance(data.get("positions"), list):
        raise FetchError("eightfold: response has no data.positions list")
    if not isinstance(data.get("count"), int):
        raise FetchError("eightfold: response has no data.count")
    return data


@register(AtsType.eightfold)
async def fetch(company: Company, client: object) -> list[RawPosting]:
    host, domain = company.ats_config["host"], company.ats_config["domain"]
    positions: list[object] = []
    count = 0
    async with AsyncSession(
        impersonate="chrome",
        timeout=TIMEOUT_SECONDS,
        trust_env=True,
        headers={"User-Agent": USER_AGENT},
    ) as session:
        for _ in range(MAX_PAGES):
            data = await _page(session, host, domain, len(positions))
            count = data["count"]
            if not data["positions"]:
                break
            positions += data["positions"]
            if len(positions) >= count:
                break
    # `public_host`: the company's own careers domain for the posting links. Searching through it
    # is often rate-limited for GitHub's shared IPs, so the search uses the plain Eightfold host.
    return normalize(company, company.ats_config.get("public_host", host), positions)
