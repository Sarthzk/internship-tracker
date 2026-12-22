"""Fetcher for Workday career sites (`*.myworkdayjobs.com`).

`POST https://{host}/wday/cxs/{tenant}/{site}/jobs` searches the board, 20 postings per page.
We search for "intern" and, when the site offers an "India" location facet, ask the server for
India only, so we never page through thousands of jobs. A posting with several locations only
says "2 Locations" in the list, so those get one detail request for the real locations and the
start date, but only when the title says internship: the search also matches job descriptions,
so most hits are other roles that the filters drop anyway, and a detail request for each (one
per second, per board) made large boards slower than the per-company time limit.

A company can have more than one board (e.g. a separate one for students): `extra_sites` in its
`ats_config` lists the others. If one board fails the whole fetch fails, so that board's listings
are never counted as missing. Only add boards that the site's robots.txt allows.

The page limit is a safety net: if a board offers no location facet and has more matches than
we are willing to page through, the fetch fails loudly instead of silently missing postings.
"""

from __future__ import annotations

import asyncio
import logging
import re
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
from tracker.filters import INDIA, is_internship
from tracker.http import (
    MAX_ATTEMPTS,
    MAX_BACKOFF_SECONDS,
    MAX_RESPONSE_BYTES,
    PACED_SUFFIXES,
    RATE_LIMIT_FACTOR,
    is_challenge,
    pace_group,
    throttle_key,
)
from tracker.models import AtsType, Company, RawPosting

log = logging.getLogger(__name__)

PAGE_SIZE = 20  # Workday rejects larger limits
MAX_PAGES = 25
SEARCH_TEXT = "intern"
TIMEOUT_SECONDS = 20.0
REQUEST_DELAY_SECONDS = 1.0
BACKOFF_SECONDS = 1.0

_MULTI_LOCATION = re.compile(r"\d+ locations?", re.IGNORECASE)
_REQ_ID = re.compile(r"_([^_/]+)$")

_host_locks: defaultdict[str, asyncio.Lock] = defaultdict(asyncio.Lock)
_last_request: dict[str, float] = {}
_pace_lock = asyncio.Lock()
_next_start: dict[str, float] = {}


def _as_dict(value: object, what: str) -> dict:
    if not isinstance(value, dict):
        raise FetchError(f"workday: {what} is not an object")
    return value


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
        _next_start[group] = loop.time() + PACED_SUFFIXES[group]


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
            # Workday redirects every board to its maintenance page while it is down.
            if "maintenance" in str(response.url).lower():
                raise FetchError("Workday maintenance")
            if last_attempt or (response.status_code != 429 and response.status_code < 500):
                if len(response.content) > MAX_RESPONSE_BYTES:
                    raise FetchError(f"workday: response larger than {MAX_RESPONSE_BYTES} bytes")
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


async def _get_json(session: AsyncSession, url: str) -> object:
    return await _request_json(session, "GET", url)


async def _post_json(session: AsyncSession, url: str, **kwargs) -> object:
    return await _request_json(session, "POST", url, **kwargs)


def _location_facets(facets: object) -> list[tuple[str, dict]]:
    """Every (facetParameter, value) pair under a facet group whose name starts with 'location'."""
    found: list[tuple[str, dict]] = []

    def walk(items: object, param: str | None) -> None:
        if not isinstance(items, list):
            return
        for item in items:
            if not isinstance(item, dict):
                continue
            name = item.get("facetParameter") or param
            if isinstance(item.get("values"), list) and item["values"]:
                walk(item["values"], name)
            elif item.get("id") and param and param.lower().startswith("location"):
                found.append((param, item))

    walk(facets, None)
    return found


def find_india_facets(facets: object) -> dict[str, list[str]]:
    """Facet selections that narrow the search to India, as `appliedFacets` entries.

    Boards with a country facet have an exact "India" value. Others only list sites such as
    "India, Bangalore" or "Mumbai Remote", so every site that names an Indian place is selected
    (values of one facet are OR-ed)."""
    pairs = _location_facets(facets)
    for param, value in pairs:
        if str(value.get("descriptor", "")).strip().lower() == "india":
            return {param: [str(value["id"])]}
    selected: dict[str, list[str]] = {}
    for param, value in pairs:
        if INDIA.search(str(value.get("descriptor", ""))):
            ids = selected.setdefault(param, [])
            if str(value["id"]) not in ids:
                ids.append(str(value["id"]))
    return selected


