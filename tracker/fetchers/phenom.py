"""Fetcher for Phenom career sites (`POST https://{host}/widgets`, the site's own search call).

We search for "intern" restricted to India, 50 results per page. The response is
`refineSearch.data.jobs`; `totalHits` says when to stop. The public job page is
`https://{host}/{locale}/job/{jobId}` where `locale` (default `us/en`) is the site's URL prefix.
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
    parse_iso_date,
    register,
)
from tracker.http import (
    MAX_ATTEMPTS,
    MAX_BACKOFF_SECONDS,
    MAX_RESPONSE_BYTES,
    PACED_SUFFIXES,
    RATE_LIMIT_FACTOR,
    is_challenge,
    pace_group,
    pace_interval,
    throttle_key,
)
from tracker.models import AtsType, Company, RawPosting

log = logging.getLogger(__name__)

PAGE_SIZE = 50
MAX_PAGES = 10
TIMEOUT_SECONDS = 20.0
REQUEST_DELAY_SECONDS = 1.0
BACKOFF_SECONDS = 1.0

_host_locks: defaultdict[str, asyncio.Lock] = defaultdict(asyncio.Lock)
_last_request: dict[str, float] = {}
_pace_lock = asyncio.Lock()
_next_start: dict[str, float] = {}


def _body(offset: int) -> dict:
    return {
        "lang": "en_us",
        "deviceType": "desktop",
        "country": "us",
        "pageName": "search-results",
        "ddoKey": "refineSearch",
        "sortBy": "",
        "subsearch": "",
        "from": offset,
        "jobs": True,
        "counts": True,
        "all_fields": ["category", "country", "state", "city", "type"],
        "size": PAGE_SIZE,
        "clearAll": False,
        "jdsource": "facets",
        "isSliderEnable": False,
        "pageId": "page11",
        "siteType": "external",
        "keywords": "intern",
        "global": True,
        "selected_fields": {"country": ["India"]},
        "sort": {"order": "desc", "field": "postedDate"},
        "locationData": {},
    }


def normalize(company: Company, host: str, locale: str, jobs: list[object]) -> list[RawPosting]:
    postings = []
    for job in jobs:
        if not isinstance(job, dict) or not job.get("jobId") or not job.get("title"):
            raise FetchError("phenom: job without jobId or title")
        raw = job.get("multi_location")
        locations = (
            [loc for loc in raw if isinstance(loc, str) and loc] if isinstance(raw, list) else []
        )
        if not locations:
            single = job.get("cityStateCountry") or job.get("location")
            locations = [str(single)] if single else []
        postings.append(
            RawPosting(
                company_slug=company.slug,
                source="phenom",
                external_id=str(job["jobId"]),
                title=str(job["title"]).strip(),
                locations=locations,
                is_remote=mentions_remote(*locations),
                url=f"https://{host}/{locale}/job/{job['jobId']}",
                date_posted=parse_iso_date(job.get("postedDate")),
            )
        )
    return postings


async def _wait_for_turn(host: str) -> None:
    loop = asyncio.get_running_loop()
    wait = _last_request.get(host, float("-inf")) + REQUEST_DELAY_SECONDS - loop.time()
    if wait > 0:
        await asyncio.sleep(wait)


async def _pace(host: str) -> None:
    group = pace_group(host, PACED_SUFFIXES)
    if group is None:
        return
    async with _pace_lock:
        loop = asyncio.get_running_loop()
        wait = _next_start.get(group, float("-inf")) - loop.time()
        if wait > 0:
            await asyncio.sleep(wait)
        interval = pace_interval(host, PACED_SUFFIXES)
        assert interval is not None
        _next_start[group] = loop.time() + interval


async def _request_json(session: AsyncSession, method: str, url: str, **kwargs) -> object:
    host = urlsplit(url).hostname or "unknown host"
    host_key = throttle_key(host)
    async with _host_locks[host_key]:
        for attempt in range(MAX_ATTEMPTS):
            last_attempt = attempt == MAX_ATTEMPTS - 1
            await _wait_for_turn(host_key)
            await _pace(host)
            try:
                response: Response = await session.request(method, url, **kwargs)
            except errors.CurlError as exc:
                _last_request[host_key] = asyncio.get_running_loop().time()
                if last_attempt:
                    raise
                log.info("%s %s: %s, retrying", method, host_key, type(exc).__name__)
                await asyncio.sleep(BACKOFF_SECONDS * 2**attempt)
                continue

            _last_request[host_key] = asyncio.get_running_loop().time()
            if is_challenge(response):
                raise BlockedError(BLOCKED_MESSAGE)
            if last_attempt or (response.status_code != 429 and response.status_code < 500):
                if len(response.content) > MAX_RESPONSE_BYTES:
                    raise FetchError(f"phenom: response larger than {MAX_RESPONSE_BYTES} bytes")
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
            log.info("%s %s: HTTP %d, retrying", method, host_key, response.status_code)
            await asyncio.sleep(min(wait, MAX_BACKOFF_SECONDS))
    raise AssertionError("unreachable")


async def _post_json(session: AsyncSession, url: str, **kwargs) -> object:
    return await _request_json(session, "POST", url, **kwargs)


async def fetch(company: Company, client: object) -> list[RawPosting]:
    host = company.ats_config["host"]
    locale = company.ats_config.get("locale", "us/en")
    jobs: list[object] = []
    total = 0
    async with AsyncSession(
        impersonate="chrome", timeout=TIMEOUT_SECONDS, trust_env=True
    ) as session:
        for page in range(MAX_PAGES):
            payload = await _post_json(
                session, f"https://{host}/widgets", json=_body(page * PAGE_SIZE)
            )
            search = payload.get("refineSearch") if isinstance(payload, dict) else None
            data = search.get("data") if isinstance(search, dict) else None
            if not isinstance(data, dict) or not isinstance(data.get("jobs"), list):
                raise FetchError("phenom: response has no refineSearch.data.jobs")
            if not isinstance(search.get("totalHits"), int):
                raise FetchError("phenom: response has no totalHits")
            total = search["totalHits"]
            jobs += data["jobs"]
            if len(jobs) >= total or not data["jobs"]:
                break
        else:
            raise FetchError(f"phenom: more than {MAX_PAGES * PAGE_SIZE} matches")
    if len(jobs) < total:
        raise FetchError(f"phenom: got {len(jobs)} of {total} jobs")
    return normalize(company, host, locale, jobs)


register(AtsType.phenom)(fetch)