def _external_id(path: str) -> str:
    """The requisition id after the last underscore, e.g. `.../Title_JR2027176` -> `JR2027176`.

    It survives retitling, unlike the rest of the path. Falls back to the whole path."""
    match = _REQ_ID.search(path)
    return match.group(1) if match else path


async def _search(session: AsyncSession, base: str, facets: dict, offset: int) -> dict:
    body = {
        "appliedFacets": facets,
        "limit": PAGE_SIZE,
        "offset": offset,
        "searchText": SEARCH_TEXT,
    }
    payload = _as_dict(await _post_json(session, f"{base}/jobs", json=body), "search response")
    if not isinstance(payload.get("jobPostings"), list):
        raise FetchError("workday: search response has no jobPostings list")
    return payload


async def _detail(session: AsyncSession, base: str, path: str) -> dict:
    payload = _as_dict(await _get_json(session, f"{base}{path}"), "detail response")
    return _as_dict(payload.get("jobPostingInfo"), "jobPostingInfo")


def _detail_locations(info: dict) -> list[str]:
    locations = [info["location"]] if info.get("location") else []
    extra = info.get("additionalLocations")
    if isinstance(extra, list):
        locations += [loc for loc in extra if isinstance(loc, str) and loc]
    return locations


async def _fetch_site(session: AsyncSession, company: Company, site: str) -> list[RawPosting]:
    host, tenant = company.ats_config["host"], company.ats_config["tenant"]
    base = f"https://{host}/wday/cxs/{tenant}/{site}"

    page = await _search(session, base, {}, 0)
    total = page.get("total")
    if not isinstance(total, int):
        raise FetchError("workday: search response has no total")
    facets = find_india_facets(page.get("facets"))
    if facets:
        page = await _search(session, base, facets, 0)
        total = page.get("total")
        if not isinstance(total, int):
            raise FetchError("workday: filtered search response has no total")
    elif _location_facets(page.get("facets")):
        # The board lists locations but India is not among them: no India matches at all.
        return []
    elif total > MAX_PAGES * PAGE_SIZE:
        raise FetchError(f"workday: {total} matches and no location facet to narrow them")

    # Only the first page reports `total`, so keep it and page by offset.
    jobs: list[dict] = list(page["jobPostings"])
    offset = PAGE_SIZE
    while len(jobs) < total and offset < MAX_PAGES * PAGE_SIZE:
        more = (await _search(session, base, facets, offset))["jobPostings"]
        if not more:
            break
        jobs += more
        offset += PAGE_SIZE

    postings = []
    skipped = 0
    for job in jobs:
        if not isinstance(job, dict) or not job.get("externalPath") or not job.get("title"):
            skipped += 1  # nothing to link to, so it cannot be published
            continue
        path = job["externalPath"]
        locations = [job["locationsText"]] if job.get("locationsText") else []
        date_posted = None
        if (
            len(locations) == 1
            and _MULTI_LOCATION.fullmatch(locations[0].strip())
            and is_internship(job["title"])
        ):
            info = await _detail(session, base, path)
            locations = _detail_locations(info) or locations
            date_posted = parse_iso_date(info.get("startDate"))
        postings.append(
            RawPosting(
                company_slug=company.slug,
                source="workday",
                external_id=_external_id(path),
                title=job["title"].strip(),
                locations=locations,
                is_remote=mentions_remote(*locations),
                url=f"https://{host}/{site}{path}",
                date_posted=date_posted,
            )
        )
    if jobs and not postings:
        raise FetchError(f"workday: none of {skipped} postings has a title and path")
    return postings


async def fetch(company: Company, client: object) -> list[RawPosting]:
    cfg = company.ats_config
    postings: list[RawPosting] = []
    async with AsyncSession(
        impersonate="chrome", timeout=TIMEOUT_SECONDS, trust_env=True
    ) as session:
        for site in [cfg["site"], *cfg.get("extra_sites", [])]:
            postings += await _fetch_site(session, company, site)
    return postings


register(AtsType.workday)(fetch)
